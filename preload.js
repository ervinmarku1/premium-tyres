/* Ura e vetme mes faqes dhe Electron-it, vetëm për përditësimin. Faqja nuk
   merr asnjë akses tjetër te kompjuteri (contextIsolation + sandbox). */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('autoservisUpdate', {
  status: () => ipcRenderer.invoke('update-status'),
  check: () => ipcRenderer.invoke('update-check'),
  install: () => ipcRenderer.invoke('update-install'),
  onReady: callback => { ipcRenderer.on('update-ready', (_event, info) => callback(info)); },
  onProgress: callback => { ipcRenderer.on('update-progress', (_event, info) => callback(info)); },
  onError: callback => { ipcRenderer.on('update-error', () => callback()); }
});
