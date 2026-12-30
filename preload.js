'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Expose only the three data operations the renderer needs. Do not expose
// ipcRenderer, Node APIs, or a generic channel invocation surface to the page.
contextBridge.exposeInMainWorld('footmot', Object.freeze({
  loadData: () => ipcRenderer.invoke('load-data'),
  saveData: data => ipcRenderer.invoke('save-data', data),
  resetData: data => ipcRenderer.invoke('reset-data', data)
}));
