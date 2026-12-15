import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import type { FormatCommand } from "../../../../src/commands";
import {
  MarkdownEditor,
  type MarkdownEditorHandle
} from "../../../../src/editor/MarkdownEditor";
import {
  documentHtml,
  readingMinutes,
  renderMarkdownDocumentAsync,
  wordCount
} from "../../../../src/lib/markdown";
import { findSourceMatches } from "../../../../src/lib/search";
import type {
  DocumentTab,
  EditorSnapshot,
  Preferences
} from "../../../../src/types";
import {
  detectNativePlatform,
  installNativeReceiver,
  messageFor,
  requestHost,
  resolveNativeAssetUrl,
  sendToHost,
  type NativeDocumentPayload,
  type NativeHostMessage,
  type NativePreferences
} from "./bridge";
import {
  dataUrlToBase64,
  extensionForMimeType,
  extractOutline,
  fileNameFromPath,
  localPathFromAssetSource,
  normalizeLoadedMarkdown,
  normalizeNativeTheme,
  pastedImageName,
  replaceMarkdown
} from "./document-model";

const defaultNativePreferences: NativePreferences = {
  theme: "Github",
  fontSize: 16,
  contentWidth: 860,
  autoPair: true,
  smartQuotes: false,
  spellCheck: true,
  sourceMode: false,
  focusMode: false
};

const nativePlatform = detectNativePlatform();
const resolveAssetUrl = (absolutePath: string) =>
  resolveNativeAssetUrl(nativePlatform, absolutePath);

