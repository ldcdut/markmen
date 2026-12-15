import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions } from "./extensions";
import { BlockHandle } from "./BlockHandle";
import { CodeLanguageMenu } from "./CodeLanguageMenu";
import { TextPromptDialog } from "../components/TextPromptDialog";
import { FormatCommand } from "../commands";
import { DocumentTab, EditorSnapshot, Preferences } from "../types";
import { findSourceMatches } from "../lib/search";

export type MarkdownEditorHandle = {
  focus: () => void;
  setContentFromMarkdown: (markdown: string) => void;
  getMarkdown: () => string;
  getHTML: () => string;
  getSource: () => string;
  format: (command: FormatCommand) => void;
  insertMathBlock: () => void;
  snapshot: () => EditorSnapshot;
  insertImage: (src: string, alt?: string) => void;
  insertTable: (rows?: number, columns?: number) => void;
  scrollToLine: (line: number, selectText?: boolean, query?: string, occurrenceIndex?: number) => void;
  scrollToHeading: (headingIndex: number) => void;
  getCursor: () => { offset: number; line: number; column: number };
  restoreSnapshot: (snapshot: Partial<EditorSnapshot>) => void;
};

type Props = {
  tab: DocumentTab;
  preferences: Preferences;
  readOnly: boolean;
  sourceMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  dark: boolean;
  onMarkdownChange: (markdown: string) => void;
  onSnapshot: (snapshot: EditorSnapshot) => void;
  onCursor: (line: number, column: number) => void;
  onEditorReady: (editor: Editor) => void;
  onContextMenu: (event: React.MouseEvent) => void;
  onOpenLink: (url: string) => void;
  onPasteImage: (file: File) => Promise<string | null>;
  resolveAssetUrl?: (absolutePath: string) => string;
};

type PromptState = {
  title: string;
  label?: string;
  initialValue: string;
  allowEmpty?: boolean;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
};

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, Props>(function MarkdownEditor(props, ref) {
  const editorKey = `${props.tab.id}:${props.preferences.smartQuotes ? "smart" : "plain"}`;
  return <MarkdownEditorInner key={editorKey} {...props} ref={ref} />;
});

