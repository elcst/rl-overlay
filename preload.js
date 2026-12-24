const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rl', {
  onState: cb => ipcRenderer.on('state', (_e, s) => cb(s)),
  onPop: cb => ipcRenderer.on('pop', (_e, p) => cb(p)),
  onIsland: cb => ipcRenderer.on('island', (_e, p) => cb(p)),
  onAsk:cb => ipcRenderer.on('ask', (_e, k, mode) => cb(k, mode)),
  answer: (kind, value) => ipcRenderer.send('answer', kind, value),
  dragStart: () => ipcRenderer.send('drag-start'),
  drag: () => ipcRenderer.send('drag'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  toggleCompact: () => ipcRenderer.send('toggle-compact'),
  menu: () => ipcRenderer.send('menu'),
  opacityStep: d => ipcRenderer.send('opacity-step', d),
  ready: () => ipcRenderer.send('ready'),
  onSide: cb => ipcRenderer.on('side', (_e, s) => cb(s)),
  cardSize: (w, h) => ipcRenderer.send('card-size', w, h),
});
