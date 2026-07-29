const { app, clipboard, globalShortcut, Tray, Menu, BrowserWindow, nativeImage, ipcMain, screen, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const MAX_ITEMS = 50;
const POLL_INTERVAL = 800;

let tray = null;
let mainWindow = null;
let pollTimer = null;
let lastClipboardText = '';
let lastClipboardImageHash = '';
let launchAtStartup = false;

const isAutoStart = process.argv.includes('--autostart');

function getStoragePath() {
  return path.join(app.getPath('userData'), 'clipboard-history.json');
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(getConfigPath(), 'utf-8'));
  } catch {
    return {};
  }
}

function saveConfig(config) {
  fs.writeFileSync(getConfigPath(), JSON.stringify(config, null, 2));
}

function getLaunchAtStartup() {
  const config = loadConfig();
  return config.launchAtStartup === true;
}

function setLaunchAtStartup(enable) {
  const config = loadConfig();
  config.launchAtStartup = enable;
  saveConfig(config);

  if (process.platform === 'linux') {
    setLinuxAutoStart(enable);
  } else {
    app.setLoginItemSettings({
      openAtLogin: enable,
      args: ['--autostart']
    });
  }
  launchAtStartup = enable;
}

function setLinuxAutoStart(enable) {
  const desktopDir = path.join(os.homedir(), '.config', 'autostart');
  const desktopFile = path.join(desktopDir, 'clipboard-manager.desktop');
  if (!enable) {
    try { fs.unlinkSync(desktopFile); } catch {}
    return;
  }
  const exePath = process.env.APPIMAGE || app.getPath('exe');
  const content = `[Desktop Entry]
Type=Application
Name=Clippy
Exec=${exePath} --autostart
Hidden=false
NoDisplay=false
X-GNOME-Autostart-enabled=true
`;
  fs.mkdirSync(desktopDir, { recursive: true });
  fs.writeFileSync(desktopFile, content, 'utf-8');
}

function syncLaunchAtStartupFromOS() {
  if (process.platform === 'linux') {
    const desktopFile = path.join(os.homedir(), '.config', 'autostart', 'clipboard-manager.desktop');
    const exists = fs.existsSync(desktopFile);
    const config = loadConfig();
    if (config.launchAtStartup !== exists) {
      config.launchAtStartup = exists;
      saveConfig(config);
    }
    return exists;
  }
  return app.getLoginItemSettings().openAtLogin;
}

