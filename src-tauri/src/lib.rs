//! Finance Sandbox's app shell. The whole app is the web front end built by
//! Vite; the shell adds only what a web view cannot do safely on its own:
//!
//! - a durable file store for the simulations (store.rs);
//! - the signed-in session in the OS credential store (session.rs);
//! - the device's platform, sent to the server at sign-in.
//!
//! The window may call only these commands (capabilities/default.json). There
//! is no file system, shell, HTTP or updater plugin.

pub mod session;
pub mod store;

use session::Sessions;
use store::FileStore;
use tauri::Manager;

#[tauri::command]
fn store_read(store: tauri::State<'_, FileStore>, name: String) -> Result<Option<String>, String> {
    store.read(&name).map_err(|e| e.to_string())
}

#[tauri::command]
fn store_write(store: tauri::State<'_, FileStore>, name: String, text: String) -> Result<(), String> {
    store.write(&name, &text).map_err(|e| e.to_string())
}

#[tauri::command]
fn store_remove(store: tauri::State<'_, FileStore>, name: String) -> Result<(), String> {
    store.remove(&name).map_err(|e| e.to_string())
}

#[tauri::command]
fn session_read(sessions: tauri::State<'_, Sessions>) -> Result<Option<String>, String> {
    sessions.read()
}

#[tauri::command]
fn session_write(sessions: tauri::State<'_, Sessions>, text: String) -> Result<(), String> {
    sessions.write(&text)
}

#[tauri::command]
fn session_clear(sessions: tauri::State<'_, Sessions>) -> Result<(), String> {
    sessions.clear()
}

/// The operating system the app was built for. The front end tells iPad from
/// iPhone by screen size, which the web view knows better.
#[tauri::command]
fn device_platform() -> &'static str {
    if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "other"
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let secrets = session::platform_secrets(&app.config().identifier, &data_dir);
            app.manage(FileStore::new(data_dir.join("store")));
            app.manage(Sessions::new(secrets, data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            store_read,
            store_write,
            store_remove,
            session_read,
            session_write,
            session_clear,
            device_platform,
        ])
        .run(tauri::generate_context!())
        .expect("Finance Sandbox could not start");
}
