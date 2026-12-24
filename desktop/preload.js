/* CircuitLab — preload bridge.

   Exposes a tiny, fixed API to the page. Nothing from Node leaks into the
   renderer; the web app keeps working unchanged in a browser because it
   checks for window.circuitlabDesktop before using it. */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('circuitlabDesktop', {
  isDesktop: true,
  platform: process.platform,
  version: () => ipcRenderer.invoke('app:version'),
  prompt: (message, defaultValue) =>
    ipcRenderer.invoke('dialog:prompt', {
      message: String(message == null ? '' : message),
      defaultValue: String(defaultValue == null ? '' : defaultValue),
    }),
});
