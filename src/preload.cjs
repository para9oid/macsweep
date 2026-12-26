const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("storageCleaner", {
  scan: () => ipcRenderer.invoke("storage:scan"),
  deepScan: () => ipcRenderer.invoke("storage:deep-scan"),
  systemScan: () => ipcRenderer.invoke("storage:system-scan"),
  openFullDiskAccess: () => ipcRenderer.invoke("storage:open-access"),
  moveToTrash: paths => ipcRenderer.invoke("storage:trash", paths),
  mountedVolumes: () => ipcRenderer.invoke("storage:volumes"),
  balanceCandidates: () => ipcRenderer.invoke("storage:balance-candidates"),
  balanceMove: input => ipcRenderer.invoke("storage:balance-move", input),
});
