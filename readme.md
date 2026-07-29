# Clippy

A desktop clipboard manager that lives in your system tray, continuously monitors your clipboard, and gives you instant access to your copy history.

Press **Ctrl+Shift+V** (or **Cmd+Shift+V** on macOS) to open the popup at your cursor — search, pin, delete, or re-copy anything you've ever copied.

## Features

- **Automatic clipboard monitoring** — text and images are captured the moment you copy them (800ms polling interval)
- **Persistent history** — everything saved to `clipboard-history.json` in your user data directory, survives app restarts
- **50-item cap with pinning** — pinned items are never pruned; unpinned items rotate out oldest-first when the limit is reached
- **Frameless popup** — opens at your cursor position, auto-hides when it loses focus
- **Search** — filter history by content in real time
- **Tabbed views** — All Items, History (chronological), Top (most-used), Notes (labeled items)
- **Pin / Delete** — per-item actions on hover
- **Manual add** — circular "+" button opens a snippet dialog
- **Usage tracking** — each item tracks copy count and last-used timestamp
- **System tray** — icon with context menu (Open / Quit)
- **Cross-platform** — Windows (NSIS), macOS (DMG), Linux (AppImage + deb)

## Keyboard Shortcut

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+V` / `Cmd+Shift+V` | Toggle clipboard popup |
| `Escape` | Close add-snippet modal |
| `Ctrl+Enter` | Confirm add-snippet |

## Tech Stack

- **Electron 23** — cross-platform desktop shell
- **Vanilla JS** — no framework, no build step
- **electron-builder** — packaging and installer generation
- **electron-updater** — auto-update (commented out, ready to enable)

## Project Structure

```
├── main.js               # Main process: tray, shortcuts, clipboard polling, IPC
├── preload.js            # Secure context bridge (contextBridge)
├── index.html            # Popup UI layout
├── style.css             # Dark theme (Inter font, #0a0a0a/#1c1c1e)
├── app.js                # Renderer logic: rendering, search, tabs, CRUD
├── package.json          # Dependencies and electron-builder config
├── build/
│   └── icons/
│       ├── icon.png      # 512×512 app icon (generated)
│       ├── icon.ico      # Windows placeholder
│       └── icon.icns     # macOS placeholder
└── dist/                 # Build output (gitignored)
```

## Getting Started

### Prerequisites

- Node.js 18+
- npm

### Install

```bash
git clone <repo-url> clippy
cd clippy
npm install
```

### Run (development)

```bash
npm start
```

The app starts in the system tray immediately. Press **Ctrl+Shift+V** to open the popup.

## Building Installers

### Windows

```powershell
npm run dist:win
# Output: dist\Clippy Setup 1.0.0.exe
```

### macOS (requires macOS host)

```bash
npm run dist:mac
# Output: dist\Clippy-1.0.0.dmg
```

### Linux

```bash
npm run dist:linux
# Output: dist\Clippy-1.0.0.AppImage + dist\clipboard-manager_1.0.0_amd64.deb
```

### All platforms

```bash
npm run dist:all
```

Portable (unpacked) directories can also be produced:

```bash
npm run pack
# Output: dist/{platform}-unpacked/
```

## Auto-Update

Auto-update support is included via `electron-updater` but commented out. To enable:

1. Uncomment the auto-update block in `main.js` (around line 245)
2. Add a `publish` configuration to the `build` block in `package.json`:

```json
"publish": {
  "provider": "github",
  "owner": "your-org",
  "repo": "clippy"
}
```

3. Publish releases with proper semver tags on GitHub (or switch to `s3` / `generic` / `snapStore`)

## Configuration

The build configuration lives in `package.json` under the `"build"` key:

| Field | Value |
|-------|-------|
| `appId` | `com.clipboard.manager` |
| `productName` | Clippy |
| `asar` | `true` (packages app into archive) |
| `directories.output` | `dist` |
| `win.target` | NSIS (x64, oneClick: false) |
| `mac.target` | DMG (x64 + arm64) |
| `linux.target` | AppImage + deb (x64) |

## Storage

Clipboard history is stored at:

- **Windows**: `%APPDATA%/Clippy/clipboard-history.json`
- **macOS**: `~/Library/Application Support/Clippy/clipboard-history.json`
- **Linux**: `~/.config/Clippy/clipboard-history.json`

## License

MIT
