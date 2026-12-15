import { useEffect, useRef, useState } from "react";
import { GripVertical, Plus } from "lucide-react";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";

type Props = {
  editor: Editor;
  editorRoot: HTMLElement | null;
};

type HandlePosition = {
  top: number;
  left: number;
};

type BlockInfo = {
  element: HTMLElement;
  pos: number;
  node: ProseMirrorNode;
};

const selectableBlocks = "p, h1, h2, h3, h4, h5, h6, blockquote, pre, table, ul, ol, hr, .code-block-node, .math-block-node";

function findTopLevelInfo(editor: Editor, element: Element | null): BlockInfo | null {
  let current = element instanceof HTMLElement ? element : null;
  if (!current) return null;
  const viewDom = editor.view.dom;
  while (current.parentElement && current.parentElement !== viewDom) {
    current = current.parentElement;
  }
  if (!current || current.parentElement !== viewDom) return null;
  let result: BlockInfo | null = null;
  editor.state.doc.forEach((node, offset) => {
    if (result) return;
    if (editor.view.nodeDOM(offset) === current) {
      result = { element: current, pos: offset, node };
    }
  });
  return result;
}

function topLevelFromSelection(editor: Editor): BlockInfo | null {
  const { $from } = editor.state.selection;
  if ($from.depth < 1) return null;
  const dom = editor.view.nodeDOM($from.before(1));
  return findTopLevelInfo(editor, dom instanceof Element ? dom : null);
}

