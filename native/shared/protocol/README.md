# Native bridge protocol

Both native clients load the same bundled renderer from
`native/shared/editor/dist/index.html` and exchange JSON objects through
`window.InkfinchNative.receive(message)`.

The renderer sends messages through:

- macOS: `window.webkit.messageHandlers.inkfinch.postMessage(message)`
- Windows: `window.chrome.webview.postMessage(message)`

The host injects messages by evaluating:

```javascript
window.InkfinchNative.receive(<json-message>);
```

`window.InkfinchNative.receive` is installed while the renderer module loads,
before React mounts. Messages that arrive before the document component is ready
are queued and replayed when the receiver mounts. Hosts should still wait for
the `ready` event whenever possible; after `ready`, no queueing delay applies.

## Renderer startup and document lifecycle

Renderer to host:

```json
{"type":"ready","protocolVersion":1}
```

Host to renderer:

```json
{
  "type": "openDocument",
  "document": {
    "id": "tab-id",
    "path": "/absolute/path/document.md",
    "markdown": "# Title\n",
    "readOnly": false,
    "preferences": {
      "theme": "Github",
      "fontSize": 16,
      "contentWidth": 860,
      "autoPair": true,
      "smartQuotes": false,
      "spellCheck": true,
      "sourceMode": false,
      "focusMode": false
    }
  }
}
```

`document.path` is `null` for an untitled document. Sending `openDocument`
replaces the currently displayed document. The native shell keeps the tab
list and restores the active document whenever tabs change.

## Host commands

All commands are sent through `window.InkfinchNative.receive`:

- `setPreferences`: `{ "type": "setPreferences", "preferences": { ... } }`
- `setSourceMode`: `{ "type": "setSourceMode", "sourceMode": true }`
- `setReadOnly`: `{ "type": "setReadOnly", "readOnly": false }`
- `focus`: `{ "type": "focus" }`
- `format`: `{ "type": "format", "command": "bold" }`
- `undo` / `redo`
- `insertMathBlock`
- `insertImage`: `{ "type": "insertImage", "src": "assets/image.png", "alt": "description" }`
- `insertTable`: `{ "type": "insertTable", "rows": 3, "columns": 3 }`
- `scrollToHeading`: `{ "type": "scrollToHeading", "headingIndex": 0 }`
- `find`: `{ "type": "find", "query": "text", "occurrenceIndex": 0 }`
- `replace`: `{ "type": "replace", "query": "text", "replacement": "next", "occurrenceIndex": 0, "all": false }`
- `requestExportHtml`: `{ "type": "requestExportHtml", "requestId": "request-id" }`
- `preparePrint`: `{ "type": "preparePrint", "requestId": "print-id" }`
- `response`: `{ "type": "response", "requestId": "request-id", "ok": true, "value": {} }`

Supported format commands are the values in `src/commands.ts`
(`bold`, `italic`, `underline`, `strike`, `code`, `link`, `highlight`, `heading1`
through `heading6`, `paragraph`, `blockquote`, `codeBlock`, `bulletList`,
`orderedList`, `taskList`, `horizontalRule`, `clearFormat`).

`setPreferences` accepts partial fields; omitted fields, including
`sourceMode`, preserve their current values. `setSourceMode` updates both the
live source-mode state and the preferences snapshot.

`find` and single-match `replace` wrap `occurrenceIndex` modulo the current
match count. `replace` defaults to `occurrenceIndex: 0` and `all: false`;
`occurrenceIndex` is ignored when `all` is `true`.

`insertImage` and `insertTable` are ignored while the document is read-only or
in source mode. The host should persist a chosen image next to the document
(usually under `assets/`) and pass the relative path as `src`. `insertTable`
defaults to `3 × 3`.

`preparePrint` synchronizes any pending source-mode edits into the Tiptap
document, enables the print-only rendered-document CSS, and replies with
`printReady`. The host should wait for `printReady` before invoking `WKWebView`
PDF/print or WebView2 print. Direct browser print also triggers a `beforeprint`
fallback; `afterprint` removes the temporary print class.

## Renderer events

- `documentChanged`: `{ "documentId": "...", "markdown": "..." }`
- `cursorChanged`: `{ "documentId": "...", "line": 1, "column": 1, "words": 0, "readingMinutes": 1 }`
- `outlineChanged`: `{ "documentId": "...", "outline": [{"line":1,"headingIndex":0,"level":1,"text":"Title"}] }`
- `selectionChanged`: `{ "documentId": "...", "hasSelection": false, "linkHref": null }`
- `linkClicked`: `{ "url": "https://example.com" }`
- `contextMenu`: `{ "documentId": "...", "x": 120, "y": 80, "hasSelection": true, "linkHref": null }`
- `findResult`: `{ "query": "text", "count": 2, "occurrenceIndex": 0 }`; `count` is the current match count after a find/replace, and `occurrenceIndex` is `-1` for replace-all.
- `exportReady`: `{ "requestId": "...", "ok": true, "html": "<!doctype html>...", "error": null }`
- `printReady`: `{ "requestId": "...", "ok": true, "error": null }`
- `request`: `{ "requestId": "...", "method": "saveImage", "params": { ... } }`
- `error`: `{ "message": "..." }`

The host must answer each `request` message with a matching `response`
message. Supported request methods:

- `saveImage`: params `{ "documentId": "...", "documentPath": "/path/doc.md", "name": "image.png", "extension": "png", "base64": "..." }`; returns `{ "path": "/path/assets/image.png", "relativePath": "assets/image.png" }`.
- `readFileDataUrl`: params `{ "path": "/absolute/image.png" }`; returns `{ "dataUrl": "data:image/png;base64,..." }`.

`requestHost` requests time out after 15 seconds. A host `response` must carry
the same `requestId`; responses may arrive out of order and are matched by ID.
If the native channel throws or is unavailable, the request rejects immediately.

`contextMenu` coordinates are CSS pixels local to the WebView content area; the
host must add the WebView's window offset before showing a native menu.

## Local images

The renderer converts local image paths into host-resolvable URLs:

- macOS: `inkfinch-asset://local/?path=<percent-encoded absolute path>`
- Windows: `https://inkfinch-asset.local/file?path=<percent-encoded absolute path>`

Both hosts must validate the file extension against the supported image set
before returning bytes. macOS registers a `WKURLSchemeHandler`; Windows
intercepts requests through WebView2 `WebResourceRequested`.

## Native menus

The shell owns the menu bar. In addition to standard quit/edit/window commands,
it should route New, Open File, Open Folder, Save, Save As, Export HTML, Print,
Toggle Sidebar, Outline, Source Mode, Find, and theme selection to the document
model or renderer commands above.
