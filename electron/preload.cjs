// expose the desktop commands and game exit event to the interface

const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sidequest', {
  invoke: (method, payload) => ipcRenderer.invoke('sidequest:invoke', method, payload),
  onForeground: (callback) => {
    const listener = (_event, active) => callback(active);
    ipcRenderer.on('sidequest:foreground', listener);
    return () => ipcRenderer.removeListener('sidequest:foreground', listener);
  },
  // return an unsubscribe function so remounting the interface keeps one listener
  onLaunchExit: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('sidequest:launchExit', listener);
    return () => ipcRenderer.removeListener('sidequest:launchExit', listener);
  },
});
