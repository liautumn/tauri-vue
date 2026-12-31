use chrono::Local;
use std::{fs, io::Write, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct ActivityLog(Mutex<()>);

fn append(app: &AppHandle, line: &str) -> std::io::Result<()> {
    let guard = app.state::<ActivityLog>();
    let _write = guard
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
    writeln!(file, "{line}")
}

pub fn record(app: &AppHandle, area: &str, action: &str) -> std::io::Result<()> {
    let line = format!("{} [{area}] {action}", Local::now().to_rfc3339());
    append(app, &line)
}

#[tauri::command]
pub fn app_log(
    app: AppHandle,
    level: &str,
    scope: &str,
    message: &str,
    details: Option<serde_json::Value>,
) -> Result<(), String> {
    let level = match level {
        "info" => "INFO",
        "warn" => "WARN",
        "error" => "ERROR",
        _ => return Err("Invalid log level".into()),
    };
    let valid_scope = !scope.is_empty()
        && scope.len() <= 40
        && scope
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'));
    if !valid_scope
        || message.is_empty()
        || message.len() > 2000
        || message.bytes().any(|byte| byte < 0x20 || byte == 0x7f)
    {
        return Err("Invalid log payload".into());
    }
    let suffix = match details {
        Some(serde_json::Value::Null) | None => String::new(),
        Some(value) => {
            let text = value.to_string();
            let truncated: String = text.chars().take(4000).collect();
            format!(" {truncated}")
        }
    };
    let line = format!(
        "{} [{level}] [{scope}] {message}{suffix}",
        Local::now().to_rfc3339()
    );
    append(&app, &line).map_err(|error| error.to_string())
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
