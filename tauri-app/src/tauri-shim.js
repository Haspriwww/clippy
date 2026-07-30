// Bridges the frontend (written for Electron's `electronAPI`) to Tauri v2.
// Exposes the same surface app.js expects, backed by Tauri commands/events.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

window.electronAPI = {
  getItems: () => invoke('get_items'),
  addItem: (type, content) => invoke('add_item', { itemType: type, content }),
  deleteItem: (id) => invoke('delete_item', { id }),
  togglePin: (id) => invoke('toggle_pin', { id }),
  clearAll: () => invoke('clear_all'),
  copyItem: (id) => invoke('copy_item', { id }),
  updateLabel: (id, label) => invoke('update_label', { id, label }),
  hideWindow: () => invoke('hide_window'),
  getLaunchAtStartup: () => invoke('get_launch_at_startup'),
  setLaunchAtStartup: (enable) => invoke('set_launch_at_startup', { enable }),
  onClipboardUpdate: (cb) => listen('clipboard-update', (e) => cb(e.payload)),
  onRefreshItems: (cb) => listen('refresh-items', (e) => cb(e.payload)),
};

// Hide the window on Escape, matching a native picker's feel.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('addModal').classList.contains('open')) {
    window.electronAPI.hideWindow();
  }
});