const MarkdownEditorInner = forwardRef<MarkdownEditorHandle, Props>(function MarkdownEditorInner(
  {
    tab,
    preferences,
    readOnly,
    sourceMode,
    focusMode,
    typewriterMode,
    onMarkdownChange,
    onSnapshot,
    onCursor,
    onEditorReady,
    onContextMenu,
    onOpenLink,
    onPasteImage,
    resolveAssetUrl
  },
  ref
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorInstanceRef = useRef<Editor | null>(null);
  const lastLoadedTab = useRef<string>(tab.id);
  const lastMarkdown = useRef(tab.content);
  const tabRef = useRef(tab);
  const tabPathRef = useRef<string | null>(tab.path);
  const sourceModeRef = useRef(sourceMode);
  const readOnlyRef = useRef(readOnly);
  const preferencesRef = useRef(preferences);
  const onMarkdownChangeRef = useRef(onMarkdownChange);
  const onSnapshotRef = useRef(onSnapshot);
  const onCursorRef = useRef(onCursor);
  const onEditorReadyRef = useRef(onEditorReady);
  const onContextMenuRef = useRef(onContextMenu);
  const onOpenLinkRef = useRef(onOpenLink);
  const onPasteImageRef = useRef(onPasteImage);
  const wysiwygEditedRef = useRef(false);
  const suppressUpdatesRef = useRef(true);
  const [prompt, setPrompt] = useState<PromptState | null>(null);

  tabRef.current = tab;
  tabPathRef.current = tab.path;
  sourceModeRef.current = sourceMode;
  readOnlyRef.current = readOnly;
  preferencesRef.current = preferences;
  onMarkdownChangeRef.current = onMarkdownChange;
  onSnapshotRef.current = onSnapshot;
  onCursorRef.current = onCursor;
  onEditorReadyRef.current = onEditorReady;
  onContextMenuRef.current = onContextMenu;
  onOpenLinkRef.current = onOpenLink;
  onPasteImageRef.current = onPasteImage;

  const extensions = useMemo(
    () =>
      createEditorExtensions({
        smartQuotes: preferences.smartQuotes,
        getDocumentPath: () => tabPathRef.current,
        resolveAssetUrl
      }),
    [preferences.smartQuotes, resolveAssetUrl]
  );

  const editor = useEditor({
    extensions,
    content: tab.content,
    contentType: "markdown",
    editable: !readOnly && !sourceMode,
    editorProps: {
      attributes: {
        class: "markdown-prose",
        spellcheck: preferences.spellCheck ? "true" : "false",
        autocorrect: preferences.smartQuotes ? "on" : "off",
        autocapitalize: "off"
      },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement).closest("a");
        if (anchor instanceof HTMLAnchorElement && anchor.href) {
          event.preventDefault();
          onOpenLinkRef.current(anchor.getAttribute("href") || "");
          return true;
        }
        return false;
      },
      handleKeyDown: (view, event) => {
        if (readOnlyRef.current) return false;
        if (event.isComposing) return false;
        suppressUpdatesRef.current = false;
        if (event.key === "Tab") {
          const { $from } = view.state.selection;
          if ($from.parent.type.name === "codeBlock") {
            event.preventDefault();
            const { from, to } = view.state.selection;
            view.dispatch(view.state.tr.insertText("  ", from, to));
            return true;
          }
        }
        const { $from } = view.state.selection;
        if ($from.parent.type.spec.code || $from.parent.type.name === "codeBlock") {
          return false;
        }
        if (preferencesRef.current.smartQuotes && (event.key === "\"" || event.key === "'")) {
          return false;
        }
        const pairOpen = autoPairOpen(event, preferencesRef.current.autoPair, readOnlyRef.current, sourceModeRef.current);
        const { state } = view;
        const { from, to, empty } = state.selection;
        const pairClose = autoPairClose(event.key);
        if (pairClose) {
          const nextChar = state.doc.textBetween(to, Math.min(state.doc.content.size, to + 1));
          if (empty && nextChar === event.key) {
            event.preventDefault();
            view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from + 1)));
            return true;
          }
        }
        if (!pairOpen) return false;
        if (pairOpen) {
          event.preventDefault();
          if (!empty) {
            const selectedText = state.doc.textBetween(from, to);
            const closed = `${pairOpen}${selectedText}${autoPairMap[pairOpen]}`;
            const transaction = state.tr.insertText(closed, from, to);
            view.dispatch(
              transaction.setSelection(
                TextSelection.create(transaction.doc, from + 1, from + 1 + selectedText.length)
              )
            );
          } else {
            const transaction = state.tr.insertText(`${pairOpen}${autoPairMap[pairOpen]}`, from, to);
            view.dispatch(transaction.setSelection(TextSelection.create(transaction.doc, from + 1)));
          }
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => {
        const items = event.clipboardData?.items;
        if (!items) return false;
        const image = Array.from(items).find((item) => item.type.startsWith("image/"));
        if (!image) return false;
        const file = image.getAsFile();
        if (!file) return false;
        suppressUpdatesRef.current = false;
        event.preventDefault();
        void onPasteImageRef.current(file).then((src) => {
          const activeEditor = editorInstanceRef.current;
          if (!src || !activeEditor || activeEditor.isDestroyed) return;
          activeEditor.chain().focus().setImage({ src, alt: file.name }).run();
        });
        return true;
      }
    },
    onUpdate: ({ editor: updated }) => {
      if (sourceModeRef.current || suppressUpdatesRef.current) return;
      wysiwygEditedRef.current = true;
      const markdown = stableMarkdown(updated.getMarkdown());
      lastMarkdown.current = markdown;
      onMarkdownChangeRef.current(markdown);
      updateSnapshot(updated, onSnapshotRef.current);
    },
    onSelectionUpdate: ({ editor: updated }) => {
      updateSnapshot(updated, onSnapshotRef.current);
      updateCursor(updated, onCursorRef.current);
    },
    onCreate: ({ editor: created }) => {
      editorInstanceRef.current = created;
      suppressUpdatesRef.current = true;
      wysiwygEditedRef.current = false;
      onEditorReadyRef.current(created);
      updateSnapshot(created, onSnapshotRef.current);
    }
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly && !sourceMode);
    editorInstanceRef.current = editor;
  }, [editor, readOnly, sourceMode]);

  useEffect(() => {
    if (!editor) return;
    editor.view.dom.setAttribute("spellcheck", preferences.spellCheck ? "true" : "false");
    editor.view.dom.setAttribute("autocorrect", preferences.smartQuotes ? "on" : "off");
  }, [editor, preferences.spellCheck, preferences.smartQuotes]);

  useEffect(() => {
    if (!editor) return;
    const tabChanged = lastLoadedTab.current !== tab.id;
    if (!tabChanged && sourceMode) return;
    if (!tabChanged && tab.content === lastMarkdown.current) return;
    const preserveScroll = tabChanged
      ? (tab.scrollTop || contentRef.current?.scrollTop || 0)
      : (contentRef.current?.scrollTop || 0);
    suppressUpdatesRef.current = true;
    editor.commands.setContent(tab.content, {
      contentType: "markdown",
      emitUpdate: false
    });
    lastLoadedTab.current = tab.id;
    lastMarkdown.current = tab.content;
    wysiwygEditedRef.current = false;
    if (tabChanged) {
      requestAnimationFrame(() => {
        if (contentRef.current) contentRef.current.scrollTop = preserveScroll;
      });
    }
  }, [editor, tab.id, tab.content, sourceMode]);

  useEffect(() => {
    if (!editor || !typewriterMode) return;
    const onSelection = () => {
      requestAnimationFrame(() => {
        const selection = window.getSelection();
        if (!selection?.rangeCount) return;
        const rect = selection.getRangeAt(0).getBoundingClientRect();
        if (!rect.top) return;
        const host = contentRef.current;
        if (!host) return;
        const hostRect = host.getBoundingClientRect();
        const desiredTop = hostRect.top + hostRect.height * 0.39;
        host.scrollBy({ top: rect.top - desiredTop, behavior: "smooth" });
      });
    };
    editor.on("selectionUpdate", onSelection);
    return () => {
      editor.off("selectionUpdate", onSelection);
    };
  }, [editor, typewriterMode]);

  useEffect(() => {
    if (!editor) return;
    const handler = (event: MouseEvent) => {
      event.preventDefault();
      onContextMenuRef.current(event as unknown as React.MouseEvent);
    };
    editor.view.dom.addEventListener("contextmenu", handler);
    return () => editor.view.dom.removeEventListener("contextmenu", handler);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const host = rootRef.current || editor.view.dom;
    const markUserEdit = () => {
      suppressUpdatesRef.current = false;
    };
    const events = ["pointerdown", "click", "keydown", "beforeinput", "paste", "drop", "compositionstart"];
    for (const eventName of events) {
      host.addEventListener(eventName, markUserEdit, true);
    }
    return () => {
      for (const eventName of events) {
        host.removeEventListener(eventName, markUserEdit, true);
      }
    };
  }, [editor]);

  function openLinkPrompt(activeEditor: Editor) {
    const current = (activeEditor.getAttributes("link").href as string | undefined) || "";
    setPrompt({
      title: "编辑超链接",
      label: "链接地址",
      initialValue: current || "https://",
      allowEmpty: true,
      confirmLabel: "应用",
      onConfirm: (value) => {
        runFormat(activeEditor, "link", value);
      }
    });
  }

  useImperativeHandle(
    ref,
    () => ({
      focus: () => editor?.commands.focus("end"),
      setContentFromMarkdown: (markdown) => {
        if (!editor) return;
        suppressUpdatesRef.current = true;
        editor.commands.setContent(markdown, { contentType: "markdown", emitUpdate: false });
        lastMarkdown.current = markdown;
        lastLoadedTab.current = tabRef.current.id;
        wysiwygEditedRef.current = false;
      },
      getMarkdown: () => getCurrentSource(editor),
      getHTML: () => editor?.getHTML() || "",
      getSource: () => getCurrentSource(editor),
      format: (command) => {
        if (!editor || sourceModeRef.current || readOnlyRef.current) return;
        suppressUpdatesRef.current = false;
        if (command === "link") {
          openLinkPrompt(editor);
          return;
        }
        runFormat(editor, command);
      },
      insertMathBlock: () => {
        if (sourceModeRef.current || readOnlyRef.current) return;
        suppressUpdatesRef.current = false;
        editor?.chain().focus().insertMathBlock().run();
      },
      snapshot: () =>
        editor ? snapshotFor(editor) : {
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          code: false,
          link: false,
          heading: 0,
          blockquote: false,
          codeBlock: false,
          bulletList: false,
          orderedList: false,
          taskList: false,
          canUndo: false,
          canRedo: false
        },
      insertImage: (src, alt = "") => {
        if (sourceModeRef.current || readOnlyRef.current) return;
        suppressUpdatesRef.current = false;
        editor?.chain().focus().setImage({ src, alt }).run();
      },
      insertTable: (rows = 3, columns = 3) => {
        if (sourceModeRef.current || readOnlyRef.current) return;
        suppressUpdatesRef.current = false;
        editor?.chain().focus().insertTable({ rows, cols: columns, withHeaderRow: true }).run();
      },
      scrollToLine: (line, selectText = false, query, occurrenceIndex = 0) => {
        revealLineOrMatch(
          editor,
          contentRef.current,
          textareaRef.current,
          sourceModeRef.current,
          tabRef.current.content,
          line,
          selectText,
          query,
          occurrenceIndex
        );
      },
      scrollToHeading: (headingIndex) => {
        if (!editor) return;
        let currentHeading = 0;
        let position: number | null = null;
        editor.state.doc.descendants((node, nodePosition) => {
          if (position !== null || node.type.name !== "heading") return;
          if (currentHeading === headingIndex) position = nodePosition;
          currentHeading += 1;
        });
        if (position === null) return;
        editor.chain().focus().setTextSelection(position + 1).run();
        scrollPositionToTop(editor, contentRef.current, position, position + 1);
      },
      getCursor: () => {
        if (sourceModeRef.current && textareaRef.current) {
          const textarea = textareaRef.current;
          const position = textarea.selectionStart || 0;
          const lines = textarea.value.slice(0, position).split("\n");
          return {
            offset: position,
            line: lines.length,
            column: (lines.at(-1)?.length || 0) + 1
          };
        }
        if (!editor) return { offset: 0, line: 1, column: 1 };
        const { $from } = editor.state.selection;
        const textBefore = editor.state.doc.textBetween(0, $from.pos, "\n", "\n");
        const lines = textBefore.split("\n");
        return {
          offset: $from.pos,
          line: lines.length || 1,
          column: (lines.at(-1)?.length || 0) + 1
        };
      },
      restoreSnapshot: (snapshot) => {
        if (!editor || sourceModeRef.current || readOnlyRef.current) return;
        suppressUpdatesRef.current = false;
        if (snapshot.heading !== undefined) {
          if (snapshot.heading === 0) editor.chain().focus().setParagraph().run();
          else editor.chain().focus().setHeading({ level: snapshot.heading as 1 | 2 | 3 | 4 | 5 | 6 }).run();
        }
        if (snapshot.blockquote !== undefined) {
          if (snapshot.blockquote) editor.chain().focus().setBlockquote().run();
          else editor.chain().focus().toggleBlockquote().run();
        }
      }
    }),
    [editor]
  );

  if (!editor) return <div className="editor-loading">正在打开文档…</div>;

  return (
    <>
      <div
        ref={rootRef}
        className={`editor-shell ${focusMode ? "focus-mode" : ""} ${typewriterMode ? "typewriter-mode" : ""} ${readOnly ? "read-only" : ""}`}
      >
        <div className="editor-scroll" ref={contentRef}>
          <EditorContent editor={editor} />
          {!sourceMode && !readOnly && (
            <>
              <BlockHandle editor={editor} editorRoot={contentRef.current} />
              <CodeLanguageMenu editor={editor} />
            </>
          )}
        </div>
        {sourceMode && (
          <div className="source-mode-overlay">
            <textarea
              ref={textareaRef}
              aria-label="Markdown 源代码"
              spellCheck={false}
              readOnly={readOnly}
              value={tab.content}
              onChange={(event) => onMarkdownChangeRef.current(event.target.value)}
              onSelect={(event) => {
                const textarea = event.currentTarget;
                const position = textarea.selectionStart || 0;
                const lines = textarea.value.slice(0, position).split("\n");
                onCursorRef.current(lines.length, (lines.at(-1)?.length || 0) + 1);
              }}
            />
          </div>
        )}
      </div>
      {prompt && (
        <TextPromptDialog
          title={prompt.title}
          label={prompt.label}
          initialValue={prompt.initialValue}
          allowEmpty={prompt.allowEmpty}
          confirmLabel={prompt.confirmLabel}
          onCancel={() => setPrompt(null)}
          onConfirm={(value) => {
            const callback = prompt.onConfirm;
            setPrompt(null);
            callback(value);
          }}
        />
      )}
    </>
  );

  function getCurrentSource(activeEditor: Editor | null): string {
    const currentTab = tabRef.current;
    if (sourceModeRef.current) return currentTab.content;
    if (!wysiwygEditedRef.current || !activeEditor) return currentTab.content;
    return stableMarkdown(activeEditor.getMarkdown());
  }
});

