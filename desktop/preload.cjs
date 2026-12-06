const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('anycordDesktop', {
  getPreferences: () => ipcRenderer.invoke('preferences:get'),
  savePreferences: settings => ipcRenderer.invoke('preferences:save', settings),
  setTheme: theme => ipcRenderer.invoke('window:theme', theme),
});
