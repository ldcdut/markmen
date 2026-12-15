import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { Editor } from "@tiptap/core";

const languages = [
  ["text", "纯文本"],
  ["javascript", "JavaScript"],
  ["typescript", "TypeScript"],
  ["python", "Python"],
  ["bash", "Bash"],
  ["shell", "Shell"],
  ["json", "JSON"],
  ["yaml", "YAML"],
  ["css", "CSS"],
  ["html", "HTML"],
  ["xml", "XML"],
  ["sql", "SQL"],
  ["java", "Java"],
  ["markdown", "Markdown"],
  ["diff", "Diff"],
  ["mermaid", "Mermaid"]
];

export function CodeLanguageMenu({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState("text");
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => {
      const { $from } = editor.state.selection;
      if ($from.parent.type.name !== "codeBlock") {
        setOpen(false);
        setPosition(null);
        return;
      }
      const nodeDom = editor.view.nodeDOM($from.before());
      const wrapper = nodeDom instanceof HTMLElement
        ? nodeDom
        : nodeDom?.parentElement || null;
      const anchor = wrapper?.querySelector("pre") || wrapper;
      if (!(anchor instanceof HTMLElement)) {
        setPosition(null);
        return;
      }
      const scroller = editor.view.dom.closest(".editor-scroll") as HTMLElement | null
        || (editor.view.dom.parentElement as HTMLElement | null);
      if (!scroller) return;
      const scrollerRect = scroller.getBoundingClientRect();
      const rect = anchor.getBoundingClientRect();
      const maxLeft = Math.max(8, scroller.clientWidth - 142);
      setLanguage($from.parent.attrs.language || "text");
      setPosition({
        top: rect.top - scrollerRect.top + scroller.scrollTop - 36,
        left: Math.max(8, Math.min(rect.right - scrollerRect.left + scroller.scrollLeft - 122, maxLeft))
      });
    };
    update();
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    editor.on("focus", update);
    const scroller = editor.view.dom.closest(".editor-scroll") as HTMLElement | null
      || (editor.view.dom.parentElement as HTMLElement | null);
    scroller?.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
      editor.off("focus", update);
      scroller?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [editor]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as globalThis.Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const inCodeBlock = editor.state.selection.$from.parent.type.name === "codeBlock";
  if (!inCodeBlock || !position) return null;

  return (
    <div className="code-language" ref={menuRef} style={position}>
      <button type="button" className="code-language-trigger" onClick={() => setOpen((value) => !value)}>
        <span>{languages.find(([value]) => value === language)?.[1] || language}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="code-language-menu">
          {languages.map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={language === value ? "active" : ""}
              onClick={() => {
                editor.chain().focus().updateAttributes("codeBlock", { language: value }).run();
                setOpen(false);
              }}
            >
              <span>{label}</span>
              {language === value && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