const autoPairMap: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "\"": "\"",
  "'": "'",
  "`": "`"
};

const autoPairCloseKeys = new Set([")", "]", "}", "\"", "'", "`"]);

function autoPairOpen(
  event: KeyboardEvent,
  enabled: boolean,
  readOnly: boolean,
  sourceMode: boolean
): string | null {
  if (!enabled || readOnly || sourceMode) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (!(event.key in autoPairMap)) return null;
  return event.key;
}

function autoPairClose(key: string): boolean {
  return autoPairCloseKeys.has(key);
}

function stableMarkdown(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  if (!normalized) return "";
  return normalized.endsWith("\n") ? normalized : `${normalized}\n`;
}

function snapshotFor(editor: Editor): EditorSnapshot {
  return {
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    underline: editor.isActive("underline"),
    strike: editor.isActive("strike"),
    code: editor.isActive("code"),
    link: editor.isActive("link"),
    heading: ([1, 2, 3, 4, 5, 6] as const).find((level) => editor.isActive("heading", { level })) || 0,
    blockquote: editor.isActive("blockquote"),
    codeBlock: editor.isActive("codeBlock"),
    bulletList: editor.isActive("bulletList"),
    orderedList: editor.isActive("orderedList"),
    taskList: editor.isActive("taskList"),
    canUndo: editor.can().undo(),
    canRedo: editor.can().redo()
  };
}

