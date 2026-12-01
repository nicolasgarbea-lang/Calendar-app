// Exposes a small, safe API to the UI. The page never gets direct Node access.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (callback) => {
  const listener = (_e, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('calendarApi', {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (data) => ipcRenderer.invoke('data:save', data),
  appInfo: () => ipcRenderer.invoke('app:info'),
  importIcs: () => ipcRenderer.invoke('ics:import'),
  exportIcs: (content, defaultName) => ipcRenderer.invoke('ics:export', { content, defaultName }),
  setTheme: (theme) => ipcRenderer.invoke('theme:set', theme),
  chooseBackground: () => ipcRenderer.invoke('background:choose'),
  clearBackground: () => ipcRenderer.invoke('background:clear'),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  notify: (title, body) => ipcRenderer.invoke('notify:show', { title, body }),
  // Events sent from the background process
  onReminder: on('ui:reminder'),
  onOpenOccurrence: on('ui:open-occurrence'),
  onNewEvent: on('ui:new-event'),
});
