export type ThemeName = "Github" | "Gothic" | "Newsprint" | "Night" | "Pixyll" | "Whitey";

export type SidebarView = "outline" | "files" | "search";

export type FileEntry = {
  name: string;
  path: string;
  type: "file" | "folder" | "other";
  children?: FileEntry[];
  expanded?: boolean;
  loading?: boolean;
};

export type FolderState = {
  path: string;
  name: string;
  entries: FileEntry[];
};

export type DocumentTab = {
  id: string;
  path: string | null;
  name: string;
  content: string;
  savedContent: string;
  cursorOffset: number;
  scrollTop: number;
  isNew: boolean;
};

export type Preferences = {
  autoSave: boolean;
  autoPair: boolean;
  smartQuotes: boolean;
  spellCheck: boolean;
  restoreSession: boolean;
  fontSize: number;
  contentWidth: number;
  theme: ThemeName;
  followSystem: boolean;
  sidebarView: SidebarView;
  showSidebar: boolean;
};

export type AppSettings = {
  recentFiles?: string[];
  recentFolders?: string[];
  lastFolder?: string | null;
  lastFile?: string | null;
  preferences?: Partial<Preferences>;
  window?: { width?: number; height?: number; x?: number; y?: number };
};

export type MenuAction = {
  action: string;
  theme?: ThemeName;
  path?: string;
};

export type EditorSnapshot = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  link: boolean;
  heading: number | 0;
  blockquote: boolean;
  codeBlock: boolean;
  bulletList: boolean;
  orderedList: boolean;
  taskList: boolean;
  canUndo: boolean;
  canRedo: boolean;
};

export type OutlineItem = {
  id: string;
  line: number;
  headingIndex: number;
  level: number;
  text: string;
};

export type SearchResult = {
  line: number;
  text: string;
  index: number;
};

export type ExportFormat = "pdf" | "html" | "markdown";

export type OpenFileResult = {
  content: string;
  path: string;
  name: string;
};

export type BootstrapResult = {
  settings: AppSettings;
  pendingPaths: string[];
  platform: string;
};

export type InkfinchApi = {
  platform: string;
  getBootstrap: () => Promise<BootstrapResult>;
  saveSettings: (settings: AppSettings) => Promise<{ ok: boolean }>;
  openFileDialog: () => Promise<string | null>;
  openImageDialog: () => Promise<string | null>;
  openFolderDialog: () => Promise<string | null>;
  readFile: (path: string) => Promise<OpenFileResult>;
  readFolder: (path: string) => Promise<FolderState>;
  resolveFilePath: (path: string) => Promise<string>;
  dirname: (path: string) => Promise<string>;
  basename: (path: string) => Promise<string>;
  joinPath: (...segments: string[]) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<{ ok: boolean; path: string }>;
  createFile: (path: string, content: string) => Promise<{ ok: boolean; path: string }>;
  createFolder: (path: string) => Promise<{ ok: boolean; path: string }>;
  renamePath: (oldPath: string, newPath: string) => Promise<{ ok: boolean; path: string }>;
  trashPath: (path: string) => Promise<{ ok: boolean }>;
  revealPath: (path: string) => Promise<{ ok: boolean }>;
  showSaveDialog: (options: {
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
    title?: string;
  }) => Promise<string | null>;
  exportDocument: (payload: {
    filePath: string;
    content: string;
    format: ExportFormat;
    html?: string;
  }) => Promise<{ ok: boolean; path: string }>;
  savePastedImage: (payload: {
    base64: string;
    extension: string;
    directory?: string;
    name: string;
  }) => Promise<{ path: string; relativePath: string }>;
  readImage: (path: string) => Promise<{ dataUrl: string }>;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  openInNewWindow: (filePath: string) => Promise<{ ok: boolean }>;
  showContextMenu: (payload: unknown) => Promise<void>;
  showWindowMenu: (payload: unknown) => Promise<void>;
  setWindowTitle: (title: string) => Promise<{ ok: boolean }>;
  setTitleBarTheme: (payload: { dark: boolean }) => Promise<{ ok: boolean }>;
  setDocumentEdited: (edited: boolean) => void;
  onMenuAction: (callback: (payload: MenuAction) => void) => () => void;
  onOpenPaths: (callback: (paths: string[]) => void) => () => void;
  onBeforeClose: (callback: () => void) => () => void;
  confirmClose: (allow: boolean) => void;
};

declare global {
  interface Window {
    inkfinch?: InkfinchApi;
  }
}