function updateSnapshot(editor: Editor, callback: (snapshot: EditorSnapshot) => void) {
  callback(snapshotFor(editor));
}

function updateCursor(editor: Editor, callback: (line: number, column: number) => void) {
  const { $from } = editor.state.selection;
  const textBefore = editor.state.doc.textBetween(0, $from.pos, "\n", "\n");
  const lines = textBefore.split("\n");
  callback(lines.length || 1, (lines.at(-1)?.length || 0) + 1);
}

export function runFormat(
  editor: Editor,
  command: FormatCommand,
  promptForLink?: string | null
) {
  const chain = editor.chain().focus();
  switch (command) {
    case "bold":
      chain.toggleBold().run();
      break;
    case "italic":
      chain.toggleItalic().run();
      break;
    case "underline":
      chain.toggleUnderline().run();
      break;
    case "strike":
      chain.toggleStrike().run();
      break;
    case "code":
      chain.toggleCode().run();
      break;
    case "highlight":
      chain.toggleHighlight().run();
      break;
    case "link": {
      if (promptForLink === undefined || promptForLink === null) break;
      const value = promptForLink.trim();
      if (!value) chain.extendMarkRange("link").unsetLink().run();
      else chain.extendMarkRange("link").setLink({ href: value }).run();
      break;
    }
    case "heading1":
    case "heading2":
    case "heading3":
    case "heading4":
    case "heading5":
    case "heading6":
      chain.setHeading({ level: Number(command.at(-1)) as 1 | 2 | 3 | 4 | 5 | 6 }).run();
      break;
    case "paragraph":
      chain.setParagraph().run();
      break;
    case "blockquote":
      chain.toggleBlockquote().run();
      break;
    case "codeBlock":
      chain.toggleCodeBlock().run();
      break;
    case "bulletList":
      chain.toggleBulletList().run();
      break;
    case "orderedList":
      chain.toggleOrderedList().run();
      break;
    case "taskList":
      chain.toggleTaskList().run();
      break;
    case "horizontalRule":
      chain.setHorizontalRule().run();
      break;
    case "clearFormat":
      chain.unsetAllMarks().clearNodes().run();
      break;
  }
}

