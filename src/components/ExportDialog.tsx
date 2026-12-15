import { useMemo, useState } from "react";
import { Check, FileCode2, FileText, Printer } from "lucide-react";
import { Modal } from "./Modal";
import { ExportFormat } from "../types";
import { wordCount } from "../lib/markdown";

type Props = {
  title: string;
  source: string;
  onClose: () => void;
  onExport: (format: ExportFormat) => Promise<boolean | void>;
};

const formats: Array<{ id: ExportFormat; label: string; description: string; icon: typeof FileText }> = [
  { id: "pdf", label: "PDF", description: "适合分享与打印，保留页面排版", icon: Printer },
  { id: "html", label: "HTML", description: "独立网页文件，可直接在浏览器打开", icon: FileCode2 },
  { id: "markdown", label: "Markdown", description: "导出标准 Markdown 源文件", icon: FileText }
];

export function ExportDialog({ title, source, onClose, onExport }: Props) {
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [busy, setBusy] = useState(false);
  const words = useMemo(() => wordCount(source), [source]);

  return (
    <Modal
      title="导出"
      onClose={onClose}
      width={500}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onClose}>取消</button>
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const exported = await onExport(format);
                if (exported !== false) onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "正在导出…" : "导出"}
          </button>
        </>
      }
    >
      <div className="export-summary">
        <div className="export-document-icon"><FileText size={22} /></div>
        <div>
          <div className="export-title">{title}</div>
          <div className="export-meta">{words} 字 · 本地文件</div>
        </div>
      </div>
      <div className="export-formats">
        {formats.map(({ id, label, description, icon: Icon }) => (
          <button
            type="button"
            className={`export-format ${format === id ? "active" : ""}`}
            key={id}
            onClick={() => setFormat(id)}
          >
            <Icon size={19} />
            <span className="export-format-copy">
              <strong>{label}</strong>
              <small>{description}</small>
            </span>
            {format === id && <Check size={16} />}
          </button>
        ))}
      </div>
    </Modal>
  );
}
