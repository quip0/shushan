const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shushan', {
  load: () => ipcRenderer.invoke('load'),
  mark: changes => ipcRenderer.invoke('mark', changes),
  script: script => ipcRenderer.invoke('script', script),
  strokes: ch => ipcRenderer.invoke('strokes', ch),
});
