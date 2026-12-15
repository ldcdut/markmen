# Markmen for macOS

Native macOS client built with SwiftUI, AppKit, and `WKWebView`.

Current version: `1.0.1`, matching the root Markmen product version.

## Features

- Native window, menu bar, toolbar, tabs, sidebar, status bar, file dialogs,
  drag-and-drop, file associations, and settings window.
- Markdown editing and rendering use the shared renderer in
  `native/shared/editor`, including GFM tables, tasks, code highlighting,
  KaTeX formulas, Mermaid diagrams, and local images.
- Outline, recursive file tree, and in-document search/replace.
- Save, Save As, autosave, session restore, HTML/PDF export, and printing.
- Local image loading through a restricted `markmen-asset` URL scheme.

## Requirements

- macOS 14 or later
- Xcode command-line tools with Swift 6
- Node.js dependencies installed at the repository root

## Build and test

```bash
# from repository root
npm run build:native:renderer

cd native/macos
swift test
./Scripts/build-app.sh
open build/Markmen.app
```

`Scripts/build-app.sh` copies the shared renderer into
`Markmen.app/Contents/Resources/Renderer`, builds the release executable,
generates the application icon from `build/icon.png`, validates `Info.plist`,
and ad-hoc signs the result.

For development, `MARKMEN_RENDERER_DIR=/path/to/native/shared/editor/dist
swift run Markmen` can point the app at a renderer directory without rebuilding
the bundle.

Automated WebKit smoke test:

```bash
MARKMEN_SMOKE_TEST=1 \
  build/Markmen.app/Contents/MacOS/Markmen
```

The app waits for the bridge and rendered welcome document, prints
`MARKMEN_SMOKE_OK` followed by a JSON probe, then exits.
Set `MARKMEN_SMOKE_EXPORT_OUTPUT=/tmp/markmen.html` to also exercise the shared
renderer's self-contained HTML export before exiting.

## Native and shared responsibilities

Swift owns file access, windows, menus, tabs, settings, file tree, search
indexing, autosave, export, and local asset serving. The WebKit view only hosts
the shared Markdown editing surface and talks through
`native/shared/protocol/README.md`.
