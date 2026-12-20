const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  on: (channel, fn) => {
    if (['media', 'lyrics', 'sync', 'toast', 'backdrop', 'source', 'colormode', 'zone'].includes(channel)) {
      ipcRenderer.on(channel, (_e, data) => fn(data));
    }
  },
  lockIn: (rect) => ipcRenderer.send('lockin', rect), // the drawn box, or null = cancelled
});
