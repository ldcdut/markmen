import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import cases from "../../native/shared/fixtures/core-cases.json";
import {
  _resetNativeBridgeForTests,
  detectNativePlatform,
  installNativeReceiver,
  requestHost,
  resolveNativeAssetUrl,
  sendToHost,
  settleHostRequest,
  type RendererRequestMessage,
  type RendererToHostMessage
} from "../../native/shared/editor/src/bridge";
import {
  extractOutline,
  localPathFromAssetSource,
  pastedImageName,
  replaceMarkdown,
  resolveNativeTheme
} from "../../native/shared/editor/src/document-model";
import { wordCount } from "../../src/lib/markdown";
import { findSourceMatches } from "../../src/lib/search";

describe("native renderer shared fixtures", () => {
  it("matches outline fixtures including fenced blocks and closing hashes", () => {
    for (const fixture of cases.outline) {
      expect(
        extractOutline(fixture.markdown).map(({ line, headingIndex, level, text }) => ({
          line,
          headingIndex,
          level,
          text
        }))
      ).toEqual(fixture.expected);
    }
  });

  it("matches literal, case-insensitive search fixtures", () => {
    for (const fixture of cases.search) {
      expect(
        findSourceMatches(fixture.source, fixture.query).map(
          ({ line, column, length, offset }) => ({ line, column, length, offset })
        )
      ).toEqual(fixture.expected);
    }
  });

  it("matches word count and theme fixtures", () => {
    for (const fixture of cases.wordCount) {
      expect(wordCount(fixture.markdown)).toBe(fixture.expected);
    }
    for (const fixture of cases.themes) {
      expect(
        resolveNativeTheme(fixture.theme, fixture.followSystem, fixture.systemDark)
      ).toBe(fixture.expected);
    }
  });

  it("resolves and decodes local image paths on both hosts", () => {
    for (const fixture of cases.assets) {
      expect(localPathFromAssetSource(fixture.src, fixture.documentPath)).toBe(
        fixture.expected
      );
    }
    const macPath = "/tmp/docs/assets/a b.png";
    const macUrl = resolveNativeAssetUrl("macos", macPath);
    const windowsUrl = resolveNativeAssetUrl("windows", "C:\\Users\\demo\\a.png");
    expect(macUrl.startsWith("inkfinch-asset://local/?path=")).toBe(true);
    expect(windowsUrl.startsWith("https://inkfinch-asset.local/file?path=")).toBe(true);
    expect(localPathFromAssetSource(macUrl, null)).toBe(macPath);
    expect(localPathFromAssetSource(windowsUrl, null)).toBe("C:\\Users\\demo\\a.png");
  });

  it("replaces literal matches without interpreting replacement groups", () => {
    const single = replaceMarkdown("alpha alpha", "alpha", "$&", 1, false);
    expect(single).toMatchObject({
      markdown: "alpha $&",
      count: 1,
      occurrenceIndex: 1,
      replaced: true
    });
    const all = replaceMarkdown("a.b A.B", ".", "$$", 0, true);
    expect(all).toMatchObject({
      markdown: "a$$b A$$B",
      count: 2,
      replaced: true
    });
  });

  it("builds safe default pasted image names", () => {
    expect(pastedImageName("photo.jpeg", "image/jpeg")).toEqual({
      name: "photo.jpeg",
      extension: "jpeg"
    });
    expect(pastedImageName("", "image/svg+xml")).toEqual({
      name: expect.stringMatching(/^image-[a-z0-9]+\.svg$/),
      extension: "svg"
    });
  });
});

describe("native bridge fallback", () => {
  it("uses macOS as the default non-Windows platform", () => {
    expect(detectNativePlatform()).toBe("macos");
  });

  it("reports an unavailable host instead of throwing", () => {
    expect(sendToHost({ type: "ready", protocolVersion: 1 })).toBe(false);
  });
});

