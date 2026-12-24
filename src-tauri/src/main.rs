#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Child, Command},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{
    menu::{Menu, MenuItem},
    Emitter,
    tray::{TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_updater::{Update, UpdaterExt};

const TRAY_ID: &str = "momento-tray";

struct Sidecar(Mutex<Option<Child>>);
struct Settings {
    run_in_background: AtomicBool,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok()
        .map(PathBuf::from)
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn sidecar_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let p = exe.parent()?.join("momento-server.exe");
    if p.exists() {
        return Some(p);
    }
    if cfg!(debug_assertions) {
        let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join("momento-server-x86_64-pc-windows-msvc.exe");
        if dev.exists() {
            return Some(dev);
        }
    }
    None
}

fn start_sidecar(state: &Sidecar) {
    let Some(path) = sidecar_path() else {
        eprintln!("[Momento] momento-server.exe was not found next to the app");
        return;
    };
    let mut cmd = Command::new(&path);
    cmd.env("PORT", "8787").env("HOST", "127.0.0.1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    match cmd.spawn() {
        Ok(child) => *state.0.lock().unwrap() = Some(child),
        Err(e) => eprintln!("[Momento] could not start the server: {e}"),
    }
}

/// Keeps the app's own pages and the sign-in pages inside the window. Any other
/// link (the website, GitHub, and so on) opens in the default browser instead.
fn allow_in_app(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "about" | "data" | "blob" => return true,
        _ => {}
    }
    let host = url.host_str().unwrap_or("");
    let is_local = host == "tauri.localhost" || host == "localhost" || host == "127.0.0.1";
    let is_auth = host.ends_with("supabase.co")
        || host.ends_with("google.com")
        || host.ends_with("discord.com")
        || host.ends_with("discordapp.com");
    if is_local || is_auth {
        return true;
    }
    let _ = std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", url.as_str()])
        .spawn();
    false
}

fn create_main_window(app: &App) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Momento")
        .inner_size(1280.0, 860.0)
        .min_inner_size(900.0, 640.0)
        .resizable(true)
        .on_navigation(|url| allow_in_app(url))
        .build()?;
    Ok(())
}

fn build_tray(app: &App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show Momento", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Momento")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::DoubleClick { .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;
    tray.set_visible(false)?;
    Ok(())
}

fn set_run_in_background(app: &AppHandle, enabled: bool) {
    app.state::<Settings>()
        .run_in_background
        .store(enabled, Ordering::SeqCst);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_visible(enabled);
    }
}

fn set_autostart(app: &AppHandle, enabled: bool) {
    if cfg!(debug_assertions) {
        eprintln!("[Momento] open at login is ignored in dev builds");
        return;
    }
    let launcher = app.autolaunch();
    let result = if enabled { launcher.enable() } else { launcher.disable() };
    if let Err(e) = result {
        eprintln!("[Momento] open at login failed: {e}");
    }
}

#[tauri::command]
fn set_run_in_background_cmd(app: AppHandle, enabled: bool) {
    set_run_in_background(&app, enabled);
}

#[tauri::command]
fn set_open_at_login(app: AppHandle, enabled: bool) {
    set_autostart(&app, enabled);
}

