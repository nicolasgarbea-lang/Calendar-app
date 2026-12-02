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
  testNotification: (prefs) => ipcRenderer.invoke('notify:test', prefs),
  showAlert: (alert) => ipcRenderer.invoke('alert:show', alert),
  dismissAlert: (id) => ipcRenderer.invoke('alert:dismiss', id),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  // Events sent from the background process
  onUpdate: on('ui:update'),
  onOpenOccurrence: on('ui:open-occurrence'),
  onShowPage: on('ui:show-page'),
  onFocusAction: on('ui:focus-action'),
  onNewEvent: on('ui:new-event'),
});
