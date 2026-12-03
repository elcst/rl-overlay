const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hist', {
  get: () => ipcRenderer.invoke('get-history'),
  deleteSession: startedAt => ipcRenderer.invoke('delete-session', startedAt),
  exportCsv: csv => ipcRenderer.invoke('export-csv', csv),
  onChange:cb => ipcRenderer.on('history-changed', () => cb()),
});
