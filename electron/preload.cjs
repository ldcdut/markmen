const { contextBridge, ipcRenderer } = require("electron");

const subscribe = (channel, callback) => {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld("inkfinch", {
  platform: process.platform,
  getBootstrap: () => ipcRenderer.invoke("app:bootstrap"),
  saveSettings: (settings) => ipcRenderer.invoke("settings:save", settings),
  openFileDialog: () => ipcRenderer.invoke("dialog:open-file"),
  openImageDialog: () => ipcRenderer.invoke("dialog:open-image"),
  openFolderDialog: () => ipcRenderer.invoke("dialog:open-folder"),
  readFile: (path) => ipcRenderer.invoke("file:read", path),
  readFolder: (path) => ipcRenderer.invoke("folder:read", path),
  resolveFilePath: (path) => ipcRenderer.invoke("path:resolve-file", path),
  dirname: (path) => ipcRenderer.invoke("path:dirname", path),
  basename: (path) => ipcRenderer.invoke("path:basename", path),
  joinPath: (...segments) => ipcRenderer.invoke("path:join", segments),
  writeFile: (path, content) => ipcRenderer.invoke("file:write", { path, content }),
  createFile: (path, content) => ipcRenderer.invoke("file:create", { path, content }),
  createFolder: (path) => ipcRenderer.invoke("folder:create", path),
  renamePath: (oldPath, newPath) => ipcRenderer.invoke("path:rename", { oldPath, newPath }),
  trashPath: (path) => ipcRenderer.invoke("path:trash", path),
  revealPath: (path) => ipcRenderer.invoke("path:reveal", path),
  showSaveDialog: (options) => ipcRenderer.invoke("dialog:save", options),
  exportDocument: (payload) => ipcRenderer.invoke("document:export", payload),
  savePastedImage: (payload) => ipcRenderer.invoke("image:save", payload),
  readImage: (path) => ipcRenderer.invoke("image:read", path),
  openExternal: (url) => ipcRenderer.invoke("shell:open-external", url),
  openInNewWindow: (filePath) => ipcRenderer.invoke("shell:open-new-window", filePath),
  showContextMenu: (payload) => ipcRenderer.invoke("menu:context", payload),
  showWindowMenu: (payload) => ipcRenderer.invoke("menu:window", payload),
  setWindowTitle: (title) => ipcRenderer.invoke("window:title", title),
  setTitleBarTheme: (payload) => ipcRenderer.invoke("window:titlebar-theme", payload),
  setDocumentEdited: (edited) => ipcRenderer.send("window:edited", edited),
  onMenuAction: (callback) => subscribe("menu:action", callback),
  onOpenPaths: (callback) => subscribe("app:open-paths", callback),
  onBeforeClose: (callback) => subscribe("app:before-close", callback),
  confirmClose: (allow) => ipcRenderer.send("app:close-response", allow)
});
