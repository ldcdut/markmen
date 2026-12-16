import { useEffect, useState } from "react";
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps
} from "@tiptap/react";

let mermaidCounter = 0;

export function CodeBlockView({ node, selected }: ReactNodeViewProps) {
  const language = String(node.attrs.language || "");
  const isMermaid = language.toLowerCase() === "mermaid";
  const source = node.textContent;
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const [dark, setDark] = useState(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const update = () => setDark(root.dataset.dark === "true");
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-dark", "data-theme"]
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isMermaid || typeof window === "undefined") {
      setSvg("");
      setError("");
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const render = async () => {
      const id = `inkfinch-mermaid-${Date.now()}-${mermaidCounter++}`;
      try {
        const module = await import("mermaid");
        const mermaid = module.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: dark ? "dark" : "default"
        });
        const result = await mermaid.render(id, source);
        if (!cancelled) {
          setSvg(result.svg);
          setError("");
        }
      } catch (renderError) {
        if (!cancelled) {
          setSvg("");
          setError(renderError instanceof Error ? renderError.message : "Mermaid 渲染失败");
        }
      } finally {
        if (typeof document !== "undefined") {
          document.getElementById(id)?.remove();
          document.getElementById(`d${id}`)?.remove();
        }
      }
    };
    setSvg("");
    setError("");
    timer = window.setTimeout(() => void render(), 160);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [isMermaid, source, dark]);

  return (
    <NodeViewWrapper
      as="div"
      className={`code-block-node ${isMermaid ? "is-mermaid" : ""} ${selected ? "is-selected" : ""}`}
      data-language={language}
    >
      {isMermaid && (
        <div className="mermaid-preview" contentEditable={false}>
          {svg ? (
            <div className="mermaid-diagram" dangerouslySetInnerHTML={{ __html: svg }} />
          ) : (
            <div className="mermaid-preview-placeholder">
              {error ? `Mermaid 渲染失败：${error}` : "正在渲染 Mermaid 图表…"}
            </div>
          )}
        </div>
      )}
      <pre className="code-block-pre" data-language={language || undefined}>
        <NodeViewContent
          as={"code" as "div"}
          className={language ? `language-${language}` : undefined}
          style={{ whiteSpace: "pre" }}
        />
      </pre>
    </NodeViewWrapper>
  );
}
