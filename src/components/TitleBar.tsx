import type { MouseEvent } from "react";
import {
  FilePlus2,
  FolderOpen,
  Menu,
  PanelLeft,
  Search,
  Settings2
} from "lucide-react";
import { DocumentTab } from "../types";

type Props = {
  tabs: DocumentTab[];
  activeId: string;
  platform: string;
  sidebarVisible: boolean;
  menuOpen: boolean;
  onMenuToggle: () => void;
  onNew: () => void;
  onOpen: () => void;
  onSearch: () => void;
  onToggleSidebar: () => void;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onPreferences: () => void;
};

export function TitleBar({
  tabs,
  activeId,
  platform,
  sidebarVisible,
  menuOpen,
  onMenuToggle,
  onNew,
  onOpen,
  onSearch,
  onToggleSidebar,
  onSelectTab,
  onCloseTab,
  onPreferences
}: Props) {
  const active = tabs.find((tab) => tab.id === activeId);
  const isDirty = active ? active.content !== active.savedContent : false;
  const commandKey = platform === "darwin" ? "⌘" : "Ctrl+";

  return (
    <header className={`title-bar ${platform === "darwin" ? "title-bar-mac" : ""}`}>
      {platform !== "darwin" && (
        <div className="window-actions">
          <button type="button" className="icon-button" onClick={onToggleSidebar} title="显示／隐藏侧边栏">
            <PanelLeft size={16} />
          </button>
          <button
            type="button"
            className="icon-button title-menu-trigger"
            onClick={onMenuToggle}
            title="应用菜单"
          >
            <Menu size={16} />
          </button>
        </div>
      )}
      <div className="title-left">
        <span className="native-drag-spacer" />
        {menuOpen && (
          <WindowMenu
            onNew={onNew}
            onOpen={onOpen}
            onSearch={onSearch}
            onToggleSidebar={onToggleSidebar}
            sidebarVisible={sidebarVisible}
            onPreferences={onPreferences}
            onClose={onMenuToggle}
            commandKey={commandKey}
          />
        )}
      </div>

      <div
        className="tab-strip"
        onDoubleClick={(event: MouseEvent<HTMLDivElement>) => {
          if ((event.target as HTMLElement).closest(".document-tab")) return;
          onNew();
        }}
      >
        {tabs.map((tab) => {
          const dirty = tab.content !== tab.savedContent;
          return (
            <div
              key={tab.id}
              className={`document-tab ${activeId === tab.id ? "active" : ""}`}
              onMouseDown={(event) => {
                if (event.button === 0) onSelectTab(tab.id);
              }}
            >
              {dirty && <span className="unsaved-dot" title="未保存" />}
              <span className="tab-label">{tab.name}</span>
              <button
                type="button"
                className="tab-close"
                title="关闭"
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => onCloseTab(tab.id)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      <div className="title-actions">
        <span className={`save-state ${isDirty ? "dirty" : ""}`}>{isDirty ? "未保存" : "已保存"}</span>
        <button type="button" className="title-action" onClick={onNew} title={`新建 Markdown 文件 (${commandKey}N)`}>
          <FilePlus2 size={16} />
        </button>
        <button type="button" className="title-action" onClick={onOpen} title={`打开文件 (${commandKey}O)`}>
          <FolderOpen size={16} />
        </button>
        <button type="button" className="title-action" onClick={onSearch} title="搜索">
          <Search size={16} />
        </button>
        <button type="button" className="title-action" onClick={onPreferences} title="偏好设置">
          <Settings2 size={16} />
        </button>
      </div>
    </header>
  );
}

function WindowMenu({
  onNew,
  onOpen,
  onSearch,
  onToggleSidebar,
  sidebarVisible,
  onPreferences,
  onClose,
  commandKey
}: {
  onNew: () => void;
  onOpen: () => void;
  onSearch: () => void;
  onToggleSidebar: () => void;
  sidebarVisible: boolean;
  onPreferences: () => void;
  onClose: () => void;
  commandKey: string;
}) {
  const select = (callback: () => void) => {
    callback();
    onClose();
  };
  return (
    <div className="window-menu">
      <button type="button" onClick={() => select(onNew)}>
        <span>新建</span><kbd>{commandKey}N</kbd>
      </button>
      <button type="button" onClick={() => select(onOpen)}>
        <span>打开…</span><kbd>{commandKey}O</kbd>
      </button>
      <div className="menu-divider" />
      <button type="button" onClick={() => select(onSearch)}>
        <span>查找…</span><kbd>{commandKey}F</kbd>
      </button>
      <button type="button" onClick={() => select(onToggleSidebar)}>
        <span>{sidebarVisible ? "隐藏侧边栏" : "显示侧边栏"}</span><kbd>{commandKey === "⌘" ? "⇧⌘" : "Ctrl+Shift+"}L</kbd>
      </button>
      <div className="menu-divider" />
      <button type="button" onClick={() => select(onPreferences)}>
        <span>偏好设置…</span><kbd>{commandKey},</kbd>
      </button>
    </div>
  );
}