function loadItems() {
  try {
    const data = fs.readFileSync(getStoragePath(), 'utf-8');
    const parsed = JSON.parse(data);
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

function saveItems(items) {
  const pinned = items.filter(i => i.pinned);
  const unpinned = items.filter(i => !i.pinned);
  const maxUnpinned = Math.max(0, MAX_ITEMS - pinned.length);
  const trimmed = unpinned.slice(0, maxUnpinned);
  const final = [...pinned, ...trimmed];
  fs.writeFileSync(getStoragePath(), JSON.stringify({ items: final }, null, 2));
  return final;
}

function addItem(type, content) {
  let items = loadItems();
  const existing = items.find(i => i.type === type && i.content === content);
  if (existing) {
    existing.lastUsedAt = Date.now();
    existing.useCount = (existing.useCount || 0) + 1;
    items = moveToFront(items, existing.id);
    saveItems(items);
    return null;
  }
  const item = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type,
    content: type === 'image' ? content : content.slice(0, 50000),
    pinned: false,
    addedAt: Date.now(),
    lastUsedAt: Date.now(),
    useCount: 1,
    category: 'all',
    label: ''
  };
  items.unshift(item);
  const saved = saveItems(items);
  return item;
}

function moveToFront(items, id) {
  const idx = items.findIndex(i => i.id === id);
  if (idx <= 0) return items;
  const [item] = items.splice(idx, 1);
  items.unshift(item);
  return items;
}

function deleteItem(id) {
  let items = loadItems();
  items = items.filter(i => i.id !== id);
  saveItems(items);
  return items;
}

function togglePin(id) {
  let items = loadItems();
  const item = items.find(i => i.id === id);
  if (item) {
    item.pinned = !item.pinned;
    saveItems(items);
  }
  return items;
}

function clearAll() {
  const items = loadItems();
  const pinned = items.filter(i => i.pinned);
  const unpinned = items.filter(i => !i.pinned);
  const kept = unpinned.filter(i => i.pinned);
  saveItems(pinned);
  return pinned;
}

function imageToHash(img) {
  if (img.isEmpty()) return '';
  const buf = img.toPNG();
  let hash = 0;
  for (let i = 0; i < Math.min(buf.length, 1024); i++) {
    hash = ((hash << 5) - hash) + buf[i];
    hash |= 0;
  }
  return hash.toString();
}

function checkClipboard() {
  try {
    const text = clipboard.readText();
    if (text && text !== lastClipboardText) {
      lastClipboardText = text;
      lastClipboardImageHash = '';
      const item = addItem('text', text);
      if (item && mainWindow && mainWindow.isVisible()) {
        mainWindow.webContents.send('clipboard-update', item);
      }
      return;
    }
    const img = clipboard.readImage();
    if (!img.isEmpty()) {
      const hash = imageToHash(img);
      if (hash && hash !== lastClipboardImageHash) {
        lastClipboardImageHash = hash;
        lastClipboardText = '';
        const dataURL = img.toDataURL();
        const item = addItem('image', dataURL);
        if (item && mainWindow && mainWindow.isVisible()) {
          mainWindow.webContents.send('clipboard-update', item);
        }
      }
    }
  } catch (e) {
    console.error('Clipboard check error:', e);
  }
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  lastClipboardText = clipboard.readText();
  const img = clipboard.readImage();
  lastClipboardImageHash = imageToHash(img);
  pollTimer = setInterval(checkClipboard, POLL_INTERVAL);
}

function createTrayIcon() {
  const size = 22;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const body = (x >= 3 && x <= 18 && y >= 5 && y <= 20);
      const lid = (x >= 4 && x <= 17 && y >= 2 && y <= 5);
      const handle = (x >= 8 && x <= 13 && y >= 0 && y <= 2);
      const clipInner = (x >= 6 && x <= 15 && y >= 8 && y <= 10);
      if (body || lid || handle) {
        buf[idx] = 255; buf[idx + 1] = 255; buf[idx + 2] = 255; buf[idx + 3] = 255;
      } else if (clipInner) {
        buf[idx] = 255; buf[idx + 1] = 255; buf[idx + 2] = 255; buf[idx + 3] = 200;
      } else {
        buf[idx + 3] = 0;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 620,
    frame: false,
    transparent: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#0a0a0a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile('index.html');

  mainWindow.on('blur', () => {
    if (mainWindow && !mainWindow.webContents.isDevToolsOpened()) {
      mainWindow.hide();
    }
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function showWindow() {
  if (!mainWindow) createWindow();
  mainWindow.webContents.send('refresh-items', loadItems());
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const bounds = mainWindow.getBounds();
  let x = cursor.x;
  let y = cursor.y;
  if (x + bounds.width > display.workArea.x + display.workArea.width) {
    x = display.workArea.x + display.workArea.width - bounds.width - 10;
  }
  if (y + bounds.height > display.workArea.y + display.workArea.height) {
    y = display.workArea.y + display.workArea.height - bounds.height - 10;
  }
  if (x < display.workArea.x) x = display.workArea.x + 10;
  if (y < display.workArea.y) y = display.workArea.y + 10;
  mainWindow.setPosition(Math.round(x), Math.round(y));
  mainWindow.show();
  mainWindow.focus();
}

function toggleWindow() {
  if (mainWindow && mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    showWindow();
  }
}

function rebuildTrayMenu() {
  launchAtStartup = getLaunchAtStartup();
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open Clipboard', click: () => showWindow() },
    { type: 'separator' },
    {
      label: launchAtStartup ? '✓ Launch at startup' : '  Launch at startup',
      click: () => {
        const newVal = !getLaunchAtStartup();
        setLaunchAtStartup(newVal);
        rebuildTrayMenu();
      }
    },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(contextMenu);
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Clippy - Clipboard Manager');
  rebuildTrayMenu();
  tray.on('click', () => showWindow());
}

/*
// ─── AUTO-UPDATE (electron-updater) ───
// To enable auto-updates:
//   1. Uncomment this block and the require at the top
//   2. Publish your builds to a GitHub release, S3, or custom server
//   3. Set the "publish" config in package.json build block
//   4. Build and distribute the signed/notarized installer
//
// const { autoUpdater } = require('electron-updater');
// autoUpdater.logger = require('electron-log');
// autoUpdater.logger.transports.file.level = 'info';
//
// autoUpdater.on('update-available', (info) => {
//   const dialog = require('electron').dialog;
//   dialog.showMessageBox({
//     type: 'info',
//     title: 'Update Available',
//     message: `Version ${info.version} is available. Downloading...`
//   });
// });
//
// autoUpdater.on('update-downloaded', (info) => {
//   const dialog = require('electron').dialog;
//   dialog.showMessageBox({
//     type: 'info',
//     title: 'Update Ready',
//     message: `Version ${info.version} downloaded. Restart to install?`,
//     buttons: ['Restart', 'Later']
//   }).then(({ response }) => {
//     if (response === 0) autoUpdater.quitAndInstall();
//   });
// });
//
// autoUpdater.on('error', (err) => {
//   console.error('Auto-updater error:', err);
// });
//
// Check for updates after app is ready (non-blocking):
//   autoUpdater.checkForUpdates();
*/

app.whenReady().then(() => {
  launchAtStartup = syncLaunchAtStartupFromOS();
  createWindow();
  createTray();
  startPolling();

  const ret = globalShortcut.register('CommandOrControl+Shift+V', () => {
    toggleWindow();
  });

  if (!ret) {
    console.warn('Global shortcut registration failed');
  }

  const openedAtLogin = app.getLoginItemSettings().wasOpenedAtLogin;
  if (isAutoStart || openedAtLogin) {
    mainWindow.hide();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (pollTimer) clearInterval(pollTimer);
});

app.on('window-all-closed', (e) => {
  e.preventDefault();
});

ipcMain.handle('get-items', () => loadItems());

ipcMain.handle('add-item', (e, type, content) => {
  const item = addItem(type, content);
  return loadItems();
});

ipcMain.handle('delete-item', (e, id) => {
  return deleteItem(id);
});

ipcMain.handle('toggle-pin', (e, id) => {
  return togglePin(id);
});

ipcMain.handle('clear-all', () => {
  return clearAll();
});

ipcMain.handle('copy-item', (e, id) => {
  let items = loadItems();
  const item = items.find(i => i.id === id);
  if (!item) return false;
  if (item.type === 'text') {
    clipboard.writeText(item.content);
  } else if (item.type === 'image') {
    const img = nativeImage.createFromDataURL(item.content);
    clipboard.writeImage(img);
  }
  item.lastUsedAt = Date.now();
  item.useCount = (item.useCount || 0) + 1;
  items = moveToFront(items, id);
  saveItems(items);
  if (mainWindow && mainWindow.isVisible()) {
    mainWindow.hide();
  }
  return true;
});

ipcMain.handle('update-label', (e, id, label) => {
  let items = loadItems();
  const item = items.find(i => i.id === id);
  if (item) {
    item.label = label;
    saveItems(items);
  }
  return items;
});

ipcMain.handle('hide-window', () => {
  if (mainWindow) mainWindow.hide();
});

ipcMain.handle('get-launch-at-startup', () => {
  return getLaunchAtStartup();
});

ipcMain.handle('set-launch-at-startup', (e, enable) => {
  setLaunchAtStartup(enable);
  rebuildTrayMenu();
  return enable;
});
