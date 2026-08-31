# Clippy — Tauri edition

A rebuild of the Clippy clipboard manager on [Tauri v2](https://tauri.app) (Rust backend + system webview) instead of Electron. Same UI and feature set, a fraction of the binary size and memory footprint.

## Features

- Persistent clipboard history (text + images), max 50 items, pinned items always kept
- **Explicit, opt-in capture** — a normal copy (⌘C / Ctrl+C) is **not** saved. Press **⌘⇧C / Ctrl+Shift+C** to save whatever is currently on the clipboard into Clippy, with a "Saved to clipboard history" notification as confirmation.
- Pin, delete, clear-unpinned, copy-back, add manual snippet, per-item labels
- Search + tabs (All / History / Top / Notes)
- Frameless, always-on-top window that pops up near the cursor
- Global shortcut **⌘⇧V** (macOS) / **Ctrl+Shift+V** (Win/Linux) to toggle the window
- System-tray menu: Open, Launch at startup (checkable), Quit
- Auto-hide on blur; launch-at-startup via the autostart plugin, with a one-time first-run prompt
- Tray-only on macOS (no dock icon)

### Shortcuts

| Shortcut | Action |
|---|---|
| ⌘⇧V / Ctrl+Shift+V | Toggle the Clippy window |
| ⌘⇧C / Ctrl+Shift+C | Save the current clipboard into history |

## Architecture

| Concern | Electron | Tauri |
|---|---|---|
| Backend | `main.js` (Node) | `src-tauri/src/main.rs` (Rust) |
| IPC | `ipcMain` / `preload.js` | `#[tauri::command]` + `tauri-shim.js` |
| Clipboard | `electron.clipboard` (800 ms poll) | `tauri-plugin-clipboard-manager` (read on capture shortcut) |
| Global shortcut | `globalShortcut` | `tauri-plugin-global-shortcut` |
| Autostart | `app.setLoginItemSettings` | `tauri-plugin-autostart` |
| Storage | JSON in `userData` | JSON in `app_data_dir` |

The frontend (`src/index.html`, `style.css`, `app.js`) is reused unchanged. `src/tauri-shim.js` maps the old `window.electronAPI` surface onto Tauri's `invoke`/`listen`, so `app.js` didn't need edits.

Data lives at `~/Library/Application Support/com.clipboard.manager/clipboard-history.json` (macOS).

## Develop

```bash
npm install
npm run dev      # tauri dev — hot-runs the debug binary
```

In debug builds the window auto-shows on launch and does **not** auto-hide on blur (so devtools stays usable). Release builds start hidden (tray-only) and hide on blur.

## Build a distributable

```bash
npm run build    # tauri build — produces .app + .dmg under src-tauri/target/release/bundle
```
