# Inkfinch native clients

The native clients keep the operating-system shell in the platform language
while sharing the Markdown document surface:

- `native/macos`: SwiftUI + AppKit shell with a `WKWebView` document view.
- `native/windows`: C# + WinUI 3 shell with a WebView2 document view.
- `native/shared/editor`: React/Tiptap document renderer and native bridge.
- `native/macos` and `native/windows` both provide GitHub Release update
  notifications without automatic installation.

The Electron application in the repository root remains the reference release
until both native clients reach feature parity.

## Build

Build the shared renderer first:

```bash
npm run build:native:renderer
```

macOS:

```bash
cd native/macos
swift test
./Scripts/build-app.sh
open build/Inkfinch.app
```

Windows:

```bash
cd native/windows
dotnet test Inkfinch.sln
dotnet build src/Inkfinch.App/Inkfinch.App.csproj -c Release
```

The Windows client targets .NET 10 and WinUI 3. It must be built and run on
Windows because the XAML compiler and Windows App SDK host tools are
Windows-only.

## Shared boundary

The native shell owns file access, windows, menus, settings, dialogs, file
trees, and session persistence. The shared renderer owns Markdown parsing,
editing, formatting, mathematical formulas, Mermaid diagrams, and document
statistics. The bridge contract is documented in
`native/shared/protocol/README.md`.
