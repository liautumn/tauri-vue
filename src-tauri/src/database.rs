use crate::activity;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use std::fs;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct Database(Mutex<Connection>);

const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS demo_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        age INTEGER NOT NULL CHECK (age BETWEEN 0 AND 150),
        email TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );";

pub fn initialize(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?.join("database");
    fs::create_dir_all(&dir)?;
    let connection = Connection::open(dir.join("app.sqlite3"))?;
    connection.execute_batch("PRAGMA journal_mode = WAL;")?;
    connection.execute_batch(SCHEMA)?;
    app.manage(Database(Mutex::new(connection)));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserQuery {
    keyword: String,
    page: u32,
    page_size: u32,
    descending: bool,
}

#[derive(Deserialize)]
pub struct UserInput {
    id: Option<i64>,
    name: String,
    age: i64,
    email: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UserRow {
    id: i64,
    name: String,
    age: i64,
    email: String,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize)]
pub struct Users {
    rows: Vec<UserRow>,
    total: u32,
    page: u32,
}

fn list_users(connection: &Connection, query: UserQuery) -> Result<Users, rusqlite::Error> {
    let keyword = query.keyword.trim();
    let filter = "WHERE instr(lower(name), lower(?1)) > 0 OR instr(lower(email), lower(?1)) > 0";
    let total: u32 = connection.query_row(
        &format!("SELECT count(*) FROM demo_users {filter}"),
        [keyword],
        |row| row.get(0),
    )?;
    let size = query.page_size.clamp(1, 100);
    let page = query.page.clamp(1, total.div_ceil(size).max(1));
    let order = if query.descending { "DESC" } else { "ASC" };
    let mut statement = connection.prepare(&format!(
        "SELECT id, name, age, email, created_at, updated_at FROM demo_users
         {filter} ORDER BY id {order} LIMIT ?2 OFFSET ?3"
    ))?;
    let rows = statement
        .query_map(params![keyword, size, (page - 1) * size], |row| {
            Ok(UserRow {
                id: row.get(0)?,
                name: row.get(1)?,
                age: row.get(2)?,
                email: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Users { rows, total, page })
}

fn save_user(connection: &Connection, input: UserInput) -> Result<(), String> {
    let name = input.name.trim();
    let email = input.email.trim();
    let valid_email = email.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty()
            && domain
                .split_once('.')
                .is_some_and(|(name, suffix)| !name.is_empty() && !suffix.is_empty())
            && !domain.contains('@')
            && !email.chars().any(char::is_whitespace)
    });
    if name.is_empty()
        || name.chars().count() > 100
        || !(0..=150).contains(&input.age)
        || email.len() > 254
        || !valid_email
    {
        return Err("invalid_user".into());
    }
    let affected = match input.id {
        Some(id) => connection.execute(
            "UPDATE demo_users SET name = ?1, age = ?2, email = ?3,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?4",
            params![name, input.age, email, id],
        ),
        None => connection.execute(
            "INSERT INTO demo_users (name, age, email) VALUES (?1, ?2, ?3)",
            params![name, input.age, email],
        ),
    }
    .map_err(|error| match &error {
        rusqlite::Error::SqliteFailure(code, _) if code.extended_code == 2067 => {
            "duplicate_email".into()
        }
        _ => error.to_string(),
    })?;
    if affected == 0 {
        return Err("missing_user".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn sqlite_users(state: State<'_, Database>, query: UserQuery) -> Result<Users, String> {
    let connection = state.0.lock().map_err(|error| error.to_string())?;
    list_users(&connection, query).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn sqlite_save(
    app: AppHandle,
    state: State<'_, Database>,
    input: UserInput,
) -> Result<(), String> {
    let connection = state.0.lock().map_err(|error| error.to_string())?;
    let result = save_user(&connection, input);
    let _ = activity::record(
        &app,
        "sqlite",
        if result.is_ok() {
            "user saved"
        } else {
            "save failed"
        },
    );
    result
}

#[tauri::command]
pub async fn sqlite_delete(
    app: AppHandle,
    state: State<'_, Database>,
    id: i64,
) -> Result<(), String> {
    let connection = state.0.lock().map_err(|error| error.to_string())?;
    let affected = connection
        .execute("DELETE FROM demo_users WHERE id = ?1", [id])
        .map_err(|error| error.to_string())?;
    if affected == 0 {
        return Err("missing_user".into());
    }
    let _ = activity::record(&app, "sqlite", "user deleted");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_searches_and_clamps_the_page() {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(SCHEMA).unwrap();
        let input = |name: &str| UserInput {
            id: None,
            name: name.into(),
            age: 18,
            email: "device@example.com".into(),
        };
        save_user(&connection, input("Sender 100%")).unwrap();
        assert_eq!(
            save_user(&connection, input("Duplicate")).unwrap_err(),
            "duplicate_email"
        );
        let result = list_users(
            &connection,
            UserQuery {
                keyword: "%".into(),
                page: 5,
                page_size: 15,
                descending: true,
            },
        )
        .unwrap();
        assert_eq!(
            (result.total, result.page, result.rows[0].name.as_str()),
            (1, 1, "Sender 100%")
        );
    }
}
