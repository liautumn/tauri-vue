mod activity;
mod database;
mod mqtt;
mod transport;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(activity::ActivityLog::default())
        .manage(transport::Transports::default())
        .manage(mqtt::Broker::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            database::initialize(app.handle())?;
            let _ = activity::record(app.handle(), "app", "started");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            activity::app_activity,
            activity::desktop_target,
            activity::updater_configured,
            database::sqlite_users,
            database::sqlite_save,
            database::sqlite_delete,
            transport::serial_ports,
            transport::transport_connect,
            transport::transport_send,
            transport::transport_disconnect,
            mqtt::mqtt_connect,
            mqtt::mqtt_disconnect,
            mqtt::mqtt_action,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tauri Vue");
}
