# Inkfinch for macOS

Native macOS client built with SwiftUI, AppKit, and `WKWebView`.

Current version: `1.1.0`, matching the root Inkfinch product version. The
default native release tag is `v1.1.0-native.1`.

## Features

- Native window, menu bar, toolbar, tabs, sidebar, status bar, file dialogs,
  drag-and-drop, file associations, and settings window.
- Markdown editing and rendering use the shared renderer in
  `native/shared/editor`, including GFM tables, tasks, code highlighting,
  KaTeX formulas, Mermaid diagrams, and local images.
- Outline, recursive file tree, and in-document search/replace.
- Save, Save As, autosave, session restore, HTML/PDF export, and printing.
- Local image loading through a restricted `inkfinch-asset` URL scheme.
- GitHub Release update checks with a configurable automatic check and a manual
  “Check for Updates…” menu item. Inkfinch only opens the official `.dmg`
  download and never installs an update automatically.
- First launch copies an existing legacy `Markmen` application-support folder
  to `Inkfinch` without deleting the original data.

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
./Scripts/package-dmg.sh
open build/Inkfinch.app
```

`Scripts/build-app.sh` copies the shared renderer into
`Inkfinch.app/Contents/Resources/Renderer`, builds the release executable,
generates the application icon from `build/icon.png`, validates `Info.plist`,
and ad-hoc signs the result.

`Scripts/package-dmg.sh` packages the built arm64 app and an `Applications`
link into `dist/Inkfinch-1.1.0-native-macos-arm64.dmg`.

To stamp another native release tag into the app bundle:

```bash
INKFINCH_RELEASE_TAG=v1.1.0-native.1 ./Scripts/build-app.sh
```

The override must match `v<package version>-native.N`.

For development, `INKFINCH_RENDERER_DIR=/path/to/native/shared/editor/dist
swift run Inkfinch` can point the app at a renderer directory without rebuilding
the bundle.

Automated WebKit smoke test:

```bash
INKFINCH_SMOKE_TEST=1 \
  build/Inkfinch.app/Contents/MacOS/Inkfinch
```

The app waits for the bridge and rendered welcome document, prints
`INKFINCH_SMOKE_OK` followed by a JSON probe, then exits.
Set `INKFINCH_SMOKE_EXPORT_OUTPUT=/tmp/inkfinch.html` to also exercise the shared
renderer's self-contained HTML export before exiting.

## Native and shared responsibilities

Swift owns file access, windows, menus, tabs, settings, file tree, search
indexing, autosave, export, and local asset serving. The WebKit view only hosts
the shared Markdown editing surface and talks through
`native/shared/protocol/README.md`.
