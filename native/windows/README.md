# Inkfinch for Windows

Native Windows client built with C# 14, .NET 10, WinUI 3, and WebView2. The
current default version is `1.1.0`, with release tag `v1.1.0-native.1`.

## Requirements

- Windows 10 1809 or later / Windows 11 (x64)
- .NET 10 SDK
- Node.js and npm (only to build the shared document renderer)
- Windows PowerShell 5.1 or PowerShell 7

The published portable ZIP is framework-dependent. Target machines need the
.NET 10 Desktop Runtime (x64), Windows App Runtime 2.7 (x64), and WebView2
Runtime. If .NET or Windows App Runtime is missing, the application host shows
an installation prompt and opens the corresponding official download page.
If WebView2 Runtime is missing, Inkfinch shows its own prompt and opens the
official WebView2 download page. Inkfinch does not download or execute installers
silently.

## Build

From this directory:

```powershell
.\build.ps1
```

The script builds `native/shared/editor`, generates MSIX logo assets from
`build/icon.png`, publishes a framework-dependent unpackaged x64 build to
`dist\Inkfinch`, and creates
`dist\Inkfinch-1.1.0-native-win-x64.zip`.

Useful variations:

```powershell
.\build.ps1 -SkipRendererBuild
.\build.ps1 -Package
.\build.ps1 -Version 1.1.0 -ReleaseTag v1.1.0-native.1
.\build.ps1 -Package -Version 1.1.0 -ReleaseTag v1.1.0-native.1
```

`-Package` additionally tries to produce an unsigned MSIX under
`dist\msix` using `Package.appxmanifest` and the Windows file associations.
Installing an MSIX normally requires signing it with a certificate trusted by
the target machine.

### Version policy

`-Version` accepts `MAJOR.MINOR.PATCH` or `MAJOR.MINOR.PATCH.REVISION`, with
each component between `0` and `65534`. The build script applies the same
version to both publish targets:

- `Version`, `AssemblyVersion`, `FileVersion`, and `InformationalVersion` are
  passed to `dotnet publish`.
- Assembly and MSIX identity versions are normalized to four parts, so
  `1.1.0` becomes `1.1.0.0`.
- The MSIX manifest is generated from `Package.appxmanifest` with its
  `Identity/@Version` stamped to the normalized version.
- The portable archive is named
  `dist\Inkfinch-<Version>-native-win-x64.zip`, matching the product version.
- `-ReleaseTag` accepts `v<Version>-native.N` and is embedded as
  `InkfinchReleaseTag` assembly metadata for update checks. Its numeric version
  must match `-Version`; the default is `v1.1.0-native.1`.

The default `Version` in `src/Inkfinch.App/Inkfinch.App.csproj` and the default
`Identity/@Version` in `Package.appxmanifest` are both `1.1.0` /
`1.1.0.0`; keep them in sync when changing the repository default.

## Tests and compile checks

```powershell
dotnet test tests\Inkfinch.Core.Tests\Inkfinch.Core.Tests.csproj -c Release
dotnet build src\Inkfinch.App\Inkfinch.App.csproj -c Release -r win-x64
```

The Core test project loads the shared cross-platform fixtures from
`native/shared/fixtures/core-cases.json`.

## Structure

```text
src/Inkfinch.Core/       Pure document, workspace, settings, path, and image logic
src/Inkfinch.App/        WinUI 3 entry point, window, native sidebar, pickers, WebView2 bridge
tests/Inkfinch.Core.Tests/  Core unit tests
build.ps1               Renderer build, asset generation, publish, optional MSIX
```

The window, menus, tabs, sidebar, file tree, search, settings, file pickers,
image asset protocol, and print/export orchestration are native C#. The
document editing surface is the shared TypeScript renderer hosted in WebView2,
which is a system component on Windows 11 and available through the Evergreen
WebView2 Runtime on Windows 10.

The client checks GitHub Releases after startup at most once every 24 hours.
Users can disable automatic checks in Preferences or run “帮助 → 检查更新…”
manually. Inkfinch only opens the official ZIP download and never downloads,
installs, or replaces the application automatically.

## Notes

- Inkfinch is single-instance. `Program.Main` registers an `AppInstance` key,
  redirects secondary activations to the primary window, and dispatches them
  onto the UI thread.
- File activation (`FileActivatedEventArgs`), launch arguments, and
  `CommandLineLaunch` arguments are supported, including multiple files,
  quoted paths with spaces, and relative paths resolved against the command
  line operation's current directory. Startup also falls back to
  `Environment.GetCommandLineArgs()`, with duplicate paths removed.
- The WinUI XAML compiler and resource indexer (`makepri.exe`) are Windows-only
  tools. A full XAML/runtime verification must run on Windows.
- Unpackaged file associations require an installer or registry registration;
  `Package.appxmanifest` defines the associations for the MSIX target.
- The application stores settings and sessions in
  `%LOCALAPPDATA%\Inkfinch`. On first run, an existing
  `%LOCALAPPDATA%\Markmen` directory is copied into the new location without
  deleting or overwriting existing Inkfinch data.
