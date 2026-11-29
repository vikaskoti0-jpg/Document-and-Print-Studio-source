const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("studioDesktop", {
  getPrinters: () => ipcRenderer.invoke("studio:list-printers"),
  getVersion: () => ipcRenderer.invoke("studio:version"),
});
