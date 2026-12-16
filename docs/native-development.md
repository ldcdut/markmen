# 原生客户端开发

Inkfinch（墨雀）保留 Electron 版本作为功能对照和兼容实现，同时分别提供 macOS
与 Windows 原生客户端。两个客户端使用各平台的原生语言实现窗口、菜单、
文件访问、设置和系统集成，文档编辑与渲染由同一套共享 Renderer 完成。

## 架构边界

```text
native/
├── macos/                 # Swift + SwiftUI/AppKit + WKWebView
├── windows/               # C# + WinUI 3 + WebView2
└── shared/
    ├── editor/            # 共享 React/Tiptap 文档 Renderer
    └── protocol/          # 宿主与 Renderer 的 JSON 桥接协议
```

- **原生宿主**：负责窗口、标签页、菜单、快捷键、文件/文件夹选择、文件树、
  搜索、设置存储、会话恢复、导出、打印和剪贴板等系统能力。
- **共享 Renderer**：负责 Markdown 编辑与排版、代码高亮、表格、任务列表、
  KaTeX 公式、Mermaid 图表、本地图片和编辑命令。
- **系统 WebView**：macOS 使用 `WKWebView`，Windows 使用 `WebView2`。
  它们直接使用操作系统提供的 Web 引擎，不再随应用分发 Chromium。

桥接消息定义见
[`native/shared/protocol/README.md`](../native/shared/protocol/README.md)。

## 品牌迁移

产品在 `v1.1.0-native.1` 从 Markmen 更名为 Inkfinch（墨雀），Bundle ID、应用
名称、桥接标识、更新仓库和数据目录也同步切换。升级时保留旧数据用于回退：

- macOS：若新的 `~/Library/Application Support/Inkfinch` 尚不存在，首次启动会把
  旧 `Markmen` 目录中的设置与未保存图片资源复制过去。
- Windows：若新的 `%LOCALAPPDATA%\\Inkfinch` 尚不存在，首次启动会复制旧
  `%LOCALAPPDATA%\\Markmen` 中的设置、会话与未保存图片资源。
- Electron：新的 `userData` 目录不存在且旧 `Markmen` 目录存在时执行同样复制。

迁移只复制、不删除旧目录。由于 `v1.0.1-native.5` 的更新器严格校验旧仓库与
旧资产名，首次切换到 Inkfinch 需要手动安装 `v1.1.0-native.1`；之后的版本
继续通过 GitHub Release 提示更新。

## 前置环境

- Node.js 24、npm 11 或更新版本。
- macOS：Xcode（Swift 6）与 macOS 14 或更新系统。
- Windows：Windows 10 1809/Windows 11、.NET 10 SDK 和 WebView2 Runtime
  （Windows 11 通常已内置）。发布包不内置 .NET 10 Desktop Runtime 与
  Windows App Runtime 2.7，WebView2 Runtime 使用系统组件；任一组件缺失时
  都会提示并打开对应的官方安装页面。

## 构建共享 Renderer

macOS 和 Windows 客户端都从 `native/shared/editor/dist/` 加载同一份构建产物。
修改 `native/shared/editor/` 或根目录中被复用的 `src/` 模块后，必须重新构建：

```bash
npm ci
npm run build:native:renderer
```

原生应用的打包脚本会将该目录复制进应用资源。开发时不要让 Renderer 直接
引用工作区之外的绝对文件路径。

## macOS

```bash
npm run typecheck
npm test
npm run build:native:renderer
cd native/macos
swift test
./Scripts/build-app.sh
./Scripts/package-dmg.sh
open build/Inkfinch.app
```

根目录的 `npm run typecheck` 与 `npm test` 验证共享 Renderer 和现有前端逻辑；
`swift test` 验证 `InkfinchCore` 的解析、搜索、路径、设置和迁移逻辑；
`Scripts/build-app.sh` 会生成应用图标、组装 `Inkfinch.app`、复制共享
Renderer 并执行 ad-hoc 签名。`Scripts/package-dmg.sh` 生成
`dist/Inkfinch-1.1.0-native-macos-arm64.dmg`。当前不包含 Developer ID 签名与
公证，下载后的应用可能被 Gatekeeper 拦截；本地构建的应用可通过 `open`
或 Finder 双击运行。

## Windows

```powershell
cd native/windows
dotnet restore Inkfinch.sln
dotnet test tests/Inkfinch.Core.Tests/Inkfinch.Core.Tests.csproj -c Release
dotnet build src/Inkfinch.App/Inkfinch.App.csproj -c Release -p:Platform=x64
```

