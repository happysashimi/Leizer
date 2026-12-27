// For the hidden screen sampler only: asked for a frame, it sends one back.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sampler', {
  onGrab: (fn) => ipcRenderer.on('grab', () => fn()),
  frame: (f) => ipcRenderer.send('sampler-frame', f),
});
