import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import katex from "katex";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { TextPromptDialog } from "../components/TextPromptDialog";

function renderMath(
  container: HTMLElement | null,
  latex: string,
  displayMode: boolean
) {
  if (!container) return;
  container.replaceChildren();
  container.classList.remove("math-empty");
  if (!latex.trim()) {
    container.textContent = displayMode ? "空公式块，双击编辑" : "空公式";
    container.classList.add("math-empty");
    return;
  }
  try {
    katex.render(latex, container, {
      throwOnError: false,
      displayMode,
      strict: "ignore"
    });
  } catch (error) {
    container.textContent = latex;
    container.classList.add("math-error");
    container.title = error instanceof Error ? error.message : "公式渲染失败";
  }
}

export function InlineMathView({
  node,
  updateAttributes,
  selected
}: ReactNodeViewProps) {
  const latex = String(node.attrs.latex ?? "");
  const containerRef = useRef<HTMLSpanElement>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    renderMath(containerRef.current, latex, false);
  }, [latex]);

  const openEditor = () => setEditing(true);

  return (
    <NodeViewWrapper
      as="span"
      className={`math-inline-node ${selected ? "is-selected" : ""}`}
      data-type="inline-math"
      data-latex={latex}
      contentEditable={false}
    >
      <span
        ref={containerRef}
        className="math-inline-render"
        title="双击编辑公式"
        tabIndex={0}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openEditor();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openEditor();
          }
        }}
      />
      {editing &&
        typeof document !== "undefined" &&
        createPortal(
          <TextPromptDialog
            title="编辑行内公式"
            label="LaTeX"
            initialValue={latex}
            allowEmpty
            confirmLabel="应用"
            onCancel={() => setEditing(false)}
            onConfirm={(value) => {
              updateAttributes({ latex: value });
              setEditing(false);
            }}
          />,
          document.body
        )}
    </NodeViewWrapper>
  );
}

export function MathBlockView({
  node,
  updateAttributes,
  selected
}: ReactNodeViewProps) {
  const latex = String(node.attrs.latex ?? "");
  const containerRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    renderMath(containerRef.current, latex, true);
  }, [latex]);

  const openEditor = () => setEditing(true);

  return (
    <NodeViewWrapper
      as="div"
      className={`math-block-node ${selected ? "is-selected" : ""}`}
      data-type="math-block"
      data-latex={latex}
      contentEditable={false}
    >
      <div
        ref={containerRef}
        className="math-block-content"
        title="双击编辑公式块"
        tabIndex={0}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openEditor();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openEditor();
          }
        }}
      />
      {editing &&
        typeof document !== "undefined" &&
        createPortal(
          <TextPromptDialog
            title="编辑公式块"
            label="LaTeX"
            initialValue={latex}
            allowEmpty
            confirmLabel="应用"
            onCancel={() => setEditing(false)}
            onConfirm={(value) => {
              updateAttributes({ latex: value });
              setEditing(false);
            }}
          />,
          document.body
        )}
    </NodeViewWrapper>
  );
}
