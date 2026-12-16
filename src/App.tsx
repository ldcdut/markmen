import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type { Editor } from "@tiptap/react";
import {
  Bold,
  CheckSquare,
  ChevronDown,
  Code2,
  Heading1,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Underline as UnderlineIcon,
  Undo2
} from "lucide-react";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { PreferencesDialog } from "./components/PreferencesDialog";
import { ExportDialog } from "./components/ExportDialog";
import { FindBar } from "./components/FindBar";
import { Toast } from "./components/Toast";
import { TextPromptDialog } from "./components/TextPromptDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { MarkdownEditor, MarkdownEditorHandle } from "./editor/MarkdownEditor";
import { AppCommand, FormatCommand } from "./commands";
import { commandFromKeyboard } from "./lib/keyboard";
import {
  createId,
  documentHtml,
  renderMarkdownDocument,
  renderMarkdownDocumentAsync
} from "./lib/markdown";
import {
  defaultPreferences,
  normalizeTheme,
  resolveTheme
} from "./lib/theme";
import {
  fileUrlToPath,
  isRemoteOrSpecialUrl,
  normalizeSlashes,
  parentDirectory,
  pathBasename,
  resolveAssetPath
} from "./lib/paths";
import {
  findSourceMatches,
  replaceAllSourceMatches,
  replaceSourceMatch,
  type SourceMatch
} from "./lib/search";
import {
  AppSettings,
  DocumentTab,
  EditorSnapshot,
  ExportFormat,
  FileEntry,
  FolderState,
  MenuAction,
  OutlineItem,
  Preferences,
  SidebarView,
  ThemeName
} from "./types";

const initialSnapshot: EditorSnapshot = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  link: false,
  heading: 0,
  blockquote: false,
  codeBlock: false,
  bulletList: false,
  orderedList: false,
  taskList: false,
  canUndo: false,
  canRedo: false
};

const FORMAT_ACTIONS = new Set<FormatCommand>([
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "link",
  "heading1",
  "heading2",
  "heading3",
  "heading4",
  "heading5",
  "heading6",
  "paragraph",
  "blockquote",
  "codeBlock",
  "bulletList",
  "orderedList",
  "taskList",
  "horizontalRule",
  "clearFormat"
]);

const welcomeMarkdown = `# 欢迎使用 Inkfinch

Inkfinch（墨雀）是一款专注、安静、完全本地的 Markdown 阅读器。

## 开始写作

直接在当前文档中输入内容，Markdown 会在编辑时即时呈现为熟悉的排版。使用 \`⌘ O\` 打开文件，或把 Markdown 文件拖入窗口。

- 所见即所得的编辑体验
- 文件与图片始终留在本机
- 支持表格、任务列表、代码块与数学公式

> 你的文字属于你。Inkfinch 没有账户，没有订阅，也没有云同步依赖。

## 常用语法

输入 **加粗**、*斜体*、~~删除线~~ 或 \`行内代码\`，就可以看到内容自然成形。

\`\`\`javascript
const editor = "local-first";
console.log(editor);
\`\`\`

| 功能 | 快捷键 | 说明 |
| --- | --- | --- |
| 新建 | ⌘ N | 创建新文档 |
| 打开 | ⌘ O | 打开本地文件 |
| 保存 | ⌘ S | 保存到磁盘 |
| 查找 | ⌘ F | 搜索当前文档 |

- [x] 打开 Inkfinch
- [ ] 写下第一段文字
- [ ] 导出为 PDF

---

从左侧大纲快速跳转，或按 \`⇧ ⌘ L\` 收好侧边栏，给自己一块安静的写作空间。
`;

function newTab(): DocumentTab {
  return {
    id: createId(),
    path: null,
    name: "未命名.md",
    content: "",
    savedContent: "",
    cursorOffset: 0,
    scrollTop: 0,
    isNew: true
  };
}

function welcomeTab(): DocumentTab {
  return {
    id: "welcome",
    path: null,
    name: "欢迎使用.md",
    content: welcomeMarkdown,
    savedContent: welcomeMarkdown,
    cursorOffset: 0,
    scrollTop: 0,
    isNew: false
  };
}

type PromptState =
  | { kind: "rename"; path: string; currentName: string }
  | { kind: "newFile"; directory: string }
  | { kind: "newFolder"; directory: string };

type TrashTarget = { path: string; name: string };

