const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('focusDesktop', {
  getState: () => ipcRenderer.invoke('timer:get'),
  dispatch: action => ipcRenderer.invoke('timer:dispatch', action),
  onState: callback => subscribe('timer:state', callback),
  onChime: callback => subscribe('timer:chime', callback),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('window:fullscreen'),
  onFullscreen: callback => subscribe('window:fullscreen-changed', callback),
});
