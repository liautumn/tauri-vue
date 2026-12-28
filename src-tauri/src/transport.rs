use crate::activity;
use serde::{Deserialize, Serialize};
use serialport::{DataBits, FlowControl, Parity, StopBits};
use std::{
    collections::HashMap,
    io::{self, Read, Write},
    net::{TcpStream, ToSocketAddrs},
    sync::{Mutex, mpsc},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::oneshot;

const READ_TIMEOUT: Duration = Duration::from_millis(80);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Transports(Mutex<HashMap<String, mpsc::SyncSender<Request>>>);

enum Request {
    Write(Vec<u8>, oneshot::Sender<Result<(), String>>),
    Close(oneshot::Sender<()>),
}

trait ByteStream: Read + Write + Send {}
impl<T: Read + Write + Send> ByteStream for T {}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum TransportConfig {
    Serial {
        path: String,
        baud_rate: u32,
        data_bits: u8,
        parity: String,
        stop_bits: u8,
        flow_control: String,
    },
    Tcp {
        host: String,
        port: u16,
    },
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum TransportEvent {
    Data {
        session: String,
        data: Vec<u8>,
    },
    Closed {
        session: String,
        error: Option<String>,
    },
}

#[tauri::command]
pub async fn serial_ports() -> Result<Vec<String>, String> {
    let mut ports: Vec<_> = serialport::available_ports()
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(|port| port.port_name)
        .collect();
    ports.sort();
    Ok(ports)
}

fn open_tcp(host: &str, port: u16) -> io::Result<TcpStream> {
    let host = host.trim().trim_start_matches('[').trim_end_matches(']');
    if host.is_empty() || port == 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Host and port are required",
        ));
    }
    let deadline = Instant::now() + CONNECT_TIMEOUT;
    let mut last_error = io::Error::new(io::ErrorKind::NotFound, "No address found");
    for address in (host, port).to_socket_addrs()? {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        match TcpStream::connect_timeout(&address, remaining) {
            Ok(stream) => {
                stream.set_read_timeout(Some(READ_TIMEOUT))?;
                stream.set_write_timeout(Some(Duration::from_secs(2)))?;
                return Ok(stream);
            }
            Err(error) => last_error = error,
        }
    }
    Err(last_error)
}

fn open(config: TransportConfig) -> Result<Box<dyn ByteStream>, String> {
    match config {
        TransportConfig::Tcp { host, port } => Ok(Box::new(
            open_tcp(&host, port).map_err(|error| error.to_string())?,
        )),
        TransportConfig::Serial {
            path,
            baud_rate,
            data_bits,
            parity,
            stop_bits,
            flow_control,
        } => {
            if baud_rate == 0
                || !serialport::available_ports()
                    .map_err(|error| error.to_string())?
                    .iter()
                    .any(|port| port.port_name == path)
            {
                return Err("Select an available serial port and valid baud rate".into());
            }
            let port = serialport::new(path, baud_rate)
                .data_bits(match data_bits {
                    7 => DataBits::Seven,
                    8 => DataBits::Eight,
                    _ => return Err("Invalid data bits".into()),
                })
                .parity(match parity.as_str() {
                    "none" => Parity::None,
                    "even" => Parity::Even,
                    "odd" => Parity::Odd,
                    _ => return Err("Invalid parity".into()),
                })
                .stop_bits(match stop_bits {
                    1 => StopBits::One,
                    2 => StopBits::Two,
                    _ => return Err("Invalid stop bits".into()),
                })
                .flow_control(match flow_control.as_str() {
                    "none" => FlowControl::None,
                    "hardware" => FlowControl::Hardware,
                    _ => return Err("Invalid flow control".into()),
                })
                .timeout(READ_TIMEOUT)
                .open()
                .map_err(|error| error.to_string())?;
            Ok(Box::new(port))
        }
    }
}