生成的可执行文件位于
`native/windows/src/Inkfinch.App/bin/x64/Release/` 对应目标框架目录下。

WinUI 3 的 XAML 编译器、Windows App SDK 构建任务和最终打包工具依赖 Windows
API，因此 Windows 原生应用不能在 macOS 或 Linux 上得到受支持的可验证构建；
共享 Renderer 可以在任意平台构建。仓库中的 `Native clients` GitHub Actions
工作流会分别在 macOS 和 Windows Runner 上验证两端构建。

## 共享 Renderer 更新流程

1. 在 `native/shared/editor/` 中调整桥接层，或在根目录 `src/` 中调整被复用的
   Markdown/Tiptap 逻辑。
2. 运行 `npm run typecheck`、`npm test` 与
   `npm run build:native:renderer`，确认 Electron 端没有被破坏。
3. 运行 `npm run build:web` 和 `npm run test:e2e`，确认现有 Electron 版本回归通过。
4. 重新构建并手动验证 macOS 原生应用；提交到 `main` 后由 Windows CI 验证
   WinUI 应用。

协议发生不兼容变化时，需要同时更新 Swift、C# 宿主、Renderer 类型和
`native/shared/protocol/README.md`，并提高 `protocolVersion`。

## 更新检查与发布

原生客户端通过 GitHub Releases API 检查同一仓库中的原生预览版本；API 返回
`403` 或 `429`（例如共享出口 IP 触发匿名限流）时，自动回退到公开的
GitHub Releases Atom 订阅源：

- 版本标签格式为 `vMAJOR.MINOR.PATCH-native.N`，`N` 按数值比较。
- 只接受非 draft、包含当前平台安装包且下载地址属于
  `github.com/ldcdut/inkfinch/releases/download/` 的发布。
- 启动后最多每 24 小时检查一次，自动检查可关闭；手动入口位于应用或帮助菜单。
- 发现新版本后只显示版本与 Release 说明，并由用户主动打开 `.dmg` 或 `.zip`
  下载地址。客户端不会自动下载、安装或覆盖应用。
- 当前构建的发布标签分别固化在 macOS `InkfinchReleaseTag` 与 Windows
  程序集元数据中；更新发布标签时需要同步更新两端默认值。

原生预发布由标签触发：将 `v*-native.*` 标签推送到 `main` 所指向的提交后，
`Native release` 工作流会构建 macOS arm64 DMG 与 Windows x64 ZIP，生成
`SHA256SUMS.txt`，并发布为 GitHub prerelease。可在
`docs/releases/<tag>.md` 提供该版本的发布说明；没有对应文件时使用 GitHub
自动生成的说明。

## MVP 范围与限制

原生客户端 MVP 覆盖本地 Markdown 阅读与编辑、文件/文件夹打开、多标签、
大纲、搜索、主题、公式、Mermaid、本地图片、设置持久化、HTML 导出与打印。
以下内容不在当前 MVP 内：

- 云端同步、账户体系、协作或遥测。
- 自动下载安装更新、正式代码签名/公证。
- Linux 原生客户端。
- 与 Electron 版本 100% 一致的插件或扩展能力。

在两端完成功能对齐前，Electron 版本仍作为兼容实现保留；原生客户端只在推送
原生版本标签时发布预发布包，不会部署到任何生产服务。

## 持续集成

`.github/workflows/native-ci.yml` 会在针对 `main` 的推送、Pull Request 和
手动触发时，对原生相关路径执行双平台构建：

- macOS Runner 构建共享 Renderer、运行 `swift test`，并生成
  `build/Inkfinch.app` 作为 Actions artifact；构建前执行根目录的
  `npm run typecheck` 与 `npm test`。
- Windows Runner 构建共享 Renderer，直接运行 `Inkfinch.Core.Tests.csproj`
  的测试，再以 `x64` 单独构建 WinUI 3 应用，并执行
  `build.ps1 -SkipRendererBuild` 验证便携包与 ZIP 产物，将 `bin/` 与
  `dist/` 内容作为 Actions artifact；同时检查 ZIP 未包含 .NET 或
  Windows App Runtime，并保留运行时引导组件。

日常 CI 工作流只有 `contents: read` 权限、不创建 Release；独立的
`native-release.yml` 仅在原生版本标签推送时获得创建 GitHub Release 所需的
`contents: write` 权限。两条工作流都不上传 NuGet/npm 包，也不会触发生产环境部署。
