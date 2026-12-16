import type { FormatCommand } from "../../../../src/commands";
import type { OutlineItem, ThemeName } from "../../../../src/types";

export type NativePlatform = "macos" | "windows";

export type NativePreferences = {
  theme: ThemeName;
  fontSize: number;
  contentWidth: number;
  autoPair: boolean;
  smartQuotes: boolean;
  spellCheck: boolean;
  sourceMode?: boolean;
  focusMode?: boolean;
};

export type NativeDocumentPayload = {
  id: string;
  path: string | null;
  markdown: string;
  readOnly: boolean;
  preferences: NativePreferences;
};

export type NativeHostMessage =
  | { type: "openDocument"; document: NativeDocumentPayload }
  | { type: "setPreferences"; preferences: Partial<NativePreferences> }
  | { type: "setSourceMode"; sourceMode: boolean }
  | { type: "setReadOnly"; readOnly: boolean }
  | { type: "focus" }
  | { type: "format"; command: FormatCommand }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "insertMathBlock" }
  | { type: "insertImage"; src: string; alt?: string }
  | { type: "insertTable"; rows?: number; columns?: number }
  | { type: "scrollToHeading"; headingIndex: number }
  | { type: "find"; query: string; occurrenceIndex?: number }
  | {
      type: "replace";
      query: string;
      replacement: string;
      occurrenceIndex?: number;
      all?: boolean;
    }
  | { type: "requestExportHtml"; requestId: string }
  | { type: "preparePrint"; requestId: string }
  | { type: "response"; requestId: string; ok: boolean; value?: unknown; error?: string };

export type RendererToHostMessage =
  | { type: "ready"; protocolVersion: 1 }
  | { type: "documentChanged"; documentId: string; markdown: string }
  | {
      type: "cursorChanged";
      documentId: string;
      line: number;
      column: number;
      words: number;
      readingMinutes: number;
    }
  | { type: "outlineChanged"; documentId: string; outline: OutlineItem[] }
  | {
      type: "selectionChanged";
      documentId: string;
      hasSelection: boolean;
      linkHref: string | null;
    }
  | { type: "linkClicked"; url: string }
  | {
      type: "contextMenu";
      documentId: string;
      x: number;
      y: number;
      hasSelection: boolean;
      linkHref: string | null;
    }
  | { type: "findResult"; query: string; count: number; occurrenceIndex: number }
  | {
      type: "exportReady";
      requestId: string;
      ok: boolean;
      html: string | null;
      error: string | null;
    }
  | {
      type: "printReady";
      requestId: string;
      ok: boolean;
      error: string | null;
    }
  | {
      type: "request";
      requestId: string;
      method: "saveImage" | "readFileDataUrl";
      params: Record<string, unknown>;
    }
  | { type: "error"; message: string };

export type RendererRequestMessage = Extract<
  RendererToHostMessage,
  { type: "request" }
>;

type HostWindow = Window & {
  InkfinchNative?: {
    receive: (message: NativeHostMessage | string) => void;
  };
  webkit?: {
    messageHandlers?: {
      inkfinch?: {
        postMessage: (message: RendererToHostMessage) => void;
      };
    };
  };
  chrome?: {
    webview?: {
      postMessage: (message: RendererToHostMessage) => void;
    };
  };
};

type HostResponseMessage = Extract<NativeHostMessage, { type: "response" }>;
type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

let activeHandler: ((message: NativeHostMessage) => void | Promise<void>) | null = null;
const queuedMessages: NativeHostMessage[] = [];
const pendingRequests = new Map<string, PendingRequest>();

export function detectNativePlatform(): NativePlatform {
  if (typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent)) {
    return "windows";
  }
  return "macos";
}

export function sendToHost(message: RendererToHostMessage): boolean {
  if (typeof window === "undefined") return false;
  const hostWindow = window as HostWindow;
  const webkitHandler = hostWindow.webkit?.messageHandlers?.inkfinch;
  if (webkitHandler) {
    webkitHandler.postMessage(message);
    return true;
  }
  if (hostWindow.chrome?.webview) {
    hostWindow.chrome.webview.postMessage(message);
    return true;
  }
  return false;
}

export function settleHostRequest(message: HostResponseMessage): boolean {
  const pending = pendingRequests.get(message.requestId);
  if (!pending) return false;
  pendingRequests.delete(message.requestId);
  clearTimeout(pending.timer);
  if (message.ok) pending.resolve(message.value);
  else pending.reject(new Error(message.error || "Native host request failed"));
  return true;
}

function dispatchIncoming(raw: NativeHostMessage | string): void {
  let message: NativeHostMessage;
  try {
    message = typeof raw === "string" ? (JSON.parse(raw) as NativeHostMessage) : raw;
  } catch (error) {
    sendToHost({
      type: "error",
      message: `无法解析原生宿主消息：${messageFor(error)}`
    });
    return;
  }
  if (message.type === "response") {
    settleHostRequest(message);
    return;
  }
  if (activeHandler) {
    void Promise.resolve(activeHandler(message)).catch((error) => {
      sendToHost({ type: "error", message: messageFor(error) });
    });
    return;
  }
  queuedMessages.push(message);
}

export function installNativeReceiver(
  handler: (message: NativeHostMessage) => void | Promise<void>
): () => void {
  activeHandler = handler;
  if (typeof window === "undefined") return () => undefined;
  ensureGlobalReceiver();
  const queued = queuedMessages.splice(0);
  for (const message of queued) {
    void Promise.resolve(handler(message)).catch((error) => {
      sendToHost({ type: "error", message: messageFor(error) });
    });
  }
  return () => {
    if (activeHandler === handler) activeHandler = null;
  };
}

export function requestHost<T>(
  method: "saveImage" | "readFileDataUrl",
  params: Record<string, unknown>,
  timeoutMs = 15_000
): Promise<T> {
  const requestId = createRequestId();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error(`Native host request timed out: ${method}`));
    }, timeoutMs);
    pendingRequests.set(requestId, {
      resolve: (value) => resolve(value as T),
      reject,
      timer
    });
    let sent = false;
    try {
      sent = sendToHost({
        type: "request",
        requestId,
        method,
        params
      });
    } catch (error) {
      clearTimeout(timer);
      pendingRequests.delete(requestId);
      reject(error instanceof Error ? error : new Error(messageFor(error)));
      return;
    }
    if (!sent) {
      clearTimeout(timer);
      pendingRequests.delete(requestId);
      reject(new Error("Native host bridge is unavailable"));
    }
  });
}

export function resolveNativeAssetUrl(platform: NativePlatform, absolutePath: string): string {
  const encoded = encodeURIComponent(absolutePath);
  return platform === "windows"
    ? `https://inkfinch-asset.local/file?path=${encoded}`
    : `inkfinch-asset://local/?path=${encoded}`;
}

export function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function _resetNativeBridgeForTests(): void {
  activeHandler = null;
  queuedMessages.splice(0);
  for (const pending of pendingRequests.values()) clearTimeout(pending.timer);
  pendingRequests.clear();
}

function ensureGlobalReceiver(): void {
  if (typeof window === "undefined") return;
  const hostWindow = window as HostWindow;
  if (hostWindow.InkfinchNative?.receive !== dispatchIncoming) {
    hostWindow.InkfinchNative = { receive: dispatchIncoming };
  }
}

ensureGlobalReceiver();
