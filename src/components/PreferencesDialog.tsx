import { useEffect, useState } from "react";
import {
  Check,
  FileText,
  Image,
  Keyboard,
  Palette,
  Settings2
} from "lucide-react";
import { Modal } from "./Modal";
import { Preferences, ThemeName } from "../types";
import { themeLabels } from "../lib/theme";

type Props = {
  preferences: Preferences;
  onChange: (preferences: Preferences) => void;
  onClose: () => void;
  initialTab?: TabId;
};

const tabs = [
  { id: "general", label: "通用", icon: Settings2 },
  { id: "editor", label: "编辑器", icon: FileText },
  { id: "appearance", label: "外观", icon: Palette },
  { id: "images", label: "图像", icon: Image },
  { id: "shortcuts", label: "快捷键", icon: Keyboard }
] as const;

export type TabId = (typeof tabs)[number]["id"];

export function PreferencesDialog({ preferences, onChange, onClose, initialTab = "general" }: Props) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const patch = <K extends keyof Preferences>(key: K, value: Preferences[K]) =>
    onChange({ ...preferences, [key]: value });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <Modal
      title="偏好设置"
      onClose={onClose}
      width={720}
      className="preferences-dialog"
      footer={
        <>
          <span className="settings-footnote">设置会自动保存</span>
          <button type="button" className="primary-button" onClick={onClose}>
            完成
          </button>
        </>
      }
    >
      <div className="preferences-layout">
        <nav className="preferences-nav">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              className={tab === id ? "active" : ""}
              onClick={() => setTab(id)}
            >
              <Icon size={16} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="preferences-content">
          {tab === "general" && (
            <>
              <h3>启动选项</h3>
              <SettingRow label="启动时打开" description="启动时显示空白文档或恢复上次文档">
                <select
                  className="settings-select"
                  aria-label="启动时打开"
                  value={preferences.restoreSession ? "last" : "new"}
                  onChange={(event) => patch("restoreSession", event.target.value === "last")}
                >
                  <option value="new">打开新文件</option>
                  <option value="last">打开上次的文件</option>
                </select>
              </SettingRow>

              <h3>保存与恢复</h3>
              <SettingRow label="停止输入后自动保存" description="短暂延迟后将改动写回本地文件">
                <Toggle checked={preferences.autoSave} onChange={(value) => patch("autoSave", value)} />
              </SettingRow>

              <h3>拼写检查</h3>
              <SettingRow label="键入时检查拼写" description="使用系统拼写检查">
                <Toggle checked={preferences.spellCheck} onChange={(value) => patch("spellCheck", value)} />
              </SettingRow>
            </>
          )}
          {tab === "editor" && (
            <>
              <h3>编辑</h3>
              <SettingRow label="编辑时使用智能引号" description="输入时将直双引号和直单引号转换为弯引号">
                <Toggle checked={preferences.smartQuotes} onChange={(value) => patch("smartQuotes", value)} />
              </SettingRow>
              <SettingRow
                label="自动补全括号、引号和反引号"
                description="输入成对符号时自动补齐，可选中文本后包裹"
              >
                <Toggle checked={preferences.autoPair} onChange={(value) => patch("autoPair", value)} />
              </SettingRow>
              <h3>排版</h3>
              <SettingRow label="字号" description={`当前 ${preferences.fontSize}px`}>
                <Stepper
                  value={preferences.fontSize}
                  min={12}
                  max={28}
                  onChange={(value) => patch("fontSize", value)}
                />
              </SettingRow>
              <SettingRow label="内容宽度" description={`${preferences.contentWidth}px`}>
                <Stepper
                  value={preferences.contentWidth}
                  min={620}
                  max={1200}
                  step={20}
                  onChange={(value) => patch("contentWidth", value)}
                />
              </SettingRow>
            </>
          )}
          {tab === "appearance" && (
            <>
              <h3>主题</h3>
              <div className="theme-grid">
                {themeLabels.map((theme) => (
                  <ThemePreview
                    key={theme.value}
                    name={theme.value}
                    active={preferences.theme === theme.value}
                    onSelect={(value) => patch("theme", value)}
                  />
                ))}
              </div>
              <SettingRow label="随系统切换深色外观" description="系统进入深色模式时使用 Night 主题">
                <Toggle checked={preferences.followSystem} onChange={(value) => patch("followSystem", value)} />
              </SettingRow>
            </>
          )}
          {tab === "images" && (
            <>
              <h3>插入图片</h3>
              <SettingRow
                label="复制图片至 assets 文件夹"
                description="粘贴或插入的图片保存在当前文档旁的 assets 文件夹"
              >
                <span className="static-setting">始终</span>
              </SettingRow>
              <SettingRow label="图片路径" description="使用相对于当前文档的路径，未保存文档使用绝对路径">
                <span className="static-setting">相对路径</span>
              </SettingRow>
              <div className="settings-note">
                本地图片通过应用内安全资源协议加载，不会上传到网络。
              </div>
            </>
          )}
          {tab === "shortcuts" && <ShortcutList />}
        </div>
      </div>
    </Modal>
  );
}

function SettingRow({
  label,
  description,
  children
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-label">{label}</div>
        {description && <div className="setting-description">{description}</div>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`toggle ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + step))}>+</button>
    </div>
  );
}

function ThemePreview({ name, active, onSelect }: { name: ThemeName; active: boolean; onSelect: (name: ThemeName) => void }) {
  return (
    <button type="button" className={`theme-preview theme-${name.toLowerCase()} ${active ? "active" : ""}`} onClick={() => onSelect(name)}>
      <span className="theme-paper"><i /><i /><i /></span>
      <span className="theme-name">{name}</span>
      {active && <Check className="theme-check" size={14} />}
    </button>
  );
}

function ShortcutList() {
  const isMac =
    typeof window !== "undefined" &&
    (window.inkfinch?.platform === "darwin" || /Mac/i.test(navigator.platform));
  const shortcut = (key: string, options: { shift?: boolean; alt?: boolean } = {}) => {
    if (isMac) {
      const prefix = `${options.alt ? "⌥ " : ""}${options.shift ? "⇧ " : ""}`;
      return `${prefix}⌘ ${key}`;
    }
    return `Ctrl+${options.shift ? "Shift+" : ""}${options.alt ? "Alt+" : ""}${key}`;
  };
  const rows = [
    ["新建", shortcut("N")],
    ["新建标签页", shortcut("T")],
    ["打开文件", shortcut("O")],
    ["打开文件夹", shortcut("O", { shift: true })],
    ["保存", shortcut("S")],
    ["保存为", shortcut("S", { shift: true })],
    ["查找", shortcut("F")],
    ["查找和替换", shortcut("F", { alt: true })],
    ["源代码模式", shortcut("/")],
    ["侧边栏", shortcut("L", { shift: true })],
    ["加粗", shortcut("B")],
    ["斜体", shortcut("I")],
    ["下划线", shortcut("U")],
    ["超链接", shortcut("K")],
    ["代码块", shortcut("K", { shift: true })],
    ["公式块", shortcut("M", { shift: true })],
    ["插入图片", shortcut("I", { shift: true })],
    ["关闭标签页", shortcut("W")],
    ["关闭全部", shortcut("W", { shift: true })],
    ["偏好设置", shortcut(",")]
  ];
  return (
    <div className="shortcut-list">
      <h3>常用快捷键</h3>
      {rows.map(([label, key]) => (
        <div className="shortcut-row" key={label}>
          <span>{label}</span><kbd>{key}</kbd>
        </div>
      ))}
    </div>
  );
}