type SearchableText = {
  text: string;
  positions: number[];
};

function collectSearchableText(doc: Editor["state"]["doc"]): SearchableText {
  let text = "";
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    node.forEach((child, offset) => {
      if (!child.isText || !child.text) return;
      for (let index = 0; index < child.text.length; index += 1) {
        text += child.text[index];
        positions.push(pos + 1 + offset + index);
      }
    });
    text += "\n";
    positions.push(-1);
    return false;
  });
  return { text, positions };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findRenderedMatch(
  editor: Editor | null,
  query: string,
  occurrenceIndex = 0
): { from: number; to: number } | null {
  if (!editor || !query) return null;
  const { text, positions } = collectSearchableText(editor.state.doc);
  const pattern = new RegExp(escapeRegExp(query), "gi");
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    if (count === occurrenceIndex) {
      const from = positions[match.index];
      const last = positions[match.index + match[0].length - 1];
      if (from === undefined || last === undefined || from < 0 || last < 0) return null;
      return { from, to: last + 1 };
    }
    count += 1;
  }
  return null;
}

function selectAndScroll(
  editor: Editor,
  root: HTMLElement | null,
  from: number,
  to: number,
  selectText: boolean
) {
  if (selectText) editor.chain().focus().setTextSelection({ from, to }).run();
  else editor.commands.focus(from);
  editor.view.dispatch(editor.state.tr.scrollIntoView());
  if (!root) return;
  requestAnimationFrame(() => {
    if (!root) return;
    const coords = editor.view.coordsAtPos(from);
    const hostRect = root.getBoundingClientRect();
    root.scrollBy({
      top: coords.top - hostRect.top - 80,
      behavior: "smooth"
    });
  });
}

