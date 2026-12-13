const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("suite", { get: () => ipcRenderer.invoke("settings:get"), save: (v) => ipcRenderer.invoke("settings:save", v) });