#[tauri::command]
fn get_open_at_login(app: AppHandle) -> bool {
    if cfg!(debug_assertions) {
        return false;
    }
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn apply_startup_prefs(app: AppHandle, prefs: Value) {
    if prefs["runInBackground"].as_bool() == Some(true) {
        set_run_in_background(&app, true);
    }
    if let Some(enabled) = prefs["openAtLogin"].as_bool() {
        set_autostart(&app, enabled);
    }
}

struct Pending {
    update: Mutex<Option<Update>>,
    bytes: Mutex<Option<Vec<u8>>>,
}

fn emit(app: &AppHandle, payload: Value) {
    let _ = app.emit("momento-update-status", payload);
}

async fn check_impl(app: &AppHandle) -> Value {
    if cfg!(debug_assertions) {
        return json!({ "ok": false, "reason": "dev-or-missing" });
    }
    emit(app, json!({ "status": "checking" }));
    let updater = match app.updater() {
        Ok(u) => u,
        Err(e) => return json!({ "ok": false, "reason": e.to_string() }),
    };
    match updater.check().await {
        Ok(Some(update)) => {
            let version = update.version.clone();
            *app.state::<Pending>().update.lock().unwrap() = Some(update);
            emit(app, json!({ "status": "available", "version": version }));
            json!({ "ok": true, "available": true, "version": version })
        }
        Ok(None) => {
            emit(app, json!({ "status": "none" }));
            json!({ "ok": true, "available": false })
        }
        Err(e) => json!({ "ok": false, "reason": e.to_string() }),
    }
}

#[tauri::command]
async fn check_for_updates(app: AppHandle) -> Value {
    check_impl(&app).await
}

#[tauri::command]
async fn download_update(app: AppHandle) -> Value {
    let update = app.state::<Pending>().update.lock().unwrap().take();
    let Some(update) = update else {
        return json!({ "ok": false, "reason": "no update waiting" });
    };
    let version = update.version.clone();
    let mut transferred: u64 = 0;
    let progress_app = app.clone();
    let result = update
        .download(
            |chunk, total| {
                transferred += chunk as u64;
                let percent = total
                    .map(|t| transferred as f64 / t as f64 * 100.0)
                    .unwrap_or(0.0);
                emit(
                    &progress_app,
                    json!({ "status": "downloading", "percent": percent, "transferred": transferred, "total": total }),
                );
            },
            || {},
        )
        .await;
    match result {
        Ok(bytes) => {
            *app.state::<Pending>().bytes.lock().unwrap() = Some(bytes);
            *app.state::<Pending>().update.lock().unwrap() = Some(update);
            emit(&app, json!({ "status": "ready", "version": version }));
            json!({ "ok": true })
        }
        Err(e) => {
            emit(&app, json!({ "status": "none" }));
            json!({ "ok": false, "error": e.to_string() })
        }
    }
}

#[tauri::command]
fn quit_and_install_update(app: AppHandle) -> bool {
    let update = app.state::<Pending>().update.lock().unwrap().take();
    let bytes = app.state::<Pending>().bytes.lock().unwrap().take();
    match (update, bytes) {
        (Some(update), Some(bytes)) => {
            if let Err(e) = update.install(bytes) {
                eprintln!("[Momento] update install failed: {e}");
                return false;
            }
            app.restart()
        }
        _ => false,
    }
}

#[tauri::command]
fn clear_update_cache() -> bool {
    true
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

fn sanitize_account(s: &str) -> String {
    let lower = s.to_lowercase();
    let mut out = String::new();
    let mut prev_underscore = false;
    for c in lower.chars() {
        if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
            out.push(c);
            prev_underscore = false;
        } else if !prev_underscore {
            out.push('_');
            prev_underscore = true;
        }
    }
    out.truncate(64);
    if out.is_empty() {
        "local".to_string()
    } else {
        out
    }
}

fn sanitize_name(s: &str) -> String {
    let trimmed = s.trim();
    let mut out = String::new();
    let mut prev_underscore = false;
    for c in trimmed.chars() {
        if "<>:\"/\\|?*".contains(c) || (c as u32) < 0x20 {
            if !prev_underscore {
                out.push('_');
                prev_underscore = true;
            }
        } else {
            out.push(c);
            prev_underscore = false;
        }
    }
    let collapsed = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut: String = collapsed.chars().take(80).collect();
    if cut.is_empty() {
        "restore-point".to_string()
    } else {
        cut
    }
}

fn backup_root() -> PathBuf {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        candidates.push(PathBuf::from(r"C:\Momento\backup"));
        if let Some(h) = home_dir() {
            candidates.push(h.join("Momento").join("backup"));
        }
    }
    if let Some(h) = home_dir() {
        candidates.push(h.join("Momento").join("backup"));
    }
    candidates
        .iter()
        .find(|c| c.parent().map(|p| p.exists()).unwrap_or(false))
        .cloned()
        .unwrap_or_else(|| candidates.first().cloned().unwrap_or_else(|| PathBuf::from("backup")))
}

fn account_dir(account: &str) -> Result<PathBuf, String> {
    let dir = backup_root().join(account);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn read_backup(path: &Path) -> Option<Value> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<Value>(&raw).ok()
}

fn is_momento_backup_for(j: &Value, account: &str) -> bool {
    j["momentoBackup"].as_i64() == Some(1)
        && sanitize_account(j["account"].as_str().unwrap_or("")) == account
}

#[tauri::command]
fn backup_create(payload: Value) -> Value {
    let account = sanitize_account(payload["account"].as_str().unwrap_or(""));
    let name = sanitize_name(payload["name"].as_str().unwrap_or(""));
    let data = payload["data"].clone();
    if !data.is_object() {
        return json!({ "ok": false, "error": "No data to back up" });
    }
    let dir = match account_dir(&account) {
        Ok(d) => d,
        Err(e) => return json!({ "ok": false, "error": e }),
    };
    let created = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let stamp = created.replace(':', "-").replace('.', "-");
    let file = dir.join(format!("{name}__{stamp}.json"));
    let blob = json!({
        "momentoBackup": 1,
        "account": account,
        "name": name,
        "createdAt": created,
        "data": data
    });
    let text = match serde_json::to_string_pretty(&blob) {
        Ok(t) => t,
        Err(e) => return json!({ "ok": false, "error": e.to_string() }),
    };
    if let Err(e) = fs::write(&file, text) {
        return json!({ "ok": false, "error": e.to_string() });
    }
    json!({
        "ok": true,
        "path": file.to_string_lossy(),
        "account": account,
        "name": name
    })
}

