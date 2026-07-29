const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getItems: () => ipcRenderer.invoke('get-items'),
  addItem: (type, content) => ipcRenderer.invoke('add-item', type, content),
  deleteItem: (id) => ipcRenderer.invoke('delete-item', id),
  togglePin: (id) => ipcRenderer.invoke('toggle-pin', id),
  clearAll: () => ipcRenderer.invoke('clear-all'),
  copyItem: (id) => ipcRenderer.invoke('copy-item', id),
  updateLabel: (id, label) => ipcRenderer.invoke('update-label', id, label),
  hideWindow: () => ipcRenderer.invoke('hide-window'),
  onClipboardUpdate: (cb) => ipcRenderer.on('clipboard-update', (e, item) => cb(item)),
  onRefreshItems: (cb) => ipcRenderer.on('refresh-items', (e, items) => cb(items))
});