function revealSource(
  textarea: HTMLTextAreaElement | null,
  source: string,
  line: number,
  query: string | undefined,
  occurrenceIndex: number
) {
  if (!textarea) return;
  let start = 0;
  let end = 0;
  const matches = query ? findSourceMatches(source, query) : [];
  if (matches.length) {
    const target = matches[Math.min(Math.max(occurrenceIndex, 0), matches.length - 1)];
    start = target.offset;
    end = start + target.length;
  } else {
    const lines = source.split("\n");
    const targetLine = Math.max(1, Math.min(line, lines.length));
    for (let index = 0; index < targetLine - 1; index += 1) start += lines[index].length + 1;
    end = start + lines[targetLine - 1].length;
  }
  textarea.focus();
  textarea.setSelectionRange(start, end);
  const lineIndex = source.slice(0, start).split("\n").length - 1;
  const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 22;
  textarea.scrollTop = Math.max(0, lineIndex * lineHeight - textarea.clientHeight * 0.3);
}

function revealLineOrMatch(
  editor: Editor | null,
  root: HTMLElement | null,
  textarea: HTMLTextAreaElement | null,
  sourceMode: boolean,
  source: string,
  line: number,
  selectText: boolean,
  query: string | undefined,
  occurrenceIndex: number
) {
  if (!editor) return;
  if (sourceMode) {
    revealSource(textarea, source, line, query, occurrenceIndex);
    return;
  }
  if (query) {
    const match = findRenderedMatch(editor, query, occurrenceIndex);
    if (match) {
      selectAndScroll(editor, root, match.from, match.to, true);
      return;
    }
  }
  const markdown = editor.getMarkdown();
  const lines = markdown.split("\n");
  const targetLine = Math.max(1, Math.min(line, lines.length));
  const exactLine = lines[targetLine - 1] || "";
  const text = exactLine
    .replace(/^(#{1,6})\s+/, "")
    .replace(/[ \t]+#+[ \t]*$/, "")
    .slice(0, 80);
  if (text) {
    const match = findRenderedMatch(editor, text, 0);
    if (match) {
      selectAndScroll(editor, root, match.from, match.to, selectText);
      return;
    }
  }
  const ratio = lines.length > 1 ? (targetLine - 1) / (lines.length - 1) : 0;
  if (root) {
    root.scrollTop = (root.scrollHeight - root.clientHeight) * ratio;
  }
}

function scrollPositionToTop(
  editor: Editor,
  root: HTMLElement | null,
  nodePosition: number,
  cursorPosition: number
) {
  if (!root) return;
  const node = editor.view.nodeDOM(nodePosition);
  const target = node instanceof HTMLElement ? node : editor.view.coordsAtPos(cursorPosition);
  const targetTop = typeof target === "number"
    ? target
    : "top" in target
      ? target.top
      : target.getBoundingClientRect().top;
  const rootTop = root.getBoundingClientRect().top;
  root.scrollTo({ top: root.scrollTop + targetTop - rootTop - 40, behavior: "auto" });
}