fn run_session(
    app: AppHandle,
    session: String,
    mut stream: Box<dyn ByteStream>,
    requests: mpsc::Receiver<Request>,
) {
    let mut buffer = [0; 4096];
    let mut close_reply = None;
    let error = loop {
        match requests.try_recv() {
            Ok(Request::Write(bytes, reply)) => match stream.write_all(&bytes) {
                Ok(()) => {
                    let _ = reply.send(Ok(()));
                }
                Err(error) => {
                    let _ = reply.send(Err(error.to_string()));
                    break Some(error.to_string());
                }
            },
            Ok(Request::Close(reply)) => {
                close_reply = Some(reply);
                break None;
            }
            Err(mpsc::TryRecvError::Disconnected) => break None,
            Err(mpsc::TryRecvError::Empty) => (),
        }
        match stream.read(&mut buffer) {
            Ok(0) => break None,
            Ok(count) => {
                let _ = app.emit(
                    "transport-event",
                    TransportEvent::Data {
                        session: session.clone(),
                        data: buffer[..count].to_vec(),
                    },
                );
            }
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::WouldBlock
                        | io::ErrorKind::TimedOut
                        | io::ErrorKind::Interrupted
                ) =>
            {
                ()
            }
            Err(error) => break Some(error.to_string()),
        }
    };
    drop(stream);
    if let Ok(mut sessions) = app.state::<Transports>().0.lock() {
        sessions.remove(&session);
    }
    let _ = activity::record(
        &app,
        "transport",
        if error.is_some() {
            "connection lost"
        } else {
            "disconnected"
        },
    );
    let _ = app.emit("transport-event", TransportEvent::Closed { session, error });
    if let Some(reply) = close_reply {
        let _ = reply.send(());
    }
}

#[tauri::command]
pub async fn transport_connect(
    app: AppHandle,
    session: String,
    config: TransportConfig,
) -> Result<(), String> {
    let (ready, result) = oneshot::channel();
    let (sender, receiver) = mpsc::sync_channel(16);
    {
        let state = app.state::<Transports>();
        let mut sessions = state.0.lock().map_err(|error| error.to_string())?;
        if session.len() > 80 || sessions.contains_key(&session) || sessions.len() >= 4 {
            return Err("Invalid transport session".into());
        }
        sessions.insert(session.clone(), sender);
    }
    let worker_app = app.clone();
    let worker_session = session.clone();
    if let Err(error) = std::thread::Builder::new()
        .name("device-transport".into())
        .spawn(move || {
            let stream = match open(config) {
                Ok(stream) => stream,
                Err(error) => {
                    if let Ok(mut sessions) = worker_app.state::<Transports>().0.lock() {
                        sessions.remove(&worker_session);
                    }
                    let _ = activity::record(&worker_app, "transport", "connection failed");
                    let _ = ready.send(Err(error));
                    return;
                }
            };
            let _ = activity::record(&worker_app, "transport", "connected");
            if ready.send(Ok(())).is_ok() {
                run_session(worker_app, worker_session, stream, receiver);
            } else if let Ok(mut sessions) = worker_app.state::<Transports>().0.lock() {
                sessions.remove(&worker_session);
            }
        })
    {
        if let Ok(mut sessions) = app.state::<Transports>().0.lock() {
            sessions.remove(&session);
        }
        return Err(error.to_string());
    }
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn transport_send(
    state: State<'_, Transports>,
    session: String,
    data: Vec<u8>,
) -> Result<(), String> {
    if data.is_empty() || data.len() > 65536 {
        return Err("Payload must contain 1 to 65536 bytes".into());
    }
    let (reply, result) = oneshot::channel();
    {
        let sessions = state.0.lock().map_err(|error| error.to_string())?;
        sessions
            .get(&session)
            .ok_or("Connection is closed")?
            .try_send(Request::Write(data, reply))
            .map_err(|error| error.to_string())?;
    }
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn transport_disconnect(
    state: State<'_, Transports>,
    session: String,
) -> Result<(), String> {
    let sender = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .get(&session)
        .cloned();
    if let Some(sender) = sender {
        let (reply, result) = oneshot::channel();
        tauri::async_runtime::spawn_blocking(move || sender.send(Request::Close(reply)))
            .await
            .map_err(|error| error.to_string())?
            .ok();
        let _ = result.await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn connects_to_ipv4_loopback_and_sends_bytes() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = open_tcp("127.0.0.1", listener.local_addr().unwrap().port()).unwrap();
        let (mut peer, _) = listener.accept().unwrap();
        peer.set_read_timeout(Some(CONNECT_TIMEOUT)).unwrap();
        client.write_all(&[0xAA, 0x01]).unwrap();
        let mut bytes = [0; 2];
        peer.read_exact(&mut bytes).unwrap();
        assert_eq!(bytes, [0xAA, 0x01]);
    }
}