function normalizePreferences(
  preferences: Partial<NativePreferences> | undefined
): NativePreferences {
  return {
    theme: normalizeNativeTheme(preferences?.theme),
    fontSize: clamp(preferences?.fontSize ?? defaultNativePreferences.fontSize, 11, 34),
    contentWidth: clamp(
      preferences?.contentWidth ?? defaultNativePreferences.contentWidth,
      480,
      1400
    ),
    autoPair: preferences?.autoPair ?? defaultNativePreferences.autoPair,
    smartQuotes: preferences?.smartQuotes ?? defaultNativePreferences.smartQuotes,
    spellCheck: preferences?.spellCheck ?? defaultNativePreferences.spellCheck,
    sourceMode: preferences?.sourceMode ?? defaultNativePreferences.sourceMode,
    focusMode: preferences?.focusMode ?? defaultNativePreferences.focusMode
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.min(maximum, Math.max(minimum, value));
}

export function NativeDocument() {
  const rootRef = useRef<HTMLDivElement>(null);
  const editorHandleRef = useRef<MarkdownEditorHandle>(null);
  const editorRef = useRef<Editor | null>(null);
  const documentRef = useRef<NativeDocumentPayload | null>(null);
  const markdownRef = useRef("");
  const preferencesRef = useRef<NativePreferences>(defaultNativePreferences);
  const sourceModeRef = useRef(false);
  const readOnlyRef = useRef(false);
  const cursorRef = useRef({ line: 1, column: 1 });
  const lastEmittedMarkdownRef = useRef("");
  const lastSelectionRef = useRef("");
  const receiveRef = useRef<(message: NativeHostMessage) => void | Promise<void>>(
    () => undefined
  );
  const [documentPayload, setDocumentPayload] = useState<NativeDocumentPayload | null>(
    null
  );
  const [markdown, setMarkdown] = useState("");
  const [preferences, setPreferences] = useState<NativePreferences>(
    defaultNativePreferences
  );
  const [sourceMode, setSourceModeState] = useState(false);
  const [readOnly, setReadOnlyState] = useState(false);

  const dark = preferences.theme === "Night";
  const activeTab = useMemo<DocumentTab | null>(() => {
    if (!documentPayload) return null;
    return {
      id: documentPayload.id,
      path: documentPayload.path,
      name: fileNameFromPath(documentPayload.path),
      content: markdown,
      savedContent: markdown,
      cursorOffset: 0,
      scrollTop: 0,
      isNew: !documentPayload.path
    };
  }, [documentPayload, markdown]);

  const editorPreferences = useMemo<Preferences>(
    () => ({
      autoSave: false,
      autoPair: preferences.autoPair,
      smartQuotes: preferences.smartQuotes,
      spellCheck: preferences.spellCheck,
      restoreSession: false,
      fontSize: preferences.fontSize,
      contentWidth: preferences.contentWidth,
      theme: preferences.theme,
      followSystem: false,
      sidebarView: "outline",
      showSidebar: false
    }),
    [preferences]
  );

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme.toLowerCase();
    document.documentElement.dataset.dark = dark ? "true" : "false";
    document.documentElement.style.setProperty(
      "--editor-font-size",
      `${preferences.fontSize}px`
    );
    document.documentElement.style.setProperty(
      "--content-width",
      `${preferences.contentWidth}px`
    );
  }, [dark, preferences]);

  function emitOutline(documentId: string, source: string) {
    sendToHost({
      type: "outlineChanged",
      documentId,
      outline: extractOutline(source)
    });
  }

  function emitCursor(documentId: string, source: string) {
    const words = wordCount(source);
    const { line, column } = cursorRef.current;
    sendToHost({
      type: "cursorChanged",
      documentId,
      line,
      column,
      words,
      readingMinutes: readingMinutes(words)
    });
  }

  function emitDocumentChanged(documentId: string, source: string) {
    sendToHost({
      type: "documentChanged",
      documentId,
      markdown: source
    });
  }

  function emitSelection() {
    const current = documentRef.current;
    if (!current) return;
    const selected = window.getSelection()?.toString().trim() || "";
    const linkHref = (editorRef.current?.getAttributes("link").href as string | undefined) || null;
    const key = `${selected.length > 0}:${linkHref || ""}`;
    if (key === lastSelectionRef.current) return;
    lastSelectionRef.current = key;
    sendToHost({
      type: "selectionChanged",
      documentId: current.id,
      hasSelection: selected.length > 0,
      linkHref
    });
  }

  function handleOpenDocument(nextDocument: NativeDocumentPayload) {
    const source = normalizeLoadedMarkdown(nextDocument.markdown || "");
    const normalizedPreferences = normalizePreferences(nextDocument.preferences);
    const normalizedDocument: NativeDocumentPayload = {
      ...nextDocument,
      markdown: source,
      preferences: normalizedPreferences
    };
    const nextSourceMode = Boolean(normalizedPreferences.sourceMode);
    documentRef.current = normalizedDocument;
    markdownRef.current = source;
    preferencesRef.current = normalizedPreferences;
    sourceModeRef.current = nextSourceMode;
    readOnlyRef.current = nextDocument.readOnly;
    cursorRef.current = { line: 1, column: 1 };
    lastEmittedMarkdownRef.current = source;
    lastSelectionRef.current = "";
    setDocumentPayload(normalizedDocument);
    setMarkdown(source);
    setPreferences(normalizedPreferences);
    setSourceModeState(nextSourceMode);
    setReadOnlyState(nextDocument.readOnly);
    emitOutline(nextDocument.id, source);
    emitCursor(nextDocument.id, source);
  }

  function handlePreferencesUpdate(nextPreferences: Partial<NativePreferences>) {
    const merged = normalizePreferences({
      ...preferencesRef.current,
      ...nextPreferences
    });
    preferencesRef.current = merged;
    setPreferences(merged);
    sourceModeRef.current = Boolean(merged.sourceMode);
    setSourceModeState(Boolean(merged.sourceMode));
  }

  function applySourceMode(nextSourceMode: boolean) {
    sourceModeRef.current = nextSourceMode;
    const nextPreferences = {
      ...preferencesRef.current,
      sourceMode: nextSourceMode
    };
    preferencesRef.current = nextPreferences;
    setSourceModeState(nextSourceMode);
    setPreferences(nextPreferences);
  }

  function handleMarkdownChange(nextMarkdown: string) {
    const current = documentRef.current;
    if (!current) return;
    markdownRef.current = nextMarkdown;
    setMarkdown(nextMarkdown);
    if (nextMarkdown === lastEmittedMarkdownRef.current) return;
    lastEmittedMarkdownRef.current = nextMarkdown;
    emitDocumentChanged(current.id, nextMarkdown);
    emitOutline(current.id, nextMarkdown);
  }

  function handleCursor(line: number, column: number) {
    cursorRef.current = { line, column };
    const current = documentRef.current;
    if (current) emitCursor(current.id, markdownRef.current);
  }

  function handleSnapshot(_snapshot: EditorSnapshot) {
    emitSelection();
  }

  function handleEditorReady(editor: Editor) {
    editorRef.current = editor;
  }

  function handleContextMenu(event: React.MouseEvent) {
    const current = documentRef.current;
    if (!current) return;
    event.preventDefault();
    const target = event.target instanceof Element ? event.target : null;
    const linkHref = target?.closest("a")?.getAttribute("href") || null;
    const selected = window.getSelection()?.toString().trim() || "";
    sendToHost({
      type: "contextMenu",
      documentId: current.id,
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
      hasSelection: selected.length > 0,
      linkHref
    });
  }

  function handleOpenLink(url: string) {
    sendToHost({ type: "linkClicked", url });
  }

  async function handlePasteImage(file: File): Promise<string | null> {
    const current = documentRef.current;
    if (!current) return null;
    try {
      const extension = extensionForMimeType(file.type);
      const { name, extension: namedExtension } = pastedImageName(file.name, file.type);
      const base64 = dataUrlToBase64(await fileToDataUrl(file));
      const saved = await requestHost<{ path: string; relativePath: string }>(
        "saveImage",
        {
          documentId: current.id,
          documentPath: current.path,
          name,
          extension: namedExtension || extension,
          base64
        }
      );
      return current.path ? saved.relativePath : saved.path;
    } catch (error) {
      sendToHost({
        type: "error",
        message: `无法保存粘贴的图片：${messageFor(error)}`
      });
      return null;
    }
  }

  function runFind(query: string, requestedIndex = 0) {
    const matches = findSourceMatches(markdownRef.current, query);
    if (!matches.length) {
      sendToHost({
        type: "findResult",
        query,
        count: 0,
        occurrenceIndex: -1
      });
      return;
    }
    const index = ((Math.trunc(requestedIndex) % matches.length) + matches.length) % matches.length;
    const match = matches[index];
    editorHandleRef.current?.scrollToLine(match.line, true, query, index);
    sendToHost({
      type: "findResult",
      query,
      count: matches.length,
      occurrenceIndex: index
    });
  }

  function runReplace(
    query: string,
    replacement: string,
    occurrenceIndex = 0,
    all = false
  ) {
    if (!query) {
      sendToHost({ type: "findResult", query, count: 0, occurrenceIndex: -1 });
      return;
    }
    const result = replaceMarkdown(
      markdownRef.current,
      query,
      replacement,
      occurrenceIndex,
      all
    );
    if (!result.replaced) {
      sendToHost({
        type: "findResult",
        query,
        count: result.count,
        occurrenceIndex: -1
      });
      return;
    }
    markdownRef.current = result.markdown;
    lastEmittedMarkdownRef.current = result.markdown;
    setMarkdown(result.markdown);
    editorHandleRef.current?.setContentFromMarkdown(result.markdown);
    const current = documentRef.current;
    if (current) {
      emitDocumentChanged(current.id, result.markdown);
      emitOutline(current.id, result.markdown);
      emitCursor(current.id, result.markdown);
    }
    if (all) {
      const remaining = findSourceMatches(result.markdown, query).length;
      sendToHost({
        type: "findResult",
        query,
        count: remaining,
        occurrenceIndex: -1
      });
    } else {
      runFind(query, result.occurrenceIndex);
    }
  }

  async function requestExportHtml(requestId: string) {
    const current = documentRef.current;
    try {
      if (!current) throw new Error("当前没有可导出的文档");
      const currentPreferences = preferencesRef.current;
      const source = markdownRef.current;
      const documentDark = currentPreferences.theme === "Night";
      const rendered = await renderMarkdownDocumentAsync(source, documentDark);
      const container = document.createElement("div");
      container.innerHTML = rendered;
      const images = Array.from(container.querySelectorAll<HTMLImageElement>("img"));
      for (const image of images) {
        const src = image.getAttribute("src") || "";
        const localPath = localPathFromAssetSource(src, current.path);
        if (!localPath) continue;
        try {
          const response = await requestHost<{ dataUrl: string }>("readFileDataUrl", {
            path: localPath
          });
          if (response.dataUrl) image.setAttribute("src", response.dataUrl);
        } catch {
          // Keep the original image source when an optional local asset is unavailable.
        }
      }
      const html = documentHtml(
        fileNameFromPath(current.path),
        container.innerHTML,
        currentPreferences.theme,
        currentPreferences.contentWidth,
        currentPreferences.fontSize
      );
      sendToHost({
        type: "exportReady",
        requestId,
        ok: true,
        html,
        error: null
      });
    } catch (error) {
      sendToHost({
        type: "exportReady",
        requestId,
        ok: false,
        html: null,
        error: messageFor(error)
      });
    }
  }

  async function preparePrint(requestId: string) {
    try {
      rootRef.current?.classList.add("print-document");
      if (sourceModeRef.current) {
        editorHandleRef.current?.setContentFromMarkdown(markdownRef.current);
      }
      await afterNextPaint();
      sendToHost({
        type: "printReady",
        requestId,
        ok: true,
        error: null
      });
    } catch (error) {
      rootRef.current?.classList.remove("print-document");
      sendToHost({
        type: "printReady",
        requestId,
        ok: false,
        error: messageFor(error)
      });
    }
  }

  function prepareEditorForPrint() {
    rootRef.current?.classList.add("print-document");
    if (sourceModeRef.current) {
      editorHandleRef.current?.setContentFromMarkdown(markdownRef.current);
    }
  }

  function runUndoOrRedo(direction: "undo" | "redo") {
    if (sourceModeRef.current) {
      const textarea = document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Markdown 源代码"]'
      );
      textarea?.focus();
      document.execCommand(direction);
      return;
    }
    const editor = editorRef.current;
    if (!editor) return;
    const chain = editor.chain().focus();
    if (direction === "undo") chain.undo().run();
    else chain.redo().run();
  }

  receiveRef.current = async (message: NativeHostMessage) => {
    switch (message.type) {
      case "openDocument":
        handleOpenDocument(message.document);
        break;
      case "setPreferences":
        handlePreferencesUpdate(message.preferences);
        break;
      case "setSourceMode":
        applySourceMode(message.sourceMode);
        break;
      case "setReadOnly":
        readOnlyRef.current = message.readOnly;
        setReadOnlyState(message.readOnly);
        break;
      case "focus":
        editorHandleRef.current?.focus();
        break;
      case "format":
        editorHandleRef.current?.format(message.command as FormatCommand);
        break;
      case "undo":
        runUndoOrRedo("undo");
        break;
      case "redo":
        runUndoOrRedo("redo");
        break;
      case "insertMathBlock":
        editorHandleRef.current?.insertMathBlock();
        break;
      case "insertImage":
        editorHandleRef.current?.insertImage(message.src, message.alt ?? "");
        break;
      case "insertTable":
        editorHandleRef.current?.insertTable(message.rows ?? 3, message.columns ?? 3);
        break;
      case "scrollToHeading":
        editorHandleRef.current?.scrollToHeading(message.headingIndex);
        break;
      case "find":
        runFind(message.query, message.occurrenceIndex ?? 0);
        break;
      case "replace":
        runReplace(
          message.query,
          message.replacement,
          message.occurrenceIndex ?? 0,
          message.all ?? false
        );
        break;
      case "requestExportHtml":
        await requestExportHtml(message.requestId);
        break;
      case "preparePrint":
        await preparePrint(message.requestId);
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    const onBeforePrint = () => prepareEditorForPrint();
    const onAfterPrint = () => rootRef.current?.classList.remove("print-document");
    window.addEventListener("beforeprint", onBeforePrint);
    window.addEventListener("afterprint", onAfterPrint);
    const dispose = installNativeReceiver((message) => receiveRef.current(message));
    sendToHost({ type: "ready", protocolVersion: 1 });
    return () => {
      dispose();
      window.removeEventListener("beforeprint", onBeforePrint);
      window.removeEventListener("afterprint", onAfterPrint);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="native-document"
      data-source-mode={sourceMode ? "true" : "false"}
    >
      {activeTab ? (
        <MarkdownEditor
          ref={editorHandleRef}
          tab={activeTab}
          preferences={editorPreferences}
          readOnly={readOnly}
          sourceMode={sourceMode}
          focusMode={Boolean(preferences.focusMode)}
          typewriterMode={false}
          dark={dark}
          onMarkdownChange={handleMarkdownChange}
          onSnapshot={handleSnapshot}
          onCursor={handleCursor}
          onEditorReady={handleEditorReady}
          onContextMenu={handleContextMenu}
          onOpenLink={handleOpenLink}
          onPasteImage={handlePasteImage}
          resolveAssetUrl={resolveAssetUrl}
        />
      ) : (
        <div className="native-document-empty">正在等待文档…</div>
      )}
    </div>
  );
}

function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => requestAnimationFrame(finish));
    }
    setTimeout(finish, 80);
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error("Unable to read image"));
    reader.readAsDataURL(file);
  });
}
