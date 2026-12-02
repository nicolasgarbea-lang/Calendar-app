// API for the alert pop-up window (src/renderer/alert.html). It can only show
// what the main process sends and report button presses back.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (callback) => {
  const listener = (_e, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('alertApi', {
  ready: () => ipcRenderer.send('alerts:ready'),
  resize: (height) => ipcRenderer.send('alerts:resize', height),
  act: (id, action, arg) => ipcRenderer.send('alerts:action', { id, action, arg }),
  onItems: on('alerts:items'),
  onPlay: on('alerts:play'),
});
