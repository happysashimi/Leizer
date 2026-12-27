const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  on: (channel, fn) => {
    if (['media', 'lyrics', 'sync', 'toast', 'backdrop', 'source', 'colormode', 'zone', 'textscale', 'panel', 'font', 'results', 'style', 'look', 'place'].includes(channel)) {
      ipcRenderer.on(channel, (_e, data) => fn(data));
    }
  },
  act: (name, arg) => ipcRenderer.send('panel', name, arg), // the tray panel's buttons
  lockIn: (rect) => ipcRenderer.send('lockin', rect), // the drawn box, or null = cancelled
});
