import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  File,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  FolderOpen,
  Search,
  X
} from "lucide-react";
import type { FileEntry, FolderState, OutlineItem, SearchResult, SidebarView } from "../types";
import { findSourceMatches } from "../lib/search";

type Props = {
  visible: boolean;
  view: SidebarView;
  folder: FolderState | null;
  outline: OutlineItem[];
  source: string;
  currentPath: string | null;
  activeHeadingId: string | null;
  onView: (view: SidebarView) => void;
  onOpenFolder: () => void;
  onCreateFile?: () => void;
  onCreateFolder?: () => void;
  onToggleFolder: (entry: FileEntry) => Promise<void>;
  onOpenFile: (path: string) => void;
  onFileMenu: (entry: FileEntry, event: React.MouseEvent) => void;
  onSelectLocation: (location: "line", value: number, query?: string, matchIndex?: number) => void;
  onSelectHeading: (item: OutlineItem) => void;
};

export function Sidebar({
  visible,
  view,
  folder,
  outline,
  source,
  currentPath,
  activeHeadingId,
  onView,
  onOpenFolder,
  onCreateFile,
  onCreateFolder,
  onToggleFolder,
  onOpenFile,
  onFileMenu,
  onSelectLocation,
  onSelectHeading
}: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const searchResults = useMemo<Array<SearchResult & { matchIndex: number; length: number }>>(() => {
    if (!searchQuery) return [];
    const lines = source.split("\n");
    return findSourceMatches(source, searchQuery).map((match, matchIndex) => ({
      line: match.line,
      text: lines[match.line - 1] || "",
      index: match.index,
      matchIndex,
      length: match.length
    }));
  }, [searchQuery, source]);

  return (
    <aside className={`sidebar ${visible ? "visible" : ""}`}>
      <div className="sidebar-tabs" role="tablist">
        <button
          type="button"
          className={view === "files" ? "active" : ""}
          onClick={() => onView("files")}
          title="文件树"
        >
          <FolderOpen size={17} />
          <span>文件</span>
        </button>
        <button
          type="button"
          className={view === "outline" ? "active" : ""}
          onClick={() => onView("outline")}
          title="大纲"
        >
          <FileText size={17} />
          <span>大纲</span>
        </button>
        <button
          type="button"
          className={view === "search" ? "active" : ""}
          onClick={() => onView("search")}
          title="搜索"
        >
          <Search size={17} />
        </button>
      </div>

      {view === "files" && (
        <div className="sidebar-panel file-panel">
          {folder ? (
            <>
              <div className="folder-heading">
                <span className="folder-name" title={folder.path}>{folder.name}</span>
                <div className="folder-actions">
                  <button
                    type="button"
                    className="icon-button"
                    title="新建文件"
                    aria-label="新建文件"
                    onClick={onCreateFile}
                  >
                    <FilePlus2 size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="新建文件夹"
                    aria-label="新建文件夹"
                    onClick={onCreateFolder}
                  >
                    <FolderPlus size={14} />
                  </button>
                </div>
              </div>
              <FileTree
                entries={folder.entries}
                currentPath={currentPath}
                level={0}
                onToggleFolder={onToggleFolder}
                onOpenFile={onOpenFile}
                onFileMenu={onFileMenu}
              />
            </>
          ) : (
            <EmptyFolder onOpenFolder={onOpenFolder} />
          )}
        </div>
      )}

      {view === "outline" && (
        <div className="sidebar-panel outline-panel">
          <div className="panel-title">大纲</div>
          {outline.length ? (
            <div className="outline-list">
              {outline.map((item) => (
                <button
                  type="button"
                  key={`${item.id}-${item.text}`}
                  className={`outline-row level-${item.level} ${activeHeadingId === item.id ? "active" : ""}`}
                  onClick={() => onSelectHeading(item)}
                >
                  {item.text || "未命名标题"}
                </button>
              ))}
            </div>
          ) : (
            <div className="sidebar-empty">
              <FileText size={22} strokeWidth={1.4} />
              <p>当前文档没有标题</p>
              <span>使用 # 创建标题后，会在这里形成大纲。</span>
            </div>
          )}
        </div>
      )}

      {view === "search" && (
        <div className="sidebar-panel search-panel">
          <div className="panel-title">在文档中搜索</div>
          <label className="sidebar-search">
            <Search size={15} />
            <input
              autoFocus
              value={searchQuery}
              placeholder="搜索当前文档"
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery("")} title="清除">
                <X size={13} />
              </button>
            )}
          </label>
          {searchQuery && (
            <div className="search-result-summary">
              {searchResults.length ? `${searchResults.length} 个结果` : "没有结果"}
            </div>
          )}
          <div className="search-results">
            {searchResults.map((result) => (
              <button
                type="button"
                className="search-result"
                key={`${result.line}-${result.index}-${result.matchIndex}`}
                onClick={() => onSelectLocation("line", result.line, searchQuery, result.matchIndex)}
              >
                <span className="search-result-line">{result.line}</span>
                <span className="search-result-text">
                  {result.text.slice(Math.max(0, result.index - 16), result.index)}
                  <mark>{result.text.slice(result.index, result.index + result.length)}</mark>
                  {result.text.slice(result.index + result.length, result.index + result.length + 48)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

function EmptyFolder({ onOpenFolder }: { onOpenFolder: () => void }) {
  return (
    <div className="empty-folder">
      <Folder size={28} strokeWidth={1.3} />
      <p>尚未打开文件夹</p>
      <span>在侧边栏浏览当前项目的 Markdown 文档。</span>
      <button type="button" className="secondary-button" onClick={onOpenFolder}>
        打开文件夹
      </button>
    </div>
  );
}

function FileTree({
  entries,
  currentPath,
  level,
  onToggleFolder,
  onOpenFile,
  onFileMenu
}: {
  entries: FileEntry[];
  currentPath: string | null;
  level: number;
  onToggleFolder: (entry: FileEntry) => Promise<void>;
  onOpenFile: (path: string) => void;
  onFileMenu: (entry: FileEntry, event: React.MouseEvent) => void;
}) {
  return (
    <div className="file-tree">
      {entries.map((entry) => {
        if (entry.type === "other") return null;
        if (entry.type === "folder") {
          return (
            <div key={entry.path}>
              <button
                type="button"
                className="file-row folder-row"
                style={{ paddingLeft: 10 + level * 16 }}
                onClick={() => void onToggleFolder(entry)}
                title={entry.path}
              >
                {entry.expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {entry.expanded ? <FolderOpen size={15} /> : <Folder size={15} />}
                <span>{entry.name}</span>
              </button>
              {entry.expanded && entry.children && (
                <FileTree
                  entries={entry.children}
                  currentPath={currentPath}
                  level={level + 1}
                  onToggleFolder={onToggleFolder}
                  onOpenFile={onOpenFile}
                  onFileMenu={onFileMenu}
                />
              )}
            </div>
          );
        }
        return (
          <button
            type="button"
            key={entry.path}
            className={`file-row markdown-row ${currentPath === entry.path ? "active" : ""}`}
            style={{ paddingLeft: 27 + level * 16 }}
            onClick={() => onOpenFile(entry.path)}
            onContextMenu={(event) => onFileMenu(entry, event)}
            title={entry.path}
          >
            <File size={14} />
            <span>{entry.name}</span>
            {entry.name.endsWith(".md") && <span className="file-kind">M↓</span>}
          </button>
        );
      })}
    </div>
  );
}