#[tauri::command]
fn backup_list(payload: Value) -> Value {
    let account = sanitize_account(payload["account"].as_str().unwrap_or(""));
    let dir = match account_dir(&account) {
        Ok(d) => d,
        Err(e) => return json!({ "ok": false, "error": e, "items": [] }),
    };
    let entries = match fs::read_dir(&dir) {
        Ok(e) => e,
        Err(e) => return json!({ "ok": false, "error": e.to_string(), "items": [] }),
    };
    let mut items: Vec<Value> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let file = entry.file_name().to_string_lossy().to_string();
        if !file.ends_with(".json") {
            continue;
        }
        let Some(j) = read_backup(&path) else { continue };
        if !is_momento_backup_for(&j, &account) {
            continue;
        }
        items.push(json!({
            "file": file,
            "path": path.to_string_lossy(),
            "name": j["name"].as_str().map(|s| s.to_string()).unwrap_or_else(|| file.clone()),
            "account": j["account"],
            "createdAt": j["createdAt"]
        }));
    }
    items.sort_by(|a, b| {
        let ka = a["createdAt"].as_str().unwrap_or("");
        let kb = b["createdAt"].as_str().unwrap_or("");
        kb.cmp(ka)
    });
    json!({ "ok": true, "account": account, "items": items, "dir": dir.to_string_lossy() })
}

#[tauri::command]
fn backup_restore(payload: Value) -> Value {
    let account = sanitize_account(payload["account"].as_str().unwrap_or(""));
    let raw_file = payload["file"].as_str().unwrap_or("");
    let file_name = Path::new(raw_file)
        .file_name()
        .and_then(|f| f.to_str())
        .unwrap_or("")
        .to_string();
    if !file_name.ends_with(".json") {
        return json!({ "ok": false, "error": "Invalid backup file" });
    }
    let dir = match account_dir(&account) {
        Ok(d) => d,
        Err(e) => return json!({ "ok": false, "error": e }),
    };
    let full = dir.join(&file_name);
    if !full.exists() {
        return json!({ "ok": false, "error": "Backup not found" });
    }
    let Some(j) = read_backup(&full) else {
        return json!({ "ok": false, "error": "Unreadable backup file" });
    };
    if j["momentoBackup"].as_i64() != Some(1) {
        return json!({ "ok": false, "error": "Not a Momento backup" });
    }
    if !is_momento_backup_for(&j, &account) {
        return json!({ "ok": false, "error": "This backup belongs to another account" });
    }
    if !j["data"].is_object() {
        return json!({ "ok": false, "error": "Backup has no data" });
    }
    json!({
        "ok": true,
        "data": j["data"],
        "name": j["name"],
        "createdAt": j["createdAt"],
        "account": j["account"]
    })
}

#[tauri::command]
fn backup_delete(payload: Value) -> Value {
    let account = sanitize_account(payload["account"].as_str().unwrap_or(""));
    let raw_file = payload["file"].as_str().unwrap_or("");
    let file_name = Path::new(raw_file)
        .file_name()
        .and_then(|f| f.to_str())
        .unwrap_or("")
        .to_string();
    if !file_name.ends_with(".json") {
        return json!({ "ok": false, "error": "Invalid backup file" });
    }
    let dir = match account_dir(&account) {
        Ok(d) => d,
        Err(e) => return json!({ "ok": false, "error": e }),
    };
    let full = dir.join(&file_name);
    if !full.exists() {
        return json!({ "ok": false, "error": "Backup not found" });
    }
    let Some(j) = read_backup(&full) else {
        return json!({ "ok": false, "error": "Unreadable backup file" });
    };
    if j["momentoBackup"].as_i64() != Some(1) {
        return json!({ "ok": false, "error": "Not a Momento backup" });
    }
    if !is_momento_backup_for(&j, &account) {
        return json!({ "ok": false, "error": "This backup belongs to another account" });
    }
    if let Err(e) = fs::remove_file(&full) {
        return json!({ "ok": false, "error": e.to_string() });
    }
    json!({ "ok": true, "file": file_name })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Pending {
            update: Mutex::new(None),
            bytes: Mutex::new(None),
        })
        .manage(Sidecar(Mutex::new(None)))
        .manage(Settings {
            run_in_background: AtomicBool::new(false),
        })
        .invoke_handler(tauri::generate_handler![
            set_run_in_background_cmd,
            set_open_at_login,
            get_open_at_login,
            apply_startup_prefs,
            check_for_updates,
            download_update,
            quit_and_install_update,
            clear_update_cache,
            get_app_version,
            backup_create,
            backup_list,
            backup_restore,
            backup_delete
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let keep_running = window
                    .app_handle()
                    .state::<Settings>()
                    .run_in_background
                    .load(Ordering::SeqCst);
                if keep_running {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            start_sidecar(&app.state::<Sidecar>());
            create_main_window(app)?;
            build_tray(app)?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(20));
                let _ = tauri::async_runtime::block_on(check_impl(&handle));
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Momento")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(mut child) = app.state::<Sidecar>().0.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
        });
}
