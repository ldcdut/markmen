const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  net,
  nativeTheme,
  protocol,
  shell
} = require("electron");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { migrateLegacyDirectory } = require("./brand-migration.cjs");

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const isNewWindowInstance = process.env.INKFINCH_NEW_WINDOW === "1";
const supportedExtensions = new Set([
  ".md", ".markdown", ".mmd", ".mdown", ".mkd", ".mdwn", ".mdtxt",
  ".mdtext", ".rmarkdown", ".rmd", ".apib", ".qmd", ".mdx", ".txt", ".text"
]);
const imageExtensions = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".bmp", ".ico"
]);
const pendingOpenPaths = [];
let mainWindow = null;
let allowWindowClose = false;
let quitRequested = false;
let rendererReady = false;

protocol.registerSchemesAsPrivileged([
  {
    scheme: "inkfinch-asset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

app.setName("Inkfinch");
app.setAboutPanelOptions({
  applicationName: "Inkfinch",
  applicationVersion: app.getVersion(),
  version: app.getVersion(),
  copyright: "本地优先的 Markdown 阅读器"
});

const userDataDirectory = app.getPath("userData");
const legacyUserDataDirectory = path.join(
  path.dirname(userDataDirectory),
  "Markmen"
);
const migrationResult = migrateLegacyDirectory(
  userDataDirectory,
  legacyUserDataDirectory
);
if (migrationResult?.status === "failed") {
  console.warn("[Inkfinch] 无法迁移旧版用户数据：", migrationResult.error);
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (process.platform === "darwin") {
    if (!app.dock.isVisible()) void app.dock.show();
    app.focus({ steal: true });
  }
  mainWindow.show();
  mainWindow.moveTop();
  mainWindow.focus();
}

function collectOpenPaths(argv) {
  return argv
    .slice(1)
    .filter((arg) => !arg.startsWith("-") && !arg.endsWith("main.cjs"))
    .filter((arg) => !/^\%[0-9]+\%$/.test(arg) && arg !== "%1")
    .filter((arg) => supportedExtensions.has(path.extname(arg).toLowerCase()));
}

function queueOpenPaths(paths) {
  for (const item of paths) {
    if (!pendingOpenPaths.includes(item)) pendingOpenPaths.push(item);
  }
  if (mainWindow && !mainWindow.isDestroyed() && rendererReady) {
    sendToRenderer("app:open-paths", pendingOpenPaths.splice(0));
    focusMainWindow();
  }
}

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  queueOpenPaths([filePath]);
  focusMainWindow();
});

app.on("open-url", (event, url) => {
  event.preventDefault();
  if (url.startsWith("file://")) {
    queueOpenPaths([decodeURIComponent(url.slice(7))]);
    focusMainWindow();
  }
});

const singleInstance = isNewWindowInstance || app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else if (!isNewWindowInstance) {
  app.on("second-instance", (_event, argv) => {
    const paths = collectOpenPaths(argv);
    if (paths.length) queueOpenPaths(paths);
    focusMainWindow();
  });
}

function openWindowMenu(payload = {}) {
  const selected = payload.selected || {};
  const editorContext = payload.kind === "editor";
  const item = (label, action, options = {}) => ({
    label,
    type: options.type || "normal",
    checked: Boolean(options.checked),
    enabled: options.enabled !== false,
    click: () => sendToRenderer("menu:action", { action, ...options.payload })
  });

  const template = editorContext
    ? [
        { role: "cut", label: "剪切" },
        { role: "copy", label: "拷贝" },
        { role: "paste", label: "粘贴" },
        { type: "separator" },
        item("加粗", "bold", { checked: selected.bold }),
        item("斜体", "italic", { checked: selected.italic }),
        item("下划线", "underline", { checked: selected.underline }),
        item("代码", "code", { checked: selected.code }),
        item("超链接…", "link", { checked: selected.link }),
        { type: "separator" },
        item("段落", "paragraph"),
        item("一级标题", "heading1"),
        item("二级标题", "heading2"),
        item("三级标题", "heading3"),
        { type: "separator" },
        item("引用", "blockquote", { checked: selected.blockquote }),
        item("代码块", "codeBlock", { checked: selected.codeBlock }),
        item("公式块", "mathBlock"),
        item("表格…", "table"),
        item("水平分割线", "horizontalRule"),
        { type: "separator" },
        item("无序列表", "bulletList", { checked: selected.bulletList }),
        item("有序列表", "orderedList", { checked: selected.orderedList }),
        item("任务列表", "taskList", { checked: selected.taskList }),
        { type: "separator" },
        item("插入图片…", "image")
      ]
    : payload.kind === "file"
      ? [
          item("打开", "open", { payload: { path: payload.path } }),
          item("在新窗口中打开", "openNewWindow", { payload: { path: payload.path } }),
          item("在新标签页中打开", "openInTab", { payload: { path: payload.path } }),
          { type: "separator" },
          item("重命名…", "rename", { payload: { path: payload.path } }),
          item("移到废纸篓…", "trash", { payload: { path: payload.path } }),
          { type: "separator" },
          item(
            process.platform === "darwin"
              ? "在 Finder 中显示"
              : process.platform === "win32"
                ? "在资源管理器中显示"
                : "在文件管理器中显示",
            "reveal",
            { payload: { path: payload.path } }
          )
        ]
      : [
          item("展开全部", "expandAll"),
          item("折叠全部", "collapseAll"),
          { type: "separator" },
          item("刷新", "refresh")
        ];

  Menu.buildFromTemplate(template).popup({ window: mainWindow });
}

function createMenu() {
  const action = (label, name, accelerator) => ({
    label,
    accelerator,
    registerAccelerator: false,
    click: () => sendToRenderer("menu:action", { action: name })
  });
  const template = [
    {
      label: "Inkfinch",
      submenu: [
        { role: "about", label: "关于 Inkfinch" },
        action("偏好设置…", "preferences", "CmdOrCtrl+,"),
        { type: "separator" },
        { role: "hide", label: "隐藏 Inkfinch" },
        { role: "hideOthers", label: "隐藏其他" },
        { role: "unhide", label: "全部显示" },
        { type: "separator" },
        { role: "quit", label: "退出 Inkfinch" }
      ]
    },
    {
      label: "文件",
      submenu: [
        action("新建", "new", "CmdOrCtrl+N"),
        action("新建标签页", "newTab", "CmdOrCtrl+T"),
        { type: "separator" },
        action("打开…", "open", "CmdOrCtrl+O"),
        action("打开文件夹…", "openFolder", "CmdOrCtrl+Shift+O"),
        { type: "separator" },
        action("关闭", "closeTab", "CmdOrCtrl+W"),
        action("关闭全部", "closeAll", "CmdOrCtrl+Shift+W"),
        { type: "separator" },
        action("保存", "save", "CmdOrCtrl+S"),
        action("保存为…", "saveAs", "CmdOrCtrl+Shift+S"),
        { type: "separator" },
        action("导入…", "import"),
        action("导出", "export"),
        { type: "separator" },
        { role: "print", label: "打印…" }
      ]
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo", label: "撤消", accelerator: "CmdOrCtrl+Z" },
        { role: "redo", label: "重做", accelerator: "CmdOrCtrl+Shift+Z" },
        { type: "separator" },
        { role: "cut", label: "剪切" },
        { role: "copy", label: "拷贝" },
        { role: "paste", label: "粘贴" },
        { type: "separator" },
        action("查找…", "find", "CmdOrCtrl+F"),
        action("查找和替换…", "replace", "CmdOrCtrl+Alt+F"),
        { type: "separator" },
        { role: "selectAll", label: "全选" }
      ]
    },
    {
      label: "段落",
      submenu: [
        action("一级标题", "heading1", "CmdOrCtrl+1"),
        action("二级标题", "heading2", "CmdOrCtrl+2"),
        action("三级标题", "heading3", "CmdOrCtrl+3"),
        action("四级标题", "heading4", "CmdOrCtrl+4"),
        action("五级标题", "heading5", "CmdOrCtrl+5"),
        action("六级标题", "heading6", "CmdOrCtrl+6"),
        action("段落", "paragraph", "CmdOrCtrl+0"),
        { type: "separator" },
        action("表格", "table"),
        action("公式块", "mathBlock", "CmdOrCtrl+Shift+M"),
        action("代码块", "codeBlock", "CmdOrCtrl+Shift+K"),
        { type: "separator" },
        action("引用", "blockquote", "CmdOrCtrl+Shift+Q"),
        action("有序列表", "orderedList", "CmdOrCtrl+Shift+["),
        action("无序列表", "bulletList", "CmdOrCtrl+Shift+]"),
        action("任务列表", "taskList", "CmdOrCtrl+Shift+X"),
        action("水平分割线", "horizontalRule")
      ]
    },
    {
      label: "格式",
      submenu: [
        action("加粗", "bold", "CmdOrCtrl+B"),
        action("斜体", "italic", "CmdOrCtrl+I"),
        action("下划线", "underline", "CmdOrCtrl+U"),
        action("代码", "code", "CmdOrCtrl+`"),
        action("删除线", "strike", "Alt+Shift+5"),
        { type: "separator" },
        action("超链接…", "link", "CmdOrCtrl+K"),
        action("插入图片…", "image", "CmdOrCtrl+Shift+I"),
        { type: "separator" },
        action("清除样式", "clearFormat", "CmdOrCtrl+\\")
      ]
    },
    {
      label: "显示",
      submenu: [
        action("源代码模式", "sourceMode", "CmdOrCtrl+/"),
        action("只读模式", "readonly"),
        { type: "separator" },
        action("专注模式", "focusMode"),
        action("打字机模式", "typewriterMode"),
        { type: "separator" },
        action("显示／隐藏侧边栏", "toggleSidebar", "CmdOrCtrl+Shift+L"),
        action("大纲", "outline"),
        action("文件树", "fileTree"),
        { type: "separator" },
        { role: "toggleDevTools", label: "检查元素" },
        { role: "togglefullscreen", label: "全屏" }
      ]
    },
    {
      label: "主题",
      submenu: ["Github", "Gothic", "Newsprint", "Night", "Pixyll", "Whitey"].map((theme) => ({
        label: theme,
        click: () => sendToRenderer("menu:action", { action: "theme", theme })
      }))
    },
    {
      label: "窗口",
      submenu: [
        { role: "minimize", label: "最小化" },
        { role: "zoom", label: "缩放" },
        { type: "separator" },
        { role: "front", label: "前置全部窗口" }
      ]
    },
    {
      label: "帮助",
      submenu: [
        action("Markdown 语法参考", "syntax"),
        action("键盘快捷键", "shortcuts"),
        { type: "separator" },
        action("关于 Inkfinch", "about")
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function safeFolderEntries(dirPath) {
  return fs.readdir(dirPath, { withFileTypes: true }).then((entries) =>
    entries
      .filter((entry) => !entry.name.startsWith(".") && entry.name !== "node_modules")
      .sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name, "zh-CN", { numeric: true });
      })
      .map((entry) => ({
        name: entry.name,
        path: path.join(dirPath, entry.name),
        type: entry.isDirectory() ? "folder" : supportedExtensions.has(path.extname(entry.name).toLowerCase()) ? "file" : "other"
      }))
  );
}

async function writeAtomic(filePath, content) {
  const temporaryPath = `${filePath}.inkfinch-${process.pid}-${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, content, "utf8");
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function createFile(filePath, content) {
  await writeAtomic(filePath, content);
}

async function exportPdf(payload) {
  const { filePath, html } = payload;
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "inkfinch-print-"));
  const temporaryHtml = path.join(temporaryDirectory, "document.html");
  let printWindow = null;
  try {
    await fs.writeFile(temporaryHtml, html, "utf8");
    printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        javascript: false
      }
    });
    printWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    printWindow.webContents.on("will-navigate", (event) => {
      event.preventDefault();
    });
    await printWindow.loadURL(pathToFileURL(temporaryHtml).href);
    const pdf = await printWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 }
    });
    await fs.writeFile(filePath, pdf);
    return { ok: true, path: filePath };
  } finally {
    if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
    await fs.rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

function registerLocalAssetProtocol() {
  protocol.handle("inkfinch-asset", async (request) => {
    try {
      const url = new URL(request.url);
      const assetPath = url.searchParams.get("path");
      if (!assetPath || !path.isAbsolute(assetPath)) {
        return new Response("Bad Request", { status: 400 });
      }
      if (!imageExtensions.has(path.extname(assetPath).toLowerCase())) {
        return new Response("Forbidden", { status: 403 });
      }
      try {
        const response = await net.fetch(pathToFileURL(assetPath).toString());
        if (response.ok) return response;
      } catch {}
      const image = await fs.readFile(assetPath);
      return new Response(image, {
        headers: { "content-type": mimeFor(assetPath) }
      });
    } catch {
      return new Response("Not Found", { status: 404 });
    }
  });
}

function registerIpc() {
  ipcMain.handle("app:bootstrap", async () => {
    const recentPath = path.join(app.getPath("userData"), "settings.json");
    let settings = {};
    try {
      settings = JSON.parse(await fs.readFile(recentPath, "utf8"));
    } catch {
      settings = {};
    }
    rendererReady = true;
    const paths = pendingOpenPaths.splice(0);
    return { settings, pendingPaths: paths, platform: process.platform };
  });

  ipcMain.handle("settings:save", async (_event, settings) => {
    const settingsPath = path.join(app.getPath("userData"), "settings.json");
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2), "utf8");
    return { ok: true };
  });

  ipcMain.handle("dialog:open-file", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile"],
      filters: [
        { name: "Markdown", extensions: ["md", "markdown", "mmd", "mdown", "mkd", "mdwn", "mdx", "txt"] },
        { name: "所有文件", extensions: ["*"] }
      ]
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle("dialog:open-image", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile"],
      filters: [
        {
          name: "图片",
          extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"]
        }
      ]
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle("dialog:open-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle("dialog:save", async (_event, options = {}) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: options.defaultPath,
      filters: options.filters,
      title: options.title || "保存文件"
    });
    return result.canceled ? null : result.filePath;
  });

  ipcMain.handle("file:read", async (_event, filePath) => ({
    content: await fs.readFile(filePath, "utf8"),
    path: filePath,
    name: path.basename(filePath)
  }));

  ipcMain.handle("folder:read", async (_event, folderPath) => ({
    path: folderPath,
    name: path.basename(folderPath),
    entries: await safeFolderEntries(folderPath)
  }));

  ipcMain.handle("path:resolve-file", (_event, filePath) => path.resolve(filePath));
  ipcMain.handle("path:dirname", (_event, filePath) => path.dirname(filePath));
  ipcMain.handle("path:basename", (_event, filePath) => path.basename(filePath));
  ipcMain.handle("path:join", (_event, segments) => path.join(...segments));

  ipcMain.handle("file:write", async (_event, { path: filePath, content }) => {
    await writeAtomic(filePath, content);
    return { ok: true, path: filePath };
  });

  ipcMain.handle("file:create", async (_event, { path: filePath, content }) => {
    await createFile(filePath, content);
    return { ok: true, path: filePath };
  });

  ipcMain.handle("folder:create", async (_event, folderPath) => {
    await fs.mkdir(folderPath, { recursive: false });
    return { ok: true, path: folderPath };
  });

  ipcMain.handle("path:rename", async (_event, { oldPath, newPath }) => {
    await fs.rename(oldPath, newPath);
    return { ok: true, path: newPath };
  });

  ipcMain.handle("path:trash", async (_event, filePath) => {
    await shell.trashItem(filePath);
    return { ok: true };
  });

  ipcMain.handle("path:reveal", async (_event, filePath) => {
    shell.showItemInFolder(filePath);
    return { ok: true };
  });

  ipcMain.handle("document:export", async (_event, payload) => {
    if (payload.format === "pdf") return exportPdf(payload);
    await fs.writeFile(payload.filePath, payload.content, "utf8");
    return { ok: true, path: payload.filePath };
  });

  ipcMain.handle("image:save", async (_event, { base64, extension, directory, name }) => {
    const targetDirectory = directory || app.getPath("pictures");
    const assets = path.join(targetDirectory, "assets");
    await fs.mkdir(assets, { recursive: true });
    const safeExtension = String(extension || "png").replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "png";
    const safeName = String(name || "").replace(/[^a-zA-Z0-9._-]/g, "-") || `image-${Date.now()}`;
    if (typeof base64 !== "string" || !base64.trim()) {
      throw new Error("无效的图片数据");
    }
    const encodedBase64 = base64.includes(",") ? base64.slice(base64.indexOf(",") + 1) : base64;
    const imageBuffer = Buffer.from(encodedBase64, "base64");
    if (!imageBuffer.length) throw new Error("无效的图片数据");
    let filePath = path.join(assets, `${safeName}.${safeExtension}`);
    let counter = 2;
    while (true) {
      try {
        await fs.writeFile(filePath, imageBuffer, { flag: "wx" });
        break;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        filePath = path.join(assets, `${safeName}-${counter++}.${safeExtension}`);
      }
    }
    return { path: filePath, relativePath: path.relative(targetDirectory, filePath) };
  });

  ipcMain.handle("image:read", async (_event, filePath) => ({
    dataUrl: `data:${mimeFor(filePath)};base64,${(await fs.readFile(filePath)).toString("base64")}`
  }));

  ipcMain.handle("shell:open-external", async (_event, url) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle("shell:open-new-window", async (_event, filePath) => {
    const { spawn } = require("node:child_process");
    const args = app.isPackaged ? [filePath] : [app.getAppPath(), filePath];
    spawn(process.execPath, args, {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, INKFINCH_NEW_WINDOW: "1" }
    }).unref();
    return { ok: true };
  });

  ipcMain.handle("menu:context", (_event, payload) => openWindowMenu(payload));
  ipcMain.handle("menu:window", (_event, payload) => openWindowMenu(payload));
  ipcMain.handle("window:title", (_event, title) => {
    if (mainWindow) mainWindow.setTitle(title);
    return { ok: true };
  });

  ipcMain.handle("window:titlebar-theme", (_event, payload = {}) => {
    if (mainWindow && process.platform !== "darwin" && typeof mainWindow.setTitleBarOverlay === "function") {
      const dark = Boolean(payload.dark);
      mainWindow.setTitleBarOverlay({
        color: dark ? "#2e3033" : "#f7f7f7",
        symbolColor: dark ? "#d4d7db" : "#555557",
        height: 38
      });
    }
    return { ok: true };
  });

  ipcMain.on("window:edited", (_event, edited) => {
    if (mainWindow && process.platform === "darwin") mainWindow.setDocumentEdited(Boolean(edited));
  });

  ipcMain.on("app:close-response", (_event, allow) => {
    allowWindowClose = Boolean(allow);
    if (!allowWindowClose) {
      quitRequested = false;
      return;
    }
    if (quitRequested) {
      app.quit();
    } else if (mainWindow) {
      mainWindow.close();
    }
  });
}

function mimeFor(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return {
    ".svg": "image/svg+xml",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
    ".ico": "image/x-icon"
  }[extension] || "image/png";
}

async function createWindow() {
  allowWindowClose = false;
  quitRequested = false;
  rendererReady = false;
  const isMac = process.platform === "darwin";
  const panelColor = nativeTheme.shouldUseDarkColors ? "#2e3033" : "#f7f7f7";
  const symbolColor = nativeTheme.shouldUseDarkColors ? "#d4d7db" : "#555557";
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 620,
    minHeight: 440,
    title: "Inkfinch",
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    ...(isMac ? { trafficLightPosition: { x: 12, y: 12 } } : {}),
    ...(isMac ? {} : {
      titleBarOverlay: {
        color: panelColor,
        symbolColor,
        height: 38
      }
    }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#363b40" : "#ffffff",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });

  if (!isMac) {
    mainWindow.setMenuBarVisibility(false);
  }

  mainWindow.webContents.on("did-start-loading", () => {
    rendererReady = false;
  });

  mainWindow.once("ready-to-show", () => {
    focusMainWindow();
    const paths = collectOpenPaths(process.argv);
    if (paths.length) queueOpenPaths(paths);
  });

  mainWindow.on("close", (event) => {
    if (allowWindowClose) return;
    event.preventDefault();
    sendToRenderer("app:before-close", {});
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  if (isDev) {
    await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    await mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

app.whenReady().then(async () => {
  registerLocalAssetProtocol();
  registerIpc();
  createMenu();
  await createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    else focusMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  if (allowWindowClose) return;
  quitRequested = true;
});