describe("native bridge transport", () => {
  afterEach(() => {
    _resetNativeBridgeForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function installMockHost(channel: "webkit" | "chrome") {
    const messages: RendererToHostMessage[] = [];
    const postMessage = vi.fn((message: RendererToHostMessage) => {
      messages.push(message);
    });
    const windowMock: Record<string, unknown> =
      channel === "webkit"
        ? { webkit: { messageHandlers: { inkfinch: { postMessage } } } }
        : { chrome: { webview: { postMessage } } };
    vi.stubGlobal("window", windowMock);
    const dispose = installNativeReceiver(() => undefined);
    return { windowMock, messages, postMessage, dispose };
  }

  function requestMessage(
    messages: RendererToHostMessage[],
    index = 0
  ): RendererRequestMessage {
    const message = messages[index];
    if (!message || message.type !== "request") {
      throw new Error(`Expected request message at index ${index}`);
    }
    return message;
  }

  it("resolves requests through the macOS WebKit channel", async () => {
    const host = installMockHost("webkit");
    const request = requestHost<{ dataUrl: string }>("readFileDataUrl", {
      path: "/tmp/a.png"
    });
    expect(host.messages).toHaveLength(1);
    const message = requestMessage(host.messages);
    expect(message).toMatchObject({
      type: "request",
      method: "readFileDataUrl",
      params: { path: "/tmp/a.png" }
    });
    const inkfinch = host.windowMock.InkfinchNative as {
      receive: (value: unknown) => void;
    };
    inkfinch.receive({
      type: "response",
      requestId: message.requestId,
      ok: true,
      value: { dataUrl: "data:image/png;base64,AAAA" }
    });
    await expect(request).resolves.toEqual({
      dataUrl: "data:image/png;base64,AAAA"
    });
  });

  it("resolves requests through the Windows WebView2 channel", async () => {
    const host = installMockHost("chrome");
    const request = requestHost<{ saved: boolean }>("saveImage", {
      name: "a.png",
      base64: "AAAA"
    });
    expect(host.messages).toHaveLength(1);
    const message = requestMessage(host.messages);
    expect(message.method).toBe("saveImage");
    const inkfinch = host.windowMock.InkfinchNative as {
      receive: (value: unknown) => void;
    };
    inkfinch.receive({
      type: "response",
      requestId: message.requestId,
      ok: true,
      value: { saved: true }
    });
    await expect(request).resolves.toEqual({ saved: true });
  });

  it("correlates out-of-order responses by requestId", async () => {
    const host = installMockHost("webkit");
    const first = requestHost<string>("readFileDataUrl", { path: "first" });
    const second = requestHost<string>("readFileDataUrl", { path: "second" });
    const firstMessage = requestMessage(host.messages, 0);
    const secondMessage = requestMessage(host.messages, 1);
    expect(firstMessage.requestId).not.toBe(secondMessage.requestId);
    const inkfinch = host.windowMock.InkfinchNative as {
      receive: (value: unknown) => void;
    };
    inkfinch.receive({
      type: "response",
      requestId: secondMessage.requestId,
      ok: true,
      value: "second-value"
    });
    await expect(second).resolves.toBe("second-value");
    inkfinch.receive({
      type: "response",
      requestId: firstMessage.requestId,
      ok: true,
      value: "first-value"
    });
    await expect(first).resolves.toBe("first-value");
  });

  it("times out requests and clears pending state", async () => {
    vi.useFakeTimers();
    const host = installMockHost("chrome");
    const request = requestHost("readFileDataUrl", { path: "slow" }, 50);
    const assertion = expect(request).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(51);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
    const posted = requestMessage(host.messages);
    expect(
      settleHostRequest({
        type: "response",
        requestId: posted.requestId,
        ok: true,
        value: "late"
      })
    ).toBe(false);
  });

  it("cleans pending state when the native channel throws synchronously", async () => {
    vi.useFakeTimers();
    const postMessage = vi.fn(() => {
      throw new Error("transport exploded");
    });
    const windowMock: Record<string, unknown> = {
      chrome: { webview: { postMessage } }
    };
    vi.stubGlobal("window", windowMock);
    installNativeReceiver(() => undefined);
    const request = requestHost("readFileDataUrl", { path: "broken" }, 1000);
    await expect(request).rejects.toThrow("transport exploded");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("installs a queueing receiver during module initialization", async () => {
    vi.resetModules();
    const postMessage = vi.fn();
    const windowMock: Record<string, unknown> = {
      webkit: { messageHandlers: { inkfinch: { postMessage } } }
    };
    vi.stubGlobal("window", windowMock);
    const freshBridge = await import("../../native/shared/editor/src/bridge");
    const inkfinch = windowMock.InkfinchNative as
      | { receive: (value: unknown) => void }
      | undefined;
    expect(inkfinch?.receive).toBeTypeOf("function");
    inkfinch?.receive({
      type: "openDocument",
      document: {
        id: "early-document",
        path: null,
        markdown: "# Early",
        readOnly: false,
        preferences: {
          theme: "Github",
          fontSize: 16,
          contentWidth: 860,
          autoPair: true,
          smartQuotes: false,
          spellCheck: true
        }
      }
    });
    const received: unknown[] = [];
    const dispose = freshBridge.installNativeReceiver((message) => {
      received.push(message);
    });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      type: "openDocument",
      document: { id: "early-document" }
    });
    dispose();
    vi.unstubAllGlobals();
  });

  it("keeps print CSS able to reveal the rendered document in source mode", () => {
    const css = readFileSync(
      new URL("../../native/shared/editor/src/native.css", import.meta.url),
      "utf8"
    );
    expect(css).toContain(".native-document.print-document .source-mode-overlay");
    expect(css).toContain("display: none !important");
    expect(css).toMatch(
      /\.native-document\.print-document[\s\S]*\.markdown-prose[\s\S]*visibility: visible !important/
    );
  });
});
