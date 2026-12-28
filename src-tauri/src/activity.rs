use chrono::Local;
use std::{fs, io::Write, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct ActivityLog(Mutex<()>);

pub fn record(app: &AppHandle, area: &str, action: &str) -> std::io::Result<()> {
    let _guard = app.state::<ActivityLog>();
    let _write = _guard
        .0
        .lock()
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    let dir = app.path().app_log_dir().map_err(std::io::Error::other)?;
    fs::create_dir_all(&dir)?;
    let now = Local::now();
    let path: PathBuf = dir.join(format!("{}.log", now.format("%Y-%m-%d")));
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?;
    writeln!(file, "{} [{area}] {action}", now.to_rfc3339())
}

#[tauri::command]
pub fn app_activity(app: AppHandle, area: &str, action: &str) -> Result<(), String> {
    if [area, action].iter().any(|value| {
        value.is_empty()
            || value.len() > 80
            || !value
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b' '))
    }) {
        return Err("Invalid activity label".into());
    }
    record(&app, area, action).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn updater_configured(app: AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("pubkey"))
        .and_then(|key| key.as_str())
        .is_some_and(|key| !key.trim().is_empty())
}

#[tauri::command]
pub fn desktop_target() -> (&'static str, &'static str) {
    (std::env::consts::OS, std::env::consts::ARCH)
}