export function BlockHandle({ editor, editorRoot }: Props) {
  const [position, setPosition] = useState<HandlePosition | null>(null);
  const [visible, setVisible] = useState(false);
  const [dropIndicator, setDropIndicator] = useState<HandlePosition & { width: number } | null>(null);
  const hideTimer = useRef<number | null>(null);
  const hoveredRef = useRef<HTMLElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const getRoot = () =>
    editorRoot ||
    (editor.view.dom.closest(".editor-scroll") as HTMLElement | null) ||
    editor.view.dom.parentElement;

  const scheduleHide = () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      setVisible(false);
      hoveredRef.current = null;
    }, 320);
  };

  const scheduleShow = () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    setVisible(true);
  };

  useEffect(() => {
    const root = getRoot();
    if (!root) return;

    const updatePosition = (target?: Element | null) => {
      const candidate = target
        || hoveredRef.current
        || topLevelFromSelection(editor)?.element
        || root.querySelector(".has-focus");
      const info = findTopLevelInfo(editor, candidate);
      if (!info) {
        hoveredRef.current = null;
        setPosition(null);
        return;
      }
      hoveredRef.current = info.element;
      const rootRect = root.getBoundingClientRect();
      const blockRect = info.element.getBoundingClientRect();
      setPosition({
        top: blockRect.top - rootRect.top + root.scrollTop,
        left: Math.max(0, blockRect.left - rootRect.left - 45)
      });
    };

    const handleMove = (event: MouseEvent) => {
      if (dragCleanupRef.current) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".block-handle")) return;
      const block = target.closest(selectableBlocks);
      if (block && root.contains(block)) {
        const info = findTopLevelInfo(editor, block);
        if (info) {
          hoveredRef.current = info.element;
          updatePosition(info.element);
          scheduleShow();
          return;
        }
      }
      scheduleHide();
    };

    const handleSelection = () => {
      if (!editor.isFocused || dragCleanupRef.current) return;
      updatePosition();
      scheduleShow();
    };

    const handleUpdate = () => {
      if (!dragCleanupRef.current) updatePosition(hoveredRef.current);
    };

    const handleLeave = () => scheduleHide();
    root.addEventListener("mousemove", handleMove);
    root.addEventListener("mouseleave", handleLeave);
    editor.on("selectionUpdate", handleSelection);
    editor.on("focus", handleSelection);
    editor.on("update", handleUpdate);
    return () => {
      root.removeEventListener("mousemove", handleMove);
      root.removeEventListener("mouseleave", handleLeave);
      editor.off("selectionUpdate", handleSelection);
      editor.off("focus", handleSelection);
      editor.off("update", handleUpdate);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      dragCleanupRef.current?.();
    };
  }, [editor, editorRoot]);

  useEffect(() => () => {
    dragCleanupRef.current?.();
  }, []);

  const getHoveredInfo = (): BlockInfo | null => {
    return findTopLevelInfo(editor, hoveredRef.current)
      || topLevelFromSelection(editor);
  };

  const insertBelow = () => {
    const info = getHoveredInfo();
    if (!info) return;
    const insertPos = info.pos + info.node.nodeSize;
    const paragraph = editor.schema.nodes.paragraph.create();
    const transaction = editor.state.tr.insert(insertPos, paragraph);
    const selectionPos = insertPos + 1;
    transaction.setSelection(TextSelection.create(transaction.doc, selectionPos)).scrollIntoView();
    editor.view.dispatch(transaction);
    editor.commands.focus();
    setVisible(false);
  };

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const sourceInfo = getHoveredInfo();
    if (!sourceInfo) return;
    let drop: { element: HTMLElement; before: boolean } | null = null;
    let moved = false;
    const clearIndicator = () => {
      drop = null;
      setDropIndicator(null);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown);
      clearIndicator();
      dragCleanupRef.current = null;
    };
    const onMove = (moveEvent: PointerEvent) => {
      if (!moved && Math.hypot(moveEvent.clientX - event.clientX, moveEvent.clientY - event.clientY) < 5) {
        return;
      }
      moved = true;
      clearIndicator();
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const block = target instanceof Element ? target.closest(selectableBlocks) : null;
      const targetInfo = block ? findTopLevelInfo(editor, block) : null;
      if (!targetInfo || targetInfo.element === sourceInfo.element) return;
      const rect = targetInfo.element.getBoundingClientRect();
      drop = {
        element: targetInfo.element,
        before: moveEvent.clientY < rect.top + rect.height / 2
      };
      const root = getRoot();
      if (root) {
        const rootRect = root.getBoundingClientRect();
        setDropIndicator({
          top: (drop.before ? rect.top : rect.bottom) - rootRect.top + root.scrollTop - 1,
          left: rect.left - rootRect.left + root.scrollLeft,
          width: rect.width
        });
      }
    };
    const onUp = () => {
      const finalDrop = drop;
      cleanup();
      if (!moved || !finalDrop) return;
      const currentSource = findTopLevelInfo(editor, sourceInfo.element);
      const currentTarget = findTopLevelInfo(editor, finalDrop.element);
      if (!currentSource || !currentTarget || currentSource.element === currentTarget.element) return;
      let destination = finalDrop.before
        ? currentTarget.pos
        : currentTarget.pos + currentTarget.node.nodeSize;
      if (currentSource.pos < destination) destination -= currentSource.node.nodeSize;
      if (destination === currentSource.pos) return;
      const transaction = editor.state.tr
        .delete(currentSource.pos, currentSource.pos + currentSource.node.nodeSize)
        .insert(destination, currentSource.node);
      const safePos = Math.min(destination + 1, transaction.doc.content.size);
      transaction.setSelection(TextSelection.near(transaction.doc.resolve(safePos))).scrollIntoView();
      editor.view.dispatch(transaction);
      setVisible(false);
    };
    const onCancel = () => cleanup();
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") cleanup();
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown);
  };

  if (!position || !visible) return null;

  return (
    <>
      {dropIndicator && (
        <div
          className="block-drop-indicator"
          style={{ top: dropIndicator.top, left: dropIndicator.left, width: dropIndicator.width }}
        />
      )}
      <div
        className="block-handle"
        style={{ top: position.top, left: position.left }}
        onMouseEnter={scheduleShow}
        onMouseLeave={scheduleHide}
      >
        <button
          type="button"
          className="block-handle-button"
          onClick={insertBelow}
          title="在下方插入段落"
        >
          <Plus size={15} strokeWidth={1.7} />
        </button>
        <button
          type="button"
          className="block-handle-button block-drag-handle"
          onPointerDown={startDrag}
          title="拖动段落"
        >
          <GripVertical size={15} strokeWidth={1.7} />
        </button>
      </div>
    </>
  );
}
