const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  on: (channel, fn) => {
    if (['media', 'lyrics', 'sync', 'toast', 'backdrop', 'source', 'colormode', 'settings'].includes(channel)) {
      ipcRenderer.on(channel, (_e, data) => fn(data));
    }
  },
});
