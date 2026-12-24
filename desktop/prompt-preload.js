/* CircuitLab — preload for the modal prompt window. */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('promptBridge', {
  submit: (value) => ipcRenderer.send('prompt:result', String(value)),
  cancel: () => ipcRenderer.send('prompt:cancel'),
});
