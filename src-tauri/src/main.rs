// Prevents an extra console window on Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const MAX_ITEMS: usize = 50;
const POLL_INTERVAL_MS: u64 = 800;

// ─── Model ───────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    #[serde(rename = "type")]
    item_type: String,
    content: String,
    #[serde(default)]
    pinned: bool,
    added_at: u64,
    last_used_at: u64,
    #[serde(default)]
    use_count: u64,
    #[serde(default)]
    category: String,
    #[serde(default)]
    label: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Store {
    items: Vec<Item>,
}

#[derive(Default)]
struct PollState {
    last_text: String,
    last_image_hash: String,
}

// ─── Storage ─────────────────────────────────────────────────────────────

fn data_dir(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_data_dir()
        .expect("no app data dir available");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn storage_path(app: &AppHandle) -> PathBuf {
    data_dir(app).join("clipboard-history.json")
}

fn config_path(app: &AppHandle) -> PathBuf {
    data_dir(app).join("config.json")
}

#[derive(Serialize, Deserialize, Default)]
struct Config {
    /// True once the first-run "launch at login?" prompt has been shown.
    #[serde(default)]
    first_run_prompted: bool,
}

fn load_config(app: &AppHandle) -> Config {
    fs::read_to_string(config_path(app))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_config(app: &AppHandle, config: &Config) {
    if let Ok(json) = serde_json::to_string_pretty(config) {
        let _ = fs::write(config_path(app), json);
    }
}

fn load_items(app: &AppHandle) -> Vec<Item> {
    match fs::read_to_string(storage_path(app)) {
        Ok(s) => serde_json::from_str::<Store>(&s)
            .map(|st| st.items)
            .unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

/// Persists items, keeping every pinned item and trimming unpinned ones so the
/// total never exceeds MAX_ITEMS. Returns the trimmed, saved list.
fn save_items(app: &AppHandle, items: Vec<Item>) -> Vec<Item> {
    let (pinned, unpinned): (Vec<Item>, Vec<Item>) = items.into_iter().partition(|i| i.pinned);
    let max_unpinned = MAX_ITEMS.saturating_sub(pinned.len());
    let mut final_items = pinned;
    final_items.extend(unpinned.into_iter().take(max_unpinned));
    if let Ok(json) = serde_json::to_string_pretty(&Store {
        items: final_items.clone(),
    }) {
        let _ = fs::write(storage_path(app), json);
    }
    final_items
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

static COUNTER: AtomicU64 = AtomicU64::new(0);

fn gen_id() -> String {
    let c = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{:x}{:x}", now_ms(), c)
}

/// Adds an item; if identical content already exists it is bumped to the front
/// and returns None, otherwise returns the newly created item.
fn add_item_internal(app: &AppHandle, item_type: &str, content: String) -> Option<Item> {
    let mut items = load_items(app);
    if let Some(pos) = items
        .iter()
        .position(|i| i.item_type == item_type && i.content == content)
    {
        items[pos].last_used_at = now_ms();
        items[pos].use_count += 1;
        let it = items.remove(pos);
        items.insert(0, it);
        save_items(app, items);
        return None;
    }
    let content = if item_type == "image" {
        content
    } else {
        content.chars().take(50000).collect()
    };
    let item = Item {
        id: gen_id(),
        item_type: item_type.to_string(),
        content,
        pinned: false,
        added_at: now_ms(),
        last_used_at: now_ms(),
        use_count: 1,
        category: "all".into(),
        label: String::new(),
    };
    items.insert(0, item.clone());
    save_items(app, items);
    Some(item)
}

// ─── Image helpers ───────────────────────────────────────────────────────

fn hash_image(img: &tauri::image::Image) -> String {
    let rgba = img.rgba();
    let mut hash: i64 = 0;
    for &b in rgba.iter().take(1024) {
        hash = (hash << 5).wrapping_sub(hash).wrapping_add(b as i64);
        hash &= 0xffff_ffff;
    }
    format!("{}x{}:{}", img.width(), img.height(), hash)
}

fn image_to_data_url(img: &tauri::image::Image) -> Option<String> {
    let (w, h) = (img.width(), img.height());
    let rgba = img.rgba().to_vec();
    let buf = image::RgbaImage::from_raw(w, h, rgba)?;
    let mut png: Vec<u8> = Vec::new();
    {
        use image::ImageEncoder;
        let encoder = image::codecs::png::PngEncoder::new(&mut png);
        encoder
            .write_image(buf.as_raw(), w, h, image::ExtendedColorType::Rgba8)
            .ok()?;
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
    Some(format!("data:image/png;base64,{}", b64))
}

fn data_url_to_image(data_url: &str) -> Option<tauri::image::Image<'static>> {
    let comma = data_url.find(',')?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_url[comma + 1..].as_bytes())
        .ok()?;
    let dyn_img = image::load_from_memory(&bytes).ok()?;
    let rgba = dyn_img.to_rgba8();
    let (w, h) = rgba.dimensions();
    Some(tauri::image::Image::new_owned(rgba.into_raw(), w, h))
}

// ─── Commands ────────────────────────────────────────────────────────────

#[tauri::command]
fn get_items(app: AppHandle) -> Vec<Item> {
    load_items(&app)
}

#[tauri::command]
fn add_item(app: AppHandle, item_type: String, content: String) -> Vec<Item> {
    add_item_internal(&app, &item_type, content);
    load_items(&app)
}

#[tauri::command]
fn delete_item(app: AppHandle, id: String) -> Vec<Item> {
    let mut items = load_items(&app);
    items.retain(|i| i.id != id);
    save_items(&app, items)
}

#[tauri::command]
fn toggle_pin(app: AppHandle, id: String) -> Vec<Item> {
    let mut items = load_items(&app);
    if let Some(it) = items.iter_mut().find(|i| i.id == id) {
        it.pinned = !it.pinned;
    }
    save_items(&app, items)
}

#[tauri::command]
fn clear_all(app: AppHandle) -> Vec<Item> {
    let pinned: Vec<Item> = load_items(&app).into_iter().filter(|i| i.pinned).collect();
    save_items(&app, pinned)
}

#[tauri::command]
fn update_label(app: AppHandle, id: String, label: String) -> Vec<Item> {
    let mut items = load_items(&app);
    if let Some(it) = items.iter_mut().find(|i| i.id == id) {
        it.label = label;
    }
    save_items(&app, items)
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

#[tauri::command]
fn copy_item(app: AppHandle, id: String) -> bool {
    let mut items = load_items(&app);
    let Some(pos) = items.iter().position(|i| i.id == id) else {
        return false;
    };
    let item = items[pos].clone();
    if item.item_type == "text" {
        let _ = app.clipboard().write_text(item.content.clone());
        // Remember what we just wrote so the poller doesn't re-add it.
        if let Some(state) = app.try_state::<Mutex<PollState>>() {
            let mut s = state.lock().unwrap();
            s.last_text = item.content.clone();
            s.last_image_hash.clear();
        }
    } else if item.item_type == "image" {
        if let Some(img) = data_url_to_image(&item.content) {
            let _ = app.clipboard().write_image(&img);
            if let Some(state) = app.try_state::<Mutex<PollState>>() {
                let mut s = state.lock().unwrap();
                s.last_image_hash = hash_image(&img);
                s.last_text.clear();
            }
        }
    }
    items[pos].last_used_at = now_ms();
    items[pos].use_count += 1;
    let it = items.remove(pos);
    items.insert(0, it);
    save_items(&app, items);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    true
}

#[tauri::command]
fn get_launch_at_startup(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_launch_at_startup(app: AppHandle, enable: bool) -> bool {
    let al = app.autolaunch();
    if enable {
        let _ = al.enable();
    } else {
        let _ = al.disable();
    }
    let _ = rebuild_tray_menu(&app);
    enable
}

// ─── Window ──────────────────────────────────────────────────────────────

fn emit_update(app: &AppHandle, item: &Item) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) {
            let _ = app.emit("clipboard-update", item);
        }
    }
}

fn show_window(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    let _ = app.emit("refresh-items", load_items(app));

    if let Ok(cursor) = app.cursor_position() {
        let size = w
            .outer_size()
            .unwrap_or(tauri::PhysicalSize::new(420, 620));
        let (mut x, mut y) = (cursor.x, cursor.y);
        let monitor = w
            .available_monitors()
            .ok()
            .and_then(|mons| {
                mons.into_iter().find(|m| {
                    let p = m.position();
                    let s = m.size();
                    let (px, py) = (p.x as f64, p.y as f64);
                    cursor.x >= px
                        && cursor.x < px + s.width as f64
                        && cursor.y >= py
                        && cursor.y < py + s.height as f64
                })
            })
            .or_else(|| w.primary_monitor().ok().flatten());
        if let Some(m) = monitor {
            let p = m.position();
            let s = m.size();
            let max_x = p.x as f64 + s.width as f64 - size.width as f64 - 10.0;
            let max_y = p.y as f64 + s.height as f64 - size.height as f64 - 10.0;
            if x > max_x {
                x = max_x;
            }
            if y > max_y {
                y = max_y;
            }
            if x < p.x as f64 + 10.0 {
                x = p.x as f64 + 10.0;
            }
            if y < p.y as f64 + 10.0 {
                y = p.y as f64 + 10.0;
            }
        }
        let _ = w.set_position(PhysicalPosition::new(x.round(), y.round()));
    }

    let _ = w.show();
    let _ = w.set_focus();
}

/// On the very first launch, show a native prompt asking to enable launch at
/// login. The choice is applied and the prompt is never shown again.
fn maybe_prompt_launch_at_startup(app: &AppHandle) {
    let mut config = load_config(app);
    if config.first_run_prompted {
        return;
    }
    // Persist immediately so a crash mid-dialog doesn't re-prompt forever.
    config.first_run_prompted = true;
    save_config(app, &config);

    let handle = app.clone();
    app.dialog()
        .message("Do you want Clippy to open automatically when you log in?\n\nYou can change this anytime from the tray menu.")
        .title("Launch Clippy at login")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Open at Login".to_string(),
            "Not Now".to_string(),
        ))
        .show(move |enable| {
            if enable {
                let _ = handle.autolaunch().enable();
            } else {
                let _ = handle.autolaunch().disable();
            }
            let _ = rebuild_tray_menu(&handle);
        });
}

fn toggle_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
        } else {
            show_window(app);
        }
    }
}