export default function App() {
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const tiptapRef = useRef<Editor | null>(null);
  const autoSaveTimers = useRef<Record<string, number>>({});
  const toastTimer = useRef<number | null>(null);
  const [tabs, setTabs] = useState<DocumentTab[]>(() => [welcomeTab()]);
  const tabsRef = useRef<DocumentTab[]>(tabs);
  const [activeId, setActiveId] = useState("welcome");
  const activeIdRef = useRef(activeId);
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const preferencesRef = useRef<Preferences>(preferences);
  const [settings, setSettings] = useState<AppSettings>({});
  const settingsRef = useRef<AppSettings>(settings);
  const [folder, setFolder] = useState<FolderState | null>(null);
  const folderRef = useRef<FolderState | null>(null);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarView, setSidebarView] = useState<SidebarView>("outline");
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [replaceMode, setReplaceMode] = useState(false);
  const [sourceMode, setSourceMode] = useState(false);
  const sourceModeRef = useRef(false);
  const [readOnly, setReadOnly] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [typewriterMode, setTypewriterMode] = useState(false);
  const [showStatusBar, setShowStatusBar] = useState(true);
  const [snapshot, setSnapshot] = useState<EditorSnapshot>(initialSnapshot);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [windowMenuOpen, setWindowMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "info" } | null>(null);
  const [closePrompt, setClosePrompt] = useState(false);
  const [pendingTabClose, setPendingTabClose] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [outlineHeading, setOutlineHeading] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches)
  );
  const [promptState, setPromptState] = useState<PromptState | null>(null);
  const [trashTarget, setTrashTarget] = useState<TrashTarget | null>(null);
  const actionsRef = useRef<{
    handleMenuAction: (payload: MenuAction) => void;
    openPaths: (paths: string[]) => void;
    beforeClose: () => void;
    dropFiles: (files: FileList) => void;
  } | null>(null);
  const executeRef = useRef<(command: AppCommand) => void>(() => undefined);

  const api = window.inkfinch;
  const activeTab = tabs.find((tab) => tab.id === activeId) || tabs[0];
  const effectiveTheme: ThemeName = resolveTheme(preferences.theme, preferences.followSystem, systemDark);
  const dark = effectiveTheme === "Night";
  const outline = useMemo(() => extractOutline(activeTab?.content || ""), [activeTab?.content]);

  useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    sourceModeRef.current = sourceMode;
  }, [sourceMode]);

  useEffect(() => {
    folderRef.current = folder;
  }, [folder]);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!ready || !activeTab?.path || folder?.path === parentDirectory(activeTab.path)) return;
    if (!folder) return;
    void syncFolderToDocument(activeTab.path);
  }, [ready, activeId, activeTab?.path, folder?.path]);

  const showToast = useCallback((message: string, type: "success" | "error" | "info" = "info") => {
    setToast({ message, type });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const commitTabs = useCallback((updater: (current: DocumentTab[]) => DocumentTab[]) => {
    const next = updater(tabsRef.current);
    tabsRef.current = next;
    setTabs(next);
    return next;
  }, []);

  const activateTab = useCallback((id: string) => {
    activeIdRef.current = id;
    setActiveId(id);
  }, []);

  const updateTab = useCallback((id: string, patch: Partial<DocumentTab> | ((tab: DocumentTab) => Partial<DocumentTab>)) => {
    commitTabs((current) =>
      current.map((tab) => (tab.id === id ? { ...tab, ...(typeof patch === "function" ? patch(tab) : patch) } : tab))
    );
  }, [commitTabs]);

  const commitSettings = useCallback((updater: AppSettings | ((current: AppSettings) => AppSettings)) => {
    const next = typeof updater === "function" ? updater(settingsRef.current) : updater;
    settingsRef.current = next;
    setSettings(next);
  }, []);

  const commitPreferences = useCallback((next: Preferences) => {
    preferencesRef.current = next;
    setPreferences(next);
  }, []);

  const patchPreferences = useCallback((next: Preferences) => {
    commitPreferences(next);
    commitSettings((current) => ({ ...current, preferences: next }));
    if (!next.autoSave) {
      for (const timer of Object.values(autoSaveTimers.current)) window.clearTimeout(timer);
      autoSaveTimers.current = {};
    }
  }, [commitPreferences, commitSettings]);

  const commitFolder = useCallback((next: FolderState | null) => {
    folderRef.current = next;
    setFolder(next);
  }, []);

  const applySourceMode = useCallback((value: boolean | ((current: boolean) => boolean)) => {
    const next = typeof value === "function" ? value(sourceModeRef.current) : value;
    sourceModeRef.current = next;
    setSourceMode(next);
  }, []);

  const getActiveTab = useCallback((): DocumentTab | undefined => {
    return tabsRef.current.find((tab) => tab.id === activeIdRef.current) || tabsRef.current[0];
  }, []);

  const dirtyTabs = useCallback((): DocumentTab[] => {
    return tabsRef.current.filter((tab) => tab.content !== tab.savedContent);
  }, []);

  const clearAutoSave = useCallback((tabId: string) => {
    const timer = autoSaveTimers.current[tabId];
    if (timer) {
      window.clearTimeout(timer);
      delete autoSaveTimers.current[tabId];
    }
  }, []);

  const clearAllAutoSave = useCallback(() => {
    for (const timer of Object.values(autoSaveTimers.current)) window.clearTimeout(timer);
    autoSaveTimers.current = {};
  }, []);

  const scheduleAutoSave = useCallback((tabId: string) => {
    clearAutoSave(tabId);
    if (!preferencesRef.current.autoSave || !api) return;
    const timer = window.setTimeout(() => {
      delete autoSaveTimers.current[tabId];
      const tab = tabsRef.current.find((item) => item.id === tabId);
      if (!tab?.path || tab.content === tab.savedContent) return;
      const targetPath = tab.path;
      const content = tab.content;
      void api.writeFile(targetPath, content).then(() => {
        const current = tabsRef.current.find((item) => item.id === tabId);
        if (!current || current.path !== targetPath) return;
        if (current.content === content) updateTab(tabId, { savedContent: content });
      }).catch((error) => {
        showToast(`自动保存失败：${messageFor(error)}`, "error");
      });
    }, 900);
    autoSaveTimers.current[tabId] = timer;
  }, [api, clearAutoSave, showToast, updateTab]);

  useEffect(() => {
    if (!api) {
      setReady(true);
      return;
    }
    void api.getBootstrap()
      .then(async (bootstrap) => {
        const mergedPreferences = {
          ...defaultPreferences,
          ...bootstrap.settings.preferences,
          theme: normalizeTheme(bootstrap.settings.preferences?.theme)
        };
        commitPreferences(mergedPreferences);
        setSidebarView(mergedPreferences.sidebarView);
        setSidebarVisible(mergedPreferences.showSidebar);
        commitSettings(bootstrap.settings);

        if (bootstrap.settings.lastFolder) {
          try {
            await loadDocumentFolder(bootstrap.settings.lastFolder);
          } catch {
            // The folder may have moved since the previous session.
          }
        }
        if (bootstrap.pendingPaths.length) {
          for (const pendingPath of bootstrap.pendingPaths) {
            await openPath(pendingPath);
          }
        } else if (mergedPreferences.restoreSession && bootstrap.settings.lastFile) {
          try {
            await openPath(bootstrap.settings.lastFile, false);
          } catch {
            // Keep the welcome document if the last file is unavailable.
          }
        }
        setReady(true);
      })
      .catch((error) => {
        setBootError(error instanceof Error ? error.message : "应用初始化失败");
        setReady(true);
      });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme.toLowerCase();
    document.documentElement.dataset.dark = dark ? "true" : "false";
    document.documentElement.style.setProperty("--editor-font-size", `${preferences.fontSize}px`);
    document.documentElement.style.setProperty("--content-width", `${preferences.contentWidth}px`);
    if (api?.setTitleBarTheme) void api.setTitleBarTheme({ dark });
  }, [effectiveTheme, preferences.fontSize, preferences.contentWidth, dark]);

  useEffect(() => {
    if (!activeTab) return;
    const dirty = activeTab.content !== activeTab.savedContent;
    api?.setDocumentEdited(dirty);
    void api?.setWindowTitle(`${activeTab.name}${dirty ? " — 已编辑" : ""} · Inkfinch`);
  }, [activeTab?.name, activeTab?.content, activeTab?.savedContent]);

  useEffect(() => {
    if (!api || !ready) return;
    const handle = window.setTimeout(() => {
      if (!folder && !activeTab?.path && !settings.recentFiles?.length) return;
      const data: AppSettings = {
        ...settings,
        preferences,
        lastFolder: folder?.path || settings.lastFolder,
        lastFile: activeTab?.path || settings.lastFile
      };
      void api.saveSettings(data);
    }, 200);
    return () => window.clearTimeout(handle);
  }, [api, ready, preferences, settings, folder, activeTab?.path]);

  useEffect(() => {
    if (!api) return;
    const unsubMenu = api.onMenuAction((payload) => actionsRef.current?.handleMenuAction(payload));
    const unsubOpen = api.onOpenPaths((paths) => actionsRef.current?.openPaths(paths));
    const unsubClose = api.onBeforeClose(() => actionsRef.current?.beforeClose());
    return () => {
      unsubMenu();
      unsubOpen();
      unsubClose();
    };
  }, [api]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const command = commandFromKeyboard(event);
      if (!command) return;
      event.preventDefault();
      executeRef.current(command);
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    };
    const onDrop = (event: DragEvent) => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      actionsRef.current?.dropFiles(event.dataTransfer.files);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  async function openPath(filePath: string, addRecent = true) {
    if (!api) return;
    try {
      const resolvedFile = typeof api.resolveFilePath === "function"
        ? await api.resolveFilePath(filePath)
        : filePath;
      const existing = tabsRef.current.find((tab) => tab.path === resolvedFile);
      if (existing) {
        activateTab(existing.id);
        if (existing.path) void syncFolderToDocument(existing.path);
        return;
      }
      const file = await api.readFile(resolvedFile);
      const content = normalizeLoadedMarkdown(file.content);
      const tab: DocumentTab = {
        id: createId(),
        path: resolvedFile,
        name: file.name,
        content,
        savedContent: content,
        cursorOffset: 0,
        scrollTop: 0,
        isNew: false
      };
      commitTabs((current) => {
        const base = current.length === 1 && current[0].id === "welcome" && !current[0].content ? [] : current;
        return [...base, tab];
      });
      activateTab(tab.id);
      await syncFolderToDocument(resolvedFile);
      if (addRecent) {
        commitSettings((current) => ({
          ...current,
          recentFiles: [resolvedFile, ...(current.recentFiles || []).filter((item) => item !== resolvedFile)].slice(0, 12),
          lastFile: resolvedFile
        }));
      }
    } catch (error) {
      showToast(`无法打开文件：${messageFor(error)}`, "error");
    }
  }

  async function openFolderPath(folderPath: string) {
    if (!api) return;
    try {
      await loadDocumentFolder(folderPath);
      setSidebarView("files");
      setSidebarVisible(true);
      commitSettings((current) => ({
        ...current,
        lastFolder: folderPath,
        recentFolders: [folderPath, ...(current.recentFolders || []).filter((item) => item !== folderPath)].slice(0, 8)
      }));
    } catch (error) {
      showToast(`无法打开文件夹：${messageFor(error)}`, "error");
    }
  }

  async function loadDocumentFolder(folderPath: string) {
    if (!api) return;
    const contents = await api.readFolder(folderPath);
    const root: FolderState = {
      path: folderPath,
      name: contents.name || pathBasename(folderPath),
      entries: [{
        name: contents.name || pathBasename(folderPath),
        path: folderPath,
        type: "folder",
        expanded: true,
        children: contents.entries
      }]
    };
    commitFolder(root);
  }

  async function syncFolderToDocument(filePath: string) {
    if (!api) return;
    const directory = parentDirectory(filePath);
    const currentRoot = folderRef.current?.entries[0];
    if (!currentRoot) {
      await loadDocumentFolder(directory);
      return;
    }
    const rootPath = currentRoot.path;
    if (!isSameOrChildPath(directory, rootPath)) {
      await loadDocumentFolder(directory);
      return;
    }
    try {
      await expandFolderChain(filePath);
    } catch {
      // The current folder may have been moved while the document stays open.
    }
  }

  async function expandToFile(filePath: string) {
    if (!api) return;
    const directory = parentDirectory(filePath);
    const contents = await api.readFolder(directory).catch(() => null);
    if (!contents) return;
    const file = contents.entries.find((entry) => entry.path === filePath);
    if (!file) return;
    const current = folderRef.current;
    if (!current) return;
    commitFolder({
      ...current,
      entries: updateEntry(current.entries, directory, (entry) => ({
        ...entry,
        expanded: true,
        children: contents.entries
      }))
    });
  }

  async function expandFolderChain(filePath: string) {
    if (!api) return;
    const directory = parentDirectory(filePath);
    const root = folderRef.current?.entries[0];
    if (!root || !isSameOrChildPath(directory, root.path)) return;
    const relative = directory.slice(root.path.length).replace(/^[\\/]/, "");
    if (!relative) {
      await expandToFile(filePath);
      return;
    }
    const segments = relative.split(/[\\/]/).filter(Boolean);
    const separator = root.path.includes("\\") ? "\\" : "/";
    let currentPath = root.path;
    let branch: FileEntry = root;
    const updatedRoot: FileEntry = { ...root, expanded: true };
    branch = updatedRoot;
    for (const segment of segments) {
      currentPath = `${currentPath}${currentPath.endsWith(separator) ? "" : separator}${segment}`;
      const contents = await api.readFolder(currentPath).catch(() => null);
      if (!contents) return;
      const folderEntry = branch.children?.find((entry) => entry.path === currentPath);
      if (!folderEntry) return;
      const expandedFolder: FileEntry = {
        ...folderEntry,
        expanded: true,
        children: contents.entries
      };
      branch.children = (branch.children || []).map((entry) =>
        entry.path === currentPath ? expandedFolder : entry
      );
      branch = expandedFolder;
    }
    const finalContents = await api.readFolder(directory).catch(() => null);
    if (finalContents) {
      branch.children = finalContents.entries;
    }
    const current = folderRef.current;
    if (current) commitFolder({ ...current, entries: [updatedRoot] });
  }

  async function refreshFolder() {
    if (!api || !folderRef.current) return;
    try {
      const targetDirectory = folderRef.current.path;
      const contents = await api.readFolder(targetDirectory);
      const previousRoot = folderRef.current?.entries[0];
      const expandedTree = await refreshEntries(contents.entries, previousRoot?.children || []);
      commitFolder({
        path: targetDirectory,
        name: contents.name || pathBasename(targetDirectory),
        entries: [{
          name: contents.name || pathBasename(targetDirectory),
          path: targetDirectory,
          type: "folder",
          expanded: true,
          children: expandedTree
        }]
      });
    } catch (error) {
      showToast(`刷新文件树失败：${messageFor(error)}`, "error");
    }
  }

  async function refreshEntries(entries: FileEntry[], previous: FileEntry[]): Promise<FileEntry[]> {
    if (!api) return entries;
    return Promise.all(entries.map(async (entry) => {
      const old = previous.find((item) => item.path === entry.path);
      if (entry.type !== "folder") {
        return { ...entry, expanded: old?.expanded || false };
      }
      if (!old?.expanded && !old?.children) {
        return { ...entry, expanded: false };
      }
      try {
        const contents = await api.readFolder(entry.path);
        const children = await refreshEntries(contents.entries, old.children || []);
        return { ...entry, expanded: Boolean(old.expanded), children };
      } catch {
        return { ...entry, expanded: Boolean(old.expanded), children: old.children };
      }
    }));
  }

  function getTabSource(tab: DocumentTab): string {
    if (tab.id === activeIdRef.current && !sourceModeRef.current && editorRef.current) {
      return editorRef.current.getSource();
    }
    return tab.content;
  }

  async function saveTab(tab: DocumentTab | undefined = getActiveTab(), forceDialog = false): Promise<boolean> {
    if (!api || !tab) return false;
    const source = getTabSource(tab);
    if (!tab.path && !source.trim()) {
      showToast("空白文档无需保存");
      return false;
    }
    try {
      let target = tab.path;
      if (!target || forceDialog) {
        const currentFolder = folderRef.current;
        const suggestedPath = currentFolder
          ? await api.joinPath(currentFolder.path, suggestedName(tab))
          : suggestedName(tab);
        target = await api.showSaveDialog({
          defaultPath: tab.path || suggestedPath,
          filters: [{ name: "Markdown", extensions: ["md"] }, { name: "所有文件", extensions: ["*"] }],
          title: forceDialog ? "保存为" : "保存 Markdown 文件"
        });
        if (!target) return false;
      }
      if (tab.path) await api.writeFile(target, source);
      else await api.createFile(target, source);
      const name = await api.basename(target) || pathBasename(target) || tab.name;
      clearAutoSave(tab.id);
      updateTab(tab.id, {
        path: target,
        name,
        content: source,
        savedContent: source,
        isNew: false
      });
      commitSettings((current) => ({
        ...current,
        lastFile: target,
        recentFiles: [target, ...(current.recentFiles || []).filter((item) => item !== target)].slice(0, 12)
      }));
      showToast("已保存", "success");
      if (folderRef.current) void refreshFolder();
      return true;
    } catch (error) {
      showToast(`保存失败：${messageFor(error)}`, "error");
      return false;
    }
  }

  async function saveAll(tabsToSave: DocumentTab[] = dirtyTabs()): Promise<boolean> {
    for (const tab of tabsToSave) {
      if (tab.content === tab.savedContent) continue;
      const saved = await saveTab(tab);
      if (!saved) return false;
    }
    return true;
  }

  async function execute(command: AppCommand) {
    switch (command.type) {
      case "new":
      case "newTab": {
        const tab = newTab();
        commitTabs((current) => [...current, tab]);
        activateTab(tab.id);
        break;
      }
      case "open": {
        const filePath = await api?.openFileDialog();
        if (filePath) await openPath(filePath);
        break;
      }
      case "openFolder": {
        const folderPath = await api?.openFolderDialog();
        if (folderPath) await openFolderPath(folderPath);
        break;
      }
      case "save":
        await saveTab();
        break;
      case "saveAs":
        await saveTab(getActiveTab(), true);
        break;
      case "closeTab":
        await closeTab(activeIdRef.current);
        break;
      case "closeWindow":
        requestWindowClose();
        break;
      case "closeAll":
        closeAllTabs();
        break;
      case "find":
        setReplaceMode(false);
        setFindOpen(true);
        break;
      case "replace":
        setReplaceMode(true);
        setFindOpen(true);
        break;
      case "preferences":
        setPreferencesOpen(true);
        break;
      case "mathBlock":
        editorRef.current?.insertMathBlock();
        break;
      case "image":
        await insertImage();
        break;
      case "format":
        editorRef.current?.format(command.command);
        break;
      case "toggleSource":
        applySourceMode((value) => !value);
        break;
      case "toggleSidebar":
        setSidebarVisible((value) => !value);
        break;
    }
  }

  async function closeTab(id: string) {
    const tab = tabsRef.current.find((item) => item.id === id);
    if (!tab || !api) return;
    if (tab.content !== tab.savedContent) {
      setPendingTabClose(id);
      setClosePrompt(true);
      return;
    }
    removeTab(id);
  }

  function removeTab(id: string) {
    clearAutoSave(id);
    const current = tabsRef.current;
    const index = current.findIndex((tab) => tab.id === id);
    const next = current.filter((tab) => tab.id !== id);
    if (!next.length) {
      const fresh = newTab();
      tabsRef.current = [fresh];
      setTabs([fresh]);
      activateTab(fresh.id);
      return;
    }
    tabsRef.current = next;
    setTabs(next);
    if (id === activeIdRef.current) {
      const nextIndex = Math.max(0, index - 1);
      activateTab(next[nextIndex]?.id || next[0].id);
    }
  }

  function resetAllTabs() {
    clearAllAutoSave();
    const fresh = newTab();
    tabsRef.current = [fresh];
    setTabs([fresh]);
    activateTab(fresh.id);
    setFindOpen(false);
  }

  function requestWindowClose() {
    if (!api) return;
    if (!dirtyTabs().length) {
      api.confirmClose(true);
      return;
    }
    setPendingTabClose("__window__");
    setClosePrompt(true);
  }

  async function resolveClose(action: "save" | "discard" | "cancel") {
    const pending = pendingTabClose;
    if (!pending) {
      setClosePrompt(false);
      return;
    }
    if (action === "cancel") {
      setPendingTabClose(null);
      setClosePrompt(false);
      if (pending === "__window__") api?.confirmClose(false);
      return;
    }
    if (action === "save") {
      if (pending === "__window__" || pending === "__all__") {
        const saved = await saveAll(dirtyTabs());
        if (!saved) return;
      } else {
        const tab = tabsRef.current.find((item) => item.id === pending);
        if (tab && tab.content !== tab.savedContent) {
          const saved = await saveTab(tab);
          if (!saved) return;
        }
      }
    }
    if (pending === "__window__") {
      setClosePrompt(false);
      setPendingTabClose(null);
      api?.confirmClose(true);
    } else if (pending === "__all__") {
      setPendingTabClose(null);
      setClosePrompt(false);
      resetAllTabs();
    } else {
      removeTab(pending);
      setPendingTabClose(null);
      setClosePrompt(false);
    }
  }

  async function handleMenuAction(payload: MenuAction) {
    const action = payload.action;
    if (FORMAT_ACTIONS.has(action as FormatCommand)) {
      editorRef.current?.format(action as FormatCommand);
      return;
    }
    switch (action) {
      case "new":
        await execute({ type: "new" });
        break;
      case "newTab":
        await execute({ type: "newTab" });
        break;
      case "open":
        if (payload.path) await openPath(payload.path);
        else await execute({ type: "open" });
        break;
      case "openFolder":
        await execute({ type: "openFolder" });
        break;
      case "save":
        await execute({ type: "save" });
        break;
      case "saveAs":
        await execute({ type: "saveAs" });
        break;
      case "import": {
        const filePath = await api?.openFileDialog();
        if (filePath) await openPath(filePath);
        break;
      }
      case "closeTab":
        await closeTab(activeIdRef.current);
        break;
      case "closeAll":
        closeAllTabs();
        break;
      case "find":
      case "replace":
        await execute({ type: action });
        break;
      case "mathBlock":
        editorRef.current?.insertMathBlock();
        break;
      case "table":
        editorRef.current?.insertTable(3, 3);
        break;
      case "image":
        await insertImage();
        break;
      case "sourceMode":
        applySourceMode((value) => !value);
        break;
      case "readonly":
        setReadOnly((value) => !value);
        break;
      case "focusMode":
        setFocusMode((value) => !value);
        break;
      case "typewriterMode":
        setTypewriterMode((value) => !value);
        break;
      case "toggleSidebar":
        setSidebarVisible((value) => !value);
        break;
      case "outline":
        setSidebarView("outline");
        setSidebarVisible(true);
        break;
      case "fileTree":
        setSidebarView("files");
        setSidebarVisible(true);
        break;
      case "theme":
        if (payload.theme) {
          patchPreferences({ ...preferencesRef.current, theme: normalizeTheme(payload.theme) });
        }
        break;
      case "export":
        setExportOpen(true);
        break;
      case "preferences":
        setPreferencesOpen(true);
        break;
      case "rename":
        if (payload.path) await beginRenameEntry(payload.path);
        break;
      case "trash":
        if (payload.path) await beginTrashEntry(payload.path);
        break;
      case "reveal":
        if (payload.path) await api?.revealPath(payload.path);
        break;
      case "openInTab":
        if (payload.path) await openPath(payload.path);
        break;
      case "openNewWindow":
        if (payload.path) openInNewWindow(payload.path);
        break;
      case "refresh":
        await refreshFolder();
        break;
      case "expandAll":
        if (folderRef.current) {
          commitFolder({
            ...folderRef.current,
            entries: setAllExpanded(folderRef.current.entries, true)
          });
        }
        break;
      case "collapseAll":
        if (folderRef.current) {
          commitFolder({
            ...folderRef.current,
            entries: setAllExpanded(folderRef.current.entries, false)
          });
        }
        break;
      case "syntax":
        showToast("Markdown 语法参考已包含在欢迎文档中");
        break;
      case "shortcuts":
        setPreferencesOpen(true);
        break;
      case "about":
        showToast("Inkfinch 1.1 · 本地优先的 Markdown 阅读器", "info");
        break;
    }
  }

  function closeAllTabs() {
    if (dirtyTabs().length) {
      setPendingTabClose("__all__");
      setClosePrompt(true);
      return;
    }
    resetAllTabs();
  }

  function imageExtension(file: File, name: string): string {
    const fromMime = file.type.split("/")[1]?.toLowerCase().replace("jpeg", "jpg");
    if (fromMime && /^[a-z0-9]+$/.test(fromMime)) return fromMime;
    const dot = name.lastIndexOf(".");
    const fromName = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "png";
    return /^[a-z0-9]+$/.test(fromName) ? fromName : "png";
  }

  async function insertImage() {
    if (!api) return;
    try {
      const imagePath = typeof api.openImageDialog === "function"
        ? await api.openImageDialog()
        : await api.openFileDialog();
      if (!imagePath) return;
      const image = await api.readImage(imagePath);
      const fileName = (await api.basename(imagePath)) || pathBasename(imagePath);
      if (typeof api.savePastedImage !== "function") {
        editorRef.current?.insertImage(image.dataUrl, fileName);
        return;
      }
      const dot = fileName.lastIndexOf(".");
      const rawBaseName = dot > 0 ? fileName.slice(0, dot) : fileName;
      const baseName = rawBaseName.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "")
        || `image-${Date.now()}`;
      const rawExtension = dot > 0 ? fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "png";
      const extension = rawExtension || "png";
      const base64 = image.dataUrl.includes(",")
        ? image.dataUrl.slice(image.dataUrl.indexOf(",") + 1)
        : image.dataUrl;
      const active = getActiveTab();
      const targetDirectory = active?.path ? parentDirectory(active.path) : folderRef.current?.path;
      const result = await api.savePastedImage({
        base64,
        extension,
        directory: targetDirectory,
        name: baseName
      });
      const src = active?.path ? normalizeSlashes(result.relativePath) : result.path;
      editorRef.current?.insertImage(src, fileName);
    } catch (error) {
      showToast(`无法插入图片：${messageFor(error)}`, "error");
    }
  }

  function openInNewWindow(filePath: string) {
    if (!api) return;
    void api.openInNewWindow(filePath);
  }

  async function handlePasteImage(file: File): Promise<string | null> {
    if (!api || typeof api.savePastedImage !== "function") return null;
    const extension = imageExtension(file, file.name);
    const base64 = await fileToBase64(file);
    const active = getActiveTab();
    const directory = active?.path ? parentDirectory(active.path) : folderRef.current?.path;
    try {
      const result = await api.savePastedImage({
        base64,
        extension,
        directory,
        name: `image-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`
      });
      return active?.path ? normalizeSlashes(result.relativePath) : result.path;
    } catch (error) {
      showToast(`保存图片失败：${messageFor(error)}`, "error");
      return null;
    }
  }

  function resolveLocalImagePath(src: string, documentPath: string | null): string | null {
    if (/^inkfinch-asset:/i.test(src)) {
      try {
        return new URL(src).searchParams.get("path");
      } catch {
        return null;
      }
    }
    if (/^file:/i.test(src)) return fileUrlToPath(src);
    if (src.startsWith("/") || /^[A-Za-z]:[\\/]/.test(src) || src.startsWith("\\\\")) return src;
    if (isRemoteOrSpecialUrl(src)) return null;
    return resolveAssetPath(documentPath, src);
  }

  async function inlineLocalImages(html: string, documentPath: string | null): Promise<string> {
    if (!api?.readImage) return html;
    const tags = Array.from(html.matchAll(/<img\b[^>]*>/gi));
    if (!tags.length) return html;
    const replacements = await Promise.all(tags.map(async (match) => {
      const tag = match[0];
      const srcMatch = tag.match(/(?<![-\w])src\s*=\s*(["'])(.*?)\1/i);
      if (!srcMatch) return tag;
      const absolutePath = resolveLocalImagePath(decodeHtmlAttribute(srcMatch[2]), documentPath);
      if (!absolutePath) return tag;
      try {
        const image = await api.readImage(absolutePath);
        const quote = srcMatch[1];
        return tag.replace(/(?<![-\w])src\s*=\s*(["']).*?\1/i, `src=${quote}${image.dataUrl}${quote}`);
      } catch {
        return tag;
      }
    }));
    let index = 0;
    return html.replace(/<img\b[^>]*>/gi, () => replacements[index++] ?? "");
  }

  async function handleExport(format: ExportFormat): Promise<boolean> {
    if (!api) return false;
    const active = getActiveTab();
    if (!active) return false;
    try {
      const name = active.name.replace(/\.(md|markdown|txt)$/i, "");
      const extension = format === "markdown" ? "md" : format;
      const currentFolder = folderRef.current;
      const suggestedPath = currentFolder
        ? await api.joinPath(currentFolder.path, `${name}.${extension}`)
        : `${name}.${extension}`;
      const target = await api.showSaveDialog({
        defaultPath: suggestedPath,
        filters: format === "pdf"
          ? [{ name: "PDF", extensions: ["pdf"] }]
          : format === "html"
            ? [{ name: "HTML", extensions: ["html"] }]
            : [{ name: "Markdown", extensions: ["md"] }],
        title: "导出"
      });
      if (!target) return false;
      const source = active.id === activeIdRef.current && !sourceModeRef.current
        ? editorRef.current?.getSource() || active.content
        : active.content;
      let document = "";
      if (format !== "markdown") {
        const htmlBody = typeof renderMarkdownDocumentAsync === "function"
          ? await renderMarkdownDocumentAsync(source, dark)
          : renderMarkdownDocument(source);
        const inlinedBody = await inlineLocalImages(htmlBody, active.path);
        document = documentHtml(
          name,
          inlinedBody,
          effectiveTheme,
          preferencesRef.current.contentWidth,
          preferencesRef.current.fontSize
        );
      }
      await api.exportDocument({
        filePath: target,
        format,
        content: format === "html" ? document : source,
        html: format === "pdf" ? document : undefined
      });
      showToast(`已导出 ${(await api.basename(target)) || pathBasename(target)}`, "success");
      return true;
    } catch (error) {
      showToast(`导出失败：${messageFor(error)}`, "error");
      return false;
    }
  }

  async function toggleFolder(entry: FileEntry) {
    if (!api) return;
    const current = folderRef.current;
    if (!current) return;
    if (entry.expanded) {
      commitFolder({
        ...current,
        entries: updateEntry(current.entries, entry.path, (item) => ({ ...item, expanded: false }))
      });
      return;
    }
    try {
      const contents = await api.readFolder(entry.path);
      const latest = folderRef.current;
      if (!latest) return;
      commitFolder({
        ...latest,
        entries: updateEntry(latest.entries, entry.path, (item) => ({
          ...item,
          expanded: true,
          children: contents.entries
        }))
      });
    } catch (error) {
      showToast(`无法展开文件夹：${messageFor(error)}`, "error");
    }
  }

  async function joinPath(parent: string, name: string): Promise<string> {
    if (api) {
      try {
        return await api.joinPath(parent, name);
      } catch {
        // Fall back to portable joining below.
      }
    }
    const separator = parent.includes("\\") ? "\\" : "/";
    return `${parent.replace(/[\\/]+$/, "")}${separator}${name}`;
  }

  async function beginRenameEntry(filePath: string) {
    let currentName = pathBasename(filePath);
    if (api) {
      try {
        currentName = (await api.basename(filePath)) || currentName;
      } catch {
        // Keep the derived basename.
      }
    }
    setPromptState({ kind: "rename", path: filePath, currentName });
  }

  function beginCreateEntry(kind: "newFile" | "newFolder") {
    const directory = folderRef.current?.path;
    if (!directory) {
      showToast("请先打开文件夹", "error");
      return;
    }
    setPromptState({ kind, directory });
  }

  async function handlePromptConfirm(rawValue: string) {
    const prompt = promptState;
    if (!prompt || !api) return;
    const nextName = rawValue.trim();
    if (!nextName || nextName === "." || nextName === ".." || /[\\/]/.test(nextName)) {
      showToast("名称不能为空，且不能包含路径分隔符", "error");
      return;
    }
    if (prompt.kind === "rename") {
      if (nextName === prompt.currentName) {
        setPromptState(null);
        return;
      }
      try {
        const nextPath = await joinPath(parentDirectory(prompt.path), nextName);
        await api.renamePath(prompt.path, nextPath);
        const renamedIds: string[] = [];
        commitTabs((current) => current.map((tab) => {
          if (tab.path !== prompt.path) return tab;
          renamedIds.push(tab.id);
          return { ...tab, path: nextPath, name: nextName };
        }));
        for (const id of renamedIds) {
          clearAutoSave(id);
          const tab = tabsRef.current.find((item) => item.id === id);
          if (tab && tab.content !== tab.savedContent && preferencesRef.current.autoSave) {
            scheduleAutoSave(id);
          }
        }
        commitSettings((current) => ({
          ...current,
          lastFile: current.lastFile === prompt.path ? nextPath : current.lastFile,
          recentFiles: (current.recentFiles || []).map((item) => item === prompt.path ? nextPath : item)
        }));
        setPromptState(null);
        await refreshFolder();
      } catch (error) {
        showToast(`重命名失败：${messageFor(error)}`, "error");
      }
      return;
    }
    const finalName = prompt.kind === "newFile" && !/\.[^./\\]+$/.test(nextName)
      ? `${nextName}.md`
      : nextName;
    try {
      const contents = await api.readFolder(prompt.directory);
      const caseInsensitive = api.platform === "win32";
      if (contents.entries.some((entry) =>
        entry.name === finalName
        || (caseInsensitive && entry.name.toLowerCase() === finalName.toLowerCase())
      )) {
        showToast(`“${finalName}”已存在`, "error");
        return;
      }
      const targetPath = await joinPath(prompt.directory, finalName);
      if (prompt.kind === "newFile") await api.createFile(targetPath, "");
      else await api.createFolder(targetPath);
      setPromptState(null);
      await refreshFolder();
      if (prompt.kind === "newFile") await openPath(targetPath);
    } catch (error) {
      showToast(prompt.kind === "newFile" ? `新建文件失败：${messageFor(error)}` : `新建文件夹失败：${messageFor(error)}`, "error");
    }
  }

  async function beginTrashEntry(filePath: string) {
    let name = pathBasename(filePath);
    if (api) {
      try {
        name = (await api.basename(filePath)) || name;
      } catch {
        // Keep the derived basename.
      }
    }
    setTrashTarget({ path: filePath, name });
  }

  async function confirmTrashEntry() {
    const target = trashTarget;
    if (!target || !api) return;
    try {
      await api.trashPath(target.path);
      const openTabs = tabsRef.current.filter((tab) => tab.path === target.path);
      for (const tab of openTabs) removeTab(tab.id);
      commitSettings((current) => ({
        ...current,
        lastFile: current.lastFile === target.path ? null : current.lastFile,
        recentFiles: (current.recentFiles || []).filter((item) => item !== target.path)
      }));
      setTrashTarget(null);
      await refreshFolder();
    } catch (error) {
      showToast(`无法移到废纸篓：${messageFor(error)}`, "error");
    }
  }

  function handleMarkdownChange(markdown: string) {
    const tabId = activeIdRef.current;
    const tab = tabsRef.current.find((item) => item.id === tabId);
    if (!tab) return;
    updateTab(tabId, { content: markdown });
    const updated = tabsRef.current.find((item) => item.id === tabId);
    if (updated?.path && preferencesRef.current.autoSave) scheduleAutoSave(tabId);
  }

  function revealSearch(match: SourceMatch, query: string, matchIndex: number) {
    const active = document.activeElement;
    const findInput = active instanceof HTMLElement && active.closest(".find-bar")
      ? active
      : null;
    const selectionStart = findInput instanceof HTMLInputElement ? findInput.selectionStart : null;
    const selectionEnd = findInput instanceof HTMLInputElement ? findInput.selectionEnd : null;
    const restoreFindFocus = () => {
      if (!findInput?.isConnected) return;
      findInput.focus({ preventScroll: true });
      if (findInput instanceof HTMLInputElement && selectionStart !== null && selectionEnd !== null) {
        findInput.setSelectionRange(selectionStart, selectionEnd);
      }
    };
    editorRef.current?.scrollToLine(match.line, true, query, matchIndex);
    if (findInput) {
      restoreFindFocus();
      requestAnimationFrame(restoreFindFocus);
    }
    if (sourceModeRef.current) showToast(`第 ${match.line} 行：${query}`, "info");
  }

  function replaceInSource(query: string, replacement: string, all: boolean, matchIndex: number) {
    const tab = getActiveTab();
    if (!tab || !query) return;
    let next: string;
    if (all) {
      const result = replaceAllSourceMatches(tab.content, query, replacement);
      if (!result.count) return;
      next = result.next;
    } else {
      const result = replaceSourceMatch(tab.content, query, replacement, matchIndex);
      if (!result.replaced) return;
      next = result.next;
    }
    if (next === tab.content) return;
    handleMarkdownChange(next);
    if (tab.id === activeIdRef.current && !sourceModeRef.current) {
      editorRef.current?.setContentFromMarkdown(next);
    }
  }

  function handleDroppedFiles(files: FileList) {
    const list = Array.from(files);
    const markdown = list.find((item) =>
      /\.(md|markdown|mmd|mdown|mkd|mdwn|mdx|txt)$/i.test(item.name)
    );
    if (markdown) {
      const path = (markdown as File & { path?: string }).path;
      if (path) void openPath(path);
      return;
    }
    const image = list.find((item) =>
      item.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(item.name)
    );
    if (image) {
      void handlePasteImage(image).then((src) => {
        if (src) editorRef.current?.insertImage(src, image.name);
      });
    }
  }

  actionsRef.current = {
    handleMenuAction: (payload) => {
      void handleMenuAction(payload);
    },
    openPaths: (paths) => {
      if (!paths.length) return;
      void (async () => {
        window.focus();
        for (const path of paths) {
          await openPath(path);
        }
      })();
    },
    beforeClose: () => {
      if (!dirtyTabs().length) {
        api?.confirmClose(true);
        return;
      }
      setPendingTabClose("__window__");
      setClosePrompt(true);
    },
    dropFiles: handleDroppedFiles
  };
  executeRef.current = (command) => {
    void execute(command);
  };

  const blocked = ready && bootError;
  const closeDirtyCount = tabs.filter((tab) => tab.content !== tab.savedContent).length;
  const closeScope = pendingTabClose === "__window__" ? "window" : pendingTabClose === "__all__" ? "all" : "tab";
  const closeTargetTab = pendingTabClose && !pendingTabClose.startsWith("__")
    ? tabs.find((tab) => tab.id === pendingTabClose)
    : undefined;
  const closeName = closeScope === "window"
    ? "当前窗口"
    : closeScope === "all"
      ? "全部文档"
      : closeTargetTab?.name || activeTab?.name || "";

  return (
    <div
      className={`app ${sidebarVisible ? "sidebar-open" : "sidebar-closed"} ${sourceMode ? "source-mode" : ""}`}
      onMouseDown={(event) => {
        if (windowMenuOpen && !(event.target as HTMLElement).closest(".title-left")) setWindowMenuOpen(false);
      }}
    >
      <TitleBar
        tabs={tabs}
        activeId={activeId}
        platform={api?.platform || "darwin"}
        sidebarVisible={sidebarVisible}
        menuOpen={windowMenuOpen}
        onMenuToggle={() => setWindowMenuOpen((value) => !value)}
        onNew={() => void execute({ type: "new" })}
        onOpen={() => void execute({ type: "open" })}
        onSearch={() => void execute({ type: "find" })}
        onToggleSidebar={() => setSidebarVisible((value) => !value)}
        onSelectTab={(id) => {
          activateTab(id);
          const tab = tabsRef.current.find((item) => item.id === id);
          if (tab?.path) void syncFolderToDocument(tab.path);
        }}
        onCloseTab={(id) => void closeTab(id)}
        onPreferences={() => setPreferencesOpen(true)}
      />

      <div className="workspace">
        <Sidebar
          visible={sidebarVisible}
          view={sidebarView}
          folder={folder}
          outline={outline}
          source={activeTab?.content || ""}
          currentPath={activeTab?.path}
          activeHeadingId={outlineHeading}
          onView={(view) => {
            setSidebarView(view);
            setSidebarVisible(true);
          }}
          onOpenFolder={() => void execute({ type: "openFolder" })}
          onCreateFile={() => beginCreateEntry("newFile")}
          onCreateFolder={() => beginCreateEntry("newFolder")}
          onToggleFolder={toggleFolder}
          onOpenFile={(path) => void openPath(path)}
          onFileMenu={(entry, event) => {
            event.preventDefault();
            void api?.showWindowMenu({ kind: "file", path: entry.path });
          }}
          onSelectLocation={(kind, value, query, matchIndex) => {
            if (kind !== "line") return;
            const text = activeTab?.content || "";
            const matches = query ? findSourceMatches(text, query) : [];
            const match = query && matchIndex !== undefined
              ? matches[matchIndex]
              : undefined;
            revealSearch(
              match || { line: value, column: 1, index: 0, length: query?.length || 0, offset: 0 },
              query || "",
              matchIndex ?? 0
            );
          }}
          onSelectHeading={(item) => {
            setOutlineHeading(item.id);
            if (sourceModeRef.current) editorRef.current?.scrollToLine(item.line, true);
            else editorRef.current?.scrollToHeading(item.headingIndex);
          }}
        />

        <main className="document-stage">
          {activeTab && ready ? (
            <>
              {!sourceMode && !readOnly && <div className="format-toolbar" aria-label="格式工具栏">
                <select
                  className="block-select"
                  value={snapshot.heading ? `heading${snapshot.heading}` : snapshot.blockquote ? "blockquote" : "paragraph"}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "paragraph") editorRef.current?.format("paragraph");
                    else if (value === "blockquote") editorRef.current?.format("blockquote");
                    else editorRef.current?.format(value as "heading1");
                  }}
                  title="段落样式"
                >
                  <option value="paragraph">正文</option>
                  <option value="heading1">标题 1</option>
                  <option value="heading2">标题 2</option>
                  <option value="heading3">标题 3</option>
                  <option value="heading4">标题 4</option>
                  <option value="heading5">标题 5</option>
                  <option value="heading6">标题 6</option>
                  <option value="blockquote">引用</option>
                </select>
                <ToolbarButton active={snapshot.bold} onClick={() => format("bold")} title="加粗"><Bold size={15} /></ToolbarButton>
                <ToolbarButton active={snapshot.italic} onClick={() => format("italic")} title="斜体"><Italic size={15} /></ToolbarButton>
                <ToolbarButton active={snapshot.underline} onClick={() => format("underline")} title="下划线"><UnderlineIcon size={15} /></ToolbarButton>
                <ToolbarButton active={snapshot.strike} onClick={() => format("strike")} title="删除线"><Strikethrough size={15} /></ToolbarButton>
                <ToolbarButton active={snapshot.code} onClick={() => format("code")} title="行内代码"><Code2 size={15} /></ToolbarButton>
                <span className="toolbar-divider" />
                <ToolbarButton active={snapshot.link} onClick={() => format("link")} title="超链接"><Link2 size={15} /></ToolbarButton>
                <ToolbarButton active={snapshot.bulletList} onClick={() => format("bulletList")} title="无序列表"><List size={16} /></ToolbarButton>
                <ToolbarButton active={snapshot.orderedList} onClick={() => format("orderedList")} title="有序列表"><ListOrdered size={16} /></ToolbarButton>
                <ToolbarButton active={snapshot.taskList} onClick={() => format("taskList")} title="任务列表"><CheckSquare size={15} /></ToolbarButton>
                <ToolbarButton active={snapshot.blockquote} onClick={() => format("blockquote")} title="引用"><Quote size={15} /></ToolbarButton>
                <ToolbarButton onClick={() => format("codeBlock")} title="代码块"><Code2 size={16} /></ToolbarButton>
                <ToolbarButton onClick={() => editorRef.current?.insertTable()} title="插入表格"><Table2 size={15} /></ToolbarButton>
                <ToolbarButton onClick={() => void insertImage()} title="插入图片"><ImagePlus size={15} /></ToolbarButton>
                <ToolbarButton onClick={() => format("horizontalRule")} title="水平分割线"><Minus size={15} /></ToolbarButton>
                <span className="toolbar-flex" />
                <ToolbarButton disabled={!snapshot.canUndo} onClick={() => tiptapRef.current?.chain().focus().undo().run()} title="撤销"><Undo2 size={15} /></ToolbarButton>
                <ToolbarButton disabled={!snapshot.canRedo} onClick={() => tiptapRef.current?.chain().focus().redo().run()} title="重做"><Redo2 size={15} /></ToolbarButton>
              </div>}
              <MarkdownEditor
                key={`${activeTab.id}-${preferences.smartQuotes ? "smart" : "plain"}`}
                ref={editorRef}
                tab={activeTab}
                preferences={preferences}
                readOnly={readOnly}
                sourceMode={sourceMode}
                focusMode={focusMode}
                typewriterMode={typewriterMode}
                dark={dark}
                onMarkdownChange={handleMarkdownChange}
                onSnapshot={setSnapshot}
                onCursor={(line, column) => setCursor({ line, column })}
                onEditorReady={(editor) => {
                  tiptapRef.current = editor;
                  setSnapshot(editorSnapshot(editor));
                }}
                onContextMenu={() => {
                  void api?.showWindowMenu({ kind: "editor", selected: snapshot });
                }}
                onOpenLink={(url) => {
                  if (/^https?:\/\//i.test(url)) void api?.openExternal(url);
                  else if (url.startsWith("#")) {
                    document.getElementById(url.slice(1))?.scrollIntoView({ behavior: "smooth" });
                  } else {
                    const localPath = resolveLocalImagePath(url.split("#")[0], activeTab.path);
                    if (localPath && /\.(?:md|markdown|mmd|mdown|mkd|mdwn|mdtxt|mdtext|rmarkdown|rmd|qmd|mdx|txt|text)$/i.test(localPath)) {
                      void openPath(localPath);
                    }
                  }
                }}
                onPasteImage={handlePasteImage}
              />
              {findOpen && (
                <FindBar
                  source={activeTab.content}
                  replaceMode={replaceMode}
                  onClose={() => setFindOpen(false)}
                  onReveal={revealSearch}
                  onReplace={replaceInSource}
                />
              )}
            </>
          ) : blocked ? (
            <div className="boot-error">
              <div className="brand-mark large">L</div>
              <h1>无法启动 Inkfinch</h1>
              <p>{bootError}</p>
              <button type="button" className="primary-button" onClick={() => window.location.reload()}>重新尝试</button>
            </div>
          ) : (
            <LaunchScreen />
          )}
        </main>
      </div>

      <StatusBar
        source={activeTab?.content || ""}
        sourceMode={sourceMode}
        readOnly={readOnly}
        line={cursor.line}
        column={cursor.column}
        showStatusBar={showStatusBar}
        onToggleSource={() => applySourceMode((value) => !value)}
      />

      {preferencesOpen && (
        <PreferencesDialog
          preferences={preferences}
          onChange={patchPreferences}
          onClose={() => setPreferencesOpen(false)}
        />
      )}
      {exportOpen && activeTab && (
        <ExportDialog
          title={activeTab.name}
          source={activeTab.content}
          onClose={() => setExportOpen(false)}
          onExport={handleExport}
        />
      )}
      {closePrompt && (
        <CloseDialog
          name={closeName}
          dirtyCount={closeScope === "tab" ? 1 : Math.max(1, closeDirtyCount)}
          scope={closeScope}
          onChoose={(action) => void resolveClose(action)}
        />
      )}
      {promptState && (
        <TextPromptDialog
          title={promptState.kind === "rename" ? "重命名" : promptState.kind === "newFile" ? "新建文件" : "新建文件夹"}
          label={promptState.kind === "rename" ? "新名称" : promptState.kind === "newFile" ? "文件名" : "文件夹名称"}
          initialValue={promptState.kind === "rename" ? promptState.currentName : ""}
          placeholder={promptState.kind === "newFile" ? "例如：笔记.md" : undefined}
          confirmLabel={promptState.kind === "rename" ? "重命名" : "创建"}
          onCancel={() => setPromptState(null)}
          onConfirm={(value) => void handlePromptConfirm(value)}
        />
      )}
      {trashTarget && (
        <ConfirmDialog
          title="移到废纸篓"
          message={`要将“${trashTarget.name}”移到废纸篓吗？`}
          confirmLabel="移到废纸篓"
          danger
          onCancel={() => setTrashTarget(null)}
          onConfirm={() => void confirmTrashEntry()}
        />
      )}
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );

  function format(command: FormatCommand) {
    editorRef.current?.format(command);
  }
}

function ToolbarButton({
  children,
  onClick,
  active = false,
  disabled = false,
  title
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title: string;
}) {
  return (
    <button
      type="button"
      className={`toolbar-button ${active ? "active" : ""}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
    >
      {children}
    </button>
  );
}

function CloseDialog({
  name,
  dirtyCount,
  scope = "tab",
  onChoose
}: {
  name: string;
  dirtyCount: number;
  scope?: "tab" | "window" | "all";
  onChoose: (action: "save" | "discard" | "cancel") => void;
}) {
  return (
    <div className="modal-backdrop close-backdrop">
      <div className="close-dialog" role="dialog" aria-label="保存更改">
        <div className="close-dialog-icon">!</div>
        <h2>
          {scope === "all"
            ? "要保存全部文档的更改吗？"
            : `要保存对“${name}”的更改吗？`}
        </h2>
        <p>{dirtyCount > 1 ? `有 ${dirtyCount} 个文档尚未保存。` : "如果不保存，你的更改将会丢失。"}</p>
        <div className="close-dialog-actions">
          <button type="button" className="secondary-button" onClick={() => onChoose("cancel")}>取消</button>
          <button type="button" className="danger-text-button" onClick={() => onChoose("discard")}>不保存</button>
          <button type="button" className="primary-button" onClick={() => onChoose("save")}>保存</button>
        </div>
      </div>
    </div>
  );
}

function LaunchScreen() {
  return (
    <div className="launch-screen">
      <div className="brand-mark large">I</div>
      <div className="launch-wordmark">Inkfinch</div>
      <div className="launch-pulse" />
    </div>
  );
}

function extractOutline(source: string) {
  const items: OutlineItem[] = [];
  let headingIndex = 0;
  let fence: { char: string; length: number } | null = null;
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (fence) {
      const closing = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    const opening = line.match(/^\s*(`{3,}|~{3,})/);
    if (opening) {
      fence = { char: opening[1][0], length: opening[1].length };
      continue;
    }
    const match = line.match(/^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
    if (!match) continue;
    const text = match[2].trim();
    if (!text) continue;
    const currentIndex = headingIndex;
    headingIndex += 1;
    items.push({
      id: `heading-${index}-${slug(text)}`,
      line: index + 1,
      headingIndex: currentIndex,
      level: match[1].length,
      text: text.replace(/[*_~`[\]]/g, "")
    });
  }
  return items;
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^\w\u3400-\u9fff]+/g, "-").replace(/^-|-$/g, "");
}

function editorSnapshot(editor: Editor): EditorSnapshot {
  return {
    ...initialSnapshot,
    canUndo: editor.can().undo(),
    canRedo: editor.can().redo()
  };
}

function suggestedName(tab: DocumentTab): string {
  if (tab.name && !tab.name.startsWith("未命名")) return tab.name;
  const date = new Date();
  return `未命名-${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}.md`;
}

function messageFor(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function decodeHtmlAttribute(value: string): string {
  return value
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function isSameOrChildPath(candidate: string, root: string): boolean {
  const normalize = (value: string) => {
    const slashed = value.replace(/\\/g, "/");
    const trimmed = slashed.length > 1 ? slashed.replace(/\/+$/, "") : slashed;
    return /^[A-Za-z]:/.test(slashed) || slashed.startsWith("//")
      ? trimmed.toLowerCase()
      : trimmed;
  };
  const normalizedCandidate = normalize(candidate);
  const normalizedRoot = normalize(root);
  if (normalizedCandidate === normalizedRoot) return true;
  return normalizedCandidate.startsWith(normalizedRoot === "/" ? "/" : `${normalizedRoot}/`);
}

function normalizeLoadedMarkdown(source: string): string {
  return source.replace(/\r\n?/g, "\n");
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function updateEntry(entries: FileEntry[], path: string, updater: (entry: FileEntry) => FileEntry): FileEntry[] {
  return entries.map((entry) => {
    if (entry.path === path) return updater(entry);
    if (entry.children) return { ...entry, children: updateEntry(entry.children, path, updater) };
    return entry;
  });
}

function setAllExpanded(entries: FileEntry[], expanded: boolean): FileEntry[] {
  return entries.map((entry) => ({
    ...entry,
    expanded: entry.type === "folder" ? expanded : entry.expanded,
    children: entry.children ? setAllExpanded(entry.children, expanded) : undefined
  }));
}


