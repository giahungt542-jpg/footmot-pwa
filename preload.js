'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Expose only the data operations the renderer needs. Do not expose
// ipcRenderer, Node APIs, or a generic channel invocation surface to the page.
contextBridge.exposeInMainWorld('footmot', Object.freeze({
  loadData: () => ipcRenderer.invoke('load-data'),
  saveData: data => ipcRenderer.invoke('save-data', data),
  resetData: data => ipcRenderer.invoke('reset-data', data),
  loadCareerData: () => ipcRenderer.invoke('load-career-data'),
  saveCareerData: data => ipcRenderer.invoke('save-career-data', data),
  deleteCareerData: () => ipcRenderer.invoke('delete-career-data')
}));

// Desktop OAuth uses the main process to open the system browser and receive
// the loopback callback. The main-process handler validates the destination URL.
contextBridge.exposeInMainWorld('footmotAuth', Object.freeze({
  login: url => ipcRenderer.invoke('github-login', url)
}));