// ─── Tray ────────────────────────────────────────────────────────────────

fn tray_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let open = MenuItemBuilder::with_id("open", "Open Clipboard").build(app)?;
    let startup = CheckMenuItemBuilder::with_id("startup", "Launch at startup")
        .checked(enabled)
        .build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
    MenuBuilder::new(app)
        .item(&open)
        .separator()
        .item(&startup)
        .separator()
        .item(&quit)
        .build()
}

fn rebuild_tray_menu(app: &AppHandle) -> tauri::Result<()> {
    if let Some(tray) = app.tray_by_id("main") {
        tray.set_menu(Some(tray_menu(app)?))?;
    }
    Ok(())
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = tray_menu(app)?;
    let icon = app
        .default_window_icon()
        .cloned()
        .expect("no default window icon");
    TrayIconBuilder::with_id("main")
        .icon(icon)
        .icon_as_template(true)
        .tooltip("Clippy - Clipboard Manager")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_window(app),
            "startup" => {
                let al = app.autolaunch();
                let enabled = al.is_enabled().unwrap_or(false);
                if enabled {
                    let _ = al.disable();
                } else {
                    let _ = al.enable();
                }
                let _ = rebuild_tray_menu(app);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

// ─── Clipboard polling ───────────────────────────────────────────────────

fn check_clipboard(app: &AppHandle) {
    let cb = app.clipboard();

    if let Ok(text) = cb.read_text() {
        if !text.is_empty() {
            let changed = {
                let s = app.state::<Mutex<PollState>>();
                let s = s.lock().unwrap();
                text != s.last_text
            };
            if changed {
                {
                    let s = app.state::<Mutex<PollState>>();
                    let mut s = s.lock().unwrap();
                    s.last_text = text.clone();
                    s.last_image_hash.clear();
                }
                if let Some(item) = add_item_internal(app, "text", text) {
                    emit_update(app, &item);
                }
                return;
            }
        }
    }

    if let Ok(img) = cb.read_image() {
        let hash = hash_image(&img);
        let changed = {
            let s = app.state::<Mutex<PollState>>();
            let s = s.lock().unwrap();
            hash != s.last_image_hash
        };
        if changed {
            {
                let s = app.state::<Mutex<PollState>>();
                let mut s = s.lock().unwrap();
                s.last_image_hash = hash;
                s.last_text.clear();
            }
            if let Some(data_url) = image_to_data_url(&img) {
                if let Some(item) = add_item_internal(app, "image", data_url) {
                    emit_update(app, &item);
                }
            }
        }
    }
}

fn start_polling(app: AppHandle) {
    std::thread::spawn(move || {
        // Seed current clipboard so existing content isn't captured on launch.
        {
            let cb = app.clipboard();
            let text = cb.read_text().unwrap_or_default();
            let img_hash = cb.read_image().ok().map(|i| hash_image(&i)).unwrap_or_default();
            let s = app.state::<Mutex<PollState>>();
            let mut s = s.lock().unwrap();
            s.last_text = text;
            s.last_image_hash = img_hash;
        }
        loop {
            std::thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
            check_clipboard(&app);
        }
    });
}

// ─── Entry point ─────────────────────────────────────────────────────────

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_window(app);
                    }
                })
                .build(),
        )
        .manage(Mutex::new(PollState::default()))
        .invoke_handler(tauri::generate_handler![
            get_items,
            add_item,
            delete_item,
            toggle_pin,
            clear_all,
            update_label,
            copy_item,
            hide_window,
            get_launch_at_startup,
            set_launch_at_startup,
        ])
        .on_window_event(|_window, _event| {
            // Auto-hide on blur only in release, so devtools stays usable in dev.
            #[cfg(not(debug_assertions))]
            if let tauri::WindowEvent::Focused(false) = _event {
                let _ = _window.hide();
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();

            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            build_tray(&handle)?;

            #[cfg(target_os = "macos")]
            let mods = Modifiers::SUPER | Modifiers::SHIFT;
            #[cfg(not(target_os = "macos"))]
            let mods = Modifiers::CONTROL | Modifiers::SHIFT;
            let shortcut = Shortcut::new(Some(mods), Code::KeyV);
            if let Err(e) = app.global_shortcut().register(shortcut) {
                eprintln!("Failed to register global shortcut: {e}");
            }

            start_polling(handle.clone());

            // First run: ask whether to launch Clippy at login, then remember
            // the answer so we never prompt again.
            maybe_prompt_launch_at_startup(&handle);

            // In dev, show the window on launch so it can be inspected without
            // triggering the global shortcut. Release starts hidden (tray-only).
            #[cfg(debug_assertions)]
            show_window(&handle);

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Clippy");
}
