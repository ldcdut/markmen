import { AlignJustify, CircleCheck, Code2, Eye, FileText } from "lucide-react";
import { readingMinutes, wordCount } from "../lib/markdown";

type Props = {
  source: string;
  sourceMode: boolean;
  readOnly: boolean;
  line: number;
  column: number;
  showStatusBar: boolean;
  onToggleSource: () => void;
};

export function StatusBar({
  source,
  sourceMode,
  readOnly,
  line,
  column,
  showStatusBar,
  onToggleSource
}: Props) {
  const words = wordCount(source);
  if (!showStatusBar) return null;
  return (
    <footer className="status-bar">
      <div className="status-left">
        {readOnly && (
          <span className="status-item">
            <Eye size={13} /> 只读
          </span>
        )}
        <span className="status-item">
          <FileText size={13} /> {words} 字
        </span>
        <span className="status-item muted">{readingMinutes(words)} 分钟阅读</span>
      </div>
      <div className="status-right">
        <span className="status-item muted">第 {line} 行，第 {column} 列</span>
        <button
          type="button"
          className={`status-item status-button ${sourceMode ? "active" : ""}`}
          onClick={onToggleSource}
          title="切换源代码模式 (⌘/)"
        >
          {sourceMode ? <AlignJustify size={13} /> : <Code2 size={13} />}
          {sourceMode ? "退出源代码" : "源代码"}
        </button>
      </div>
    </footer>
  );
}
