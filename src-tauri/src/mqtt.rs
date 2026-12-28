use crate::activity;
use rumqttc::{AsyncClient, Event, Incoming, MqttOptions, Outgoing, QoS, Transport};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{sync::oneshot, time};
use url::Url;

#[derive(Default)]
pub struct Broker(Mutex<Option<Session>>);

struct Session {
    id: String,
    client: AsyncClient,
    stop: Option<oneshot::Sender<()>>,
    subscriptions: Arc<Mutex<HashMap<String, QoS>>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrokerConfig {
    url: String,
    client_id: String,
    username: String,
    password: String,
    reconnect_period: u32,
    clean_session: bool,
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum BrokerEvent {
    Connecting,
    Connected,
    Reconnecting {
        error: String,
    },
    Closed {
        error: Option<String>,
    },
    Message {
        topic: String,
        data: Vec<u8>,
        qos: u8,
        retain: bool,
        duplicate: bool,
    },
    Subscribed {
        accepted: bool,
    },
    Unsubscribed,
}

fn options(config: &BrokerConfig) -> Result<MqttOptions, String> {
    let mut url = Url::parse(config.url.trim()).map_err(|error| error.to_string())?;
    if url.host_str().is_none()
        || url.port() == Some(0)
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || config.client_id.trim().is_empty()
        || config.client_id.contains('\0')
        || (!config.password.is_empty() && config.username.is_empty())
    {
        return Err(
            "Invalid MQTT URL, client ID or credentials. Enter credentials in their own fields."
                .into(),
        );
    }
    let (transport, default_port) = match url.scheme() {
        "mqtt" | "tcp" => (Transport::tcp(), 1883),
        "mqtts" | "ssl" => (Transport::tls_with_default_config(), 8883),
        "ws" => (Transport::ws(), 80),
        "wss" => (Transport::wss_with_default_config(), 443),
        _ => return Err("Unsupported MQTT URL scheme".into()),
    };
    let websocket = matches!(url.scheme(), "ws" | "wss");
    if websocket && url.path().is_empty() {
        url.set_path("/");
    }
    let host = if websocket {
        url.as_str()
    } else {
        url.host_str().unwrap_or_default()
    };
    let mut options = MqttOptions::new(
        config.client_id.trim(),
        host,
        url.port().unwrap_or(default_port),
    );
    options
        .set_transport(transport)
        .set_clean_session(config.clean_session)
        .set_max_packet_size(512 * 1024, 512 * 1024);
    if !config.username.is_empty() {
        options.set_credentials(&config.username, &config.password);
    }
    Ok(options)
}

fn publish_event(app: &AppHandle, session: &str, event: BrokerEvent) {
    let _ = app.emit(
        "mqtt-event",
        serde_json::json!({ "session": session, "event": event }),
    );
}

#[tauri::command]
pub async fn mqtt_connect(
    app: AppHandle,
    session: String,
    config: BrokerConfig,
) -> Result<(), String> {
    let options = options(&config)?;
    let reconnect_after =
        Duration::from_millis(u64::from(config.reconnect_period.clamp(250, 300_000)));
    let (client, mut event_loop) = AsyncClient::new(options, 64);
    let (stop, mut shutdown) = oneshot::channel();
    let subscriptions = Arc::new(Mutex::new(HashMap::new()));
    {
        let state = app.state::<Broker>();
        let mut active = state.0.lock().map_err(|error| error.to_string())?;
        if active.is_some() || session.is_empty() || session.len() > 80 {
            return Err("MQTT session unavailable".into());
        }
        *active = Some(Session {
            id: session.clone(),
            client: client.clone(),
            stop: Some(stop),
            subscriptions: subscriptions.clone(),
        });
    }

    tauri::async_runtime::spawn(async move {
        let mut connected_before = false;
        let _ = activity::record(&app, "mqtt", "connecting");
        publish_event(&app, &session, BrokerEvent::Connecting);
        let close_error = loop {
            let next = tokio::select! {
                _ = &mut shutdown => {
                    let _ = client.try_disconnect();
                    let _ = time::timeout(Duration::from_secs(1), async {
                        while let Ok(event) = event_loop.poll().await {
                            if matches!(event, Event::Outgoing(Outgoing::Disconnect)) { break; }
                        }
                    }).await;
                    break None;
                }
                next = event_loop.poll() => next,
            };
            match next {
                Ok(Event::Incoming(Incoming::ConnAck(ack))) => {
                    if connected_before && !ack.session_present {
                        let topics = subscriptions
                            .lock()
                            .map(|topics| topics.clone())
                            .unwrap_or_default();
                        for (topic, qos) in topics {
                            if client.try_subscribe(topic, qos).is_err() {
                                let _ = activity::record(&app, "mqtt", "resubscribe queue full");
                                publish_event(
                                    &app,
                                    &session,
                                    BrokerEvent::Subscribed { accepted: false },
                                );
                                break;
                            }
                        }
                    }
                    connected_before = true;
                    let _ = activity::record(&app, "mqtt", "connected");
                    publish_event(&app, &session, BrokerEvent::Connected);
                }
                Ok(Event::Incoming(Incoming::Publish(packet))) => {
                    publish_event(
                        &app,
                        &session,
                        BrokerEvent::Message {
                            topic: packet.topic,
                            data: packet.payload.to_vec(),
                            qos: packet.qos as u8,
                            retain: packet.retain,
                            duplicate: packet.dup,
                        },
                    );
                }
                Ok(Event::Incoming(Incoming::SubAck(ack))) => {
                    let accepted = ack
                        .return_codes
                        .iter()
                        .all(|code| matches!(code, rumqttc::SubscribeReasonCode::Success(_)));
                    publish_event(&app, &session, BrokerEvent::Subscribed { accepted });
                }
                Ok(Event::Incoming(Incoming::UnsubAck(_))) => {
                    publish_event(&app, &session, BrokerEvent::Unsubscribed)
                }
                Ok(_) => (),
                Err(error) => {
                    if config.reconnect_period == 0 {
                        break Some(error.to_string());
                    }
                    publish_event(
                        &app,
                        &session,
                        BrokerEvent::Reconnecting {
                            error: error.to_string(),
                        },
                    );
                    let _ = activity::record(&app, "mqtt", "reconnecting");
                    tokio::select! {
                        _ = &mut shutdown => break None,
                        _ = time::sleep(reconnect_after) => (),
                    }
                }
            }
        };
        if let Ok(mut active) = app.state::<Broker>().0.lock() {
            if active.as_ref().is_some_and(|active| active.id == session) {
                active.take();
            }
        }
        let _ = activity::record(&app, "mqtt", "disconnected");
        publish_event(&app, &session, BrokerEvent::Closed { error: close_error });
    });
    Ok(())
}

#[tauri::command]
pub fn mqtt_disconnect(state: State<'_, Broker>, session: &str) -> Result<(), String> {
    let mut active = state.0.lock().map_err(|error| error.to_string())?;
    if let Some(active) = active.as_mut().filter(|active| active.id == session) {
        if let Some(stop) = active.stop.take() {
            let _ = stop.send(());
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum BrokerAction {
    Subscribe {
        topic: String,
        qos: u8,
    },
    Unsubscribe {
        topic: String,
    },
    Publish {
        topic: String,
        qos: u8,
        retain: bool,
        payload: String,
    },
}

fn parse_qos(qos: u8) -> Result<QoS, String> {
    match qos {
        0 => Ok(QoS::AtMostOnce),
        1 => Ok(QoS::AtLeastOnce),
        2 => Ok(QoS::ExactlyOnce),
        _ => Err("Invalid QoS".into()),
    }
}

#[tauri::command]
pub fn mqtt_action(
    app: AppHandle,
    state: State<'_, Broker>,
    session: &str,
    action: BrokerAction,
) -> Result<(), String> {
    let active = state.0.lock().map_err(|error| error.to_string())?;
    let active = active
        .as_ref()
        .filter(|active| active.id == session && active.stop.is_some())
        .ok_or("Connection is closed")?;
    let topic = match &action {
        BrokerAction::Subscribe { topic, .. }
        | BrokerAction::Unsubscribe { topic }
        | BrokerAction::Publish { topic, .. } => topic.as_str(),
    };
    if topic.is_empty() || topic.len() > 65535 || topic.contains('\0') {
        return Err("Invalid MQTT topic".into());
    }
    let action_name = match action {
        BrokerAction::Subscribe { topic, qos } => {
            let qos = parse_qos(qos)?;
            let mut subscriptions = active
                .subscriptions
                .lock()
                .map_err(|error| error.to_string())?;
            if !subscriptions.contains_key(&topic) && subscriptions.len() >= 32 {
                return Err("At most 32 subscriptions are supported per session".into());
            }
            active
                .client
                .try_subscribe(&topic, qos)
                .map_err(|error| error.to_string())?;
            subscriptions.insert(topic, qos);
            "subscribe queued"
        }
        BrokerAction::Unsubscribe { topic } => {
            let mut subscriptions = active
                .subscriptions
                .lock()
                .map_err(|error| error.to_string())?;
            active
                .client
                .try_unsubscribe(&topic)
                .map_err(|error| error.to_string())?;
            subscriptions.remove(&topic);
            "unsubscribe queued"
        }
        BrokerAction::Publish {
            topic,
            qos,
            retain,
            payload,
        } => {
            if topic.contains(['+', '#']) || payload.len() > 256 * 1024 {
                return Err("Invalid MQTT publish topic or payload exceeds 256 KiB".into());
            }
            active
                .client
                .try_publish(topic, parse_qos(qos)?, retain, payload)
                .map_err(|error| error.to_string())?;
            "publish queued"
        }
    };
    let _ = activity::record(&app, "mqtt", action_name);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn broker_configuration_validates_transport_and_credentials() {
        let mut config = BrokerConfig {
            url: "mqtt://127.0.0.1:1883".into(),
            client_id: "demo".into(),
            username: "".into(),
            password: "".into(),
            reconnect_period: 0,
            clean_session: true,
        };
        assert_eq!(
            options(&config).unwrap().broker_address(),
            ("127.0.0.1".into(), 1883)
        );
        config.url = "ws://localhost:9001/mqtt?site=lab".into();
        assert_eq!(
            options(&config).unwrap().broker_address(),
            (config.url.clone(), 9001)
        );
        config.url = "file:///tmp/device".into();
        assert!(options(&config).is_err());
    }
}
