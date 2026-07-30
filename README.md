# Clippy

A lightweight desktop clipboard manager that runs in your system tray. Never lose track of what you copied.

Built with [Tauri v2](https://tauri.app) — Rust backend + native webview.

## Features

- **Clipboard history** — automatically captures text and images as you copy (polling every 800ms)
- **Pinning** — keep important items from being cleared (star icon on any item)
- **Search** — filter through your history by content
- **Tabs** — All, History, Top (by usage count), and Notes (items with labels)
- **Manual snippets** — add text items directly via the + button
- **Copy back** — click any item to copy it back to your clipboard
- **Auto-hide** — window closes when it loses focus (release builds)
- **Global shortcut** — `Ctrl+Shift+V` (Win/Linux) or `⌘⇧V` (macOS) to toggle the window
- **System tray** — open, toggle launch-at-startup, and quit from the tray menu
- **Persistent storage** — history saved to JSON at `~/Library/Application Support/com.clipboard.manager/clipboard-history.json`
- **50 item limit** — oldest unpinned items are automatically trimmed

## Screenshots

*(add screenshots here)*

## Getting started

### Prerequisites

- [Rust](https://rustup.rs/) (edition 2021, MSRV 1.77)
- Node.js and npm (for the Tauri CLI)

### Development

```bash
# Install dependencies
npm install

# Run in dev mode (window shows on launch, stays open on blur for DevTools)
npm run dev
```

### Build

```bash
npm run build
```

Produces a `.app` + `.dmg` (macOS) or `.exe` installer (Windows) under `src-tauri/target/release/bundle`.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+V` / `⌘⇧V` | Toggle Clippy window |
| `Escape` | Hide window (when no modal is open) |
| `Ctrl+Enter` | Confirm add-snippet modal |
| `Escape` | Close add-snippet modal |

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS (vanilla), JavaScript |
| Backend | Rust (Tauri v2) |
| Clipboard | `tauri-plugin-clipboard-manager` |
| Global shortcuts | `tauri-plugin-global-shortcut` |
| Autostart | `tauri-plugin-autostart` |
| Storage | Local JSON file |

## License

MIT
