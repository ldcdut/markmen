# Markmen

Markmen 是一款本地优先、无需账户与订阅的 Markdown 阅读器。

## 截图

![Markmen 主界面](docs/screenshots/overview.png)

![公式、Mermaid 图表与任务列表渲染](docs/screenshots/reading.png)

## 功能

- 打开、阅读本地 Markdown 文档
- 文件树浏览、文档大纲与全文查找
- 代码块高亮、表格、任务列表、数学公式与 Mermaid 图表渲染
- Github、Gothic、Newsprint、Night、Pixyll、Whitey 六套阅读主题
- 导出为 HTML、PDF 或 Markdown
- 原生客户端支持 GitHub Release 更新提示与手动检查更新

## 原生客户端

Markmen 正在按平台提供原生客户端，同时保留 Electron 版本作为稳定发行版：

- macOS：Swift + SwiftUI/AppKit，文档渲染区使用系统 `WKWebView`
- Windows：C# + .NET 10 + WinUI 3，文档渲染区使用系统 `WebView2`

两个原生客户端共享 Markdown 编辑与渲染层，文件访问、菜单、窗口、标签页、侧边栏、设置和系统集成均由各自平台语言实现。原生客户端目前处于 MVP 阶段，构建方法见 [原生客户端开发说明](docs/native-development.md)。

## 下载

### 原生预览版

- macOS (Apple Silicon)：[Markmen-1.0.1-native-macos-arm64.dmg](https://github.com/ldcdut/markmen/releases/download/v1.0.1-native.5/Markmen-1.0.1-native-macos-arm64.dmg)，约 4.0 MB
- Windows (x64)：[Markmen-1.0.1-native-win-x64.zip](https://github.com/ldcdut/markmen/releases/download/v1.0.1-native.5/Markmen-1.0.1-native-win-x64.zip)，约 13 MB，解压后运行 `Markmen.exe`；缺少 .NET 10 Desktop Runtime、Windows App Runtime 2.7 或 WebView2 Runtime 时会提示并打开官方安装页面
- 校验文件：[SHA256SUMS.txt](https://github.com/ldcdut/markmen/releases/download/v1.0.1-native.5/SHA256SUMS.txt)

### Electron 稳定版

- macOS (Apple Silicon)：[Markmen-1.0.1-arm64.dmg](https://github.com/ldcdut/markmen/releases/download/v1.0.1/Markmen-1.0.1-arm64.dmg)
- Windows (x64)：[Markmen-Setup-1.0.1.exe](https://github.com/ldcdut/markmen/releases/download/v1.0.1/Markmen-Setup-1.0.1.exe)
- 查看全部版本：[Releases](https://github.com/ldcdut/markmen/releases)

## 开发

```bash
npm install
npm run dev
```

仅构建前端：

```bash
npm run build:web
```

生成 macOS 应用：

```bash
npm run build
open release/mac-arm64/Markmen.app
```

构建原生客户端：

```bash
npm run build:native:renderer

cd native/macos
swift test
./Scripts/build-app.sh
```

Windows 客户端需要在 Windows 上使用 .NET 10 构建：

```powershell
cd native/windows
.\build.ps1
```

## 项目结构

```text
markmen/
├── electron/          # Electron 主进程与预加载脚本
├── src/               # Electron 界面、编辑器与 Markdown 渲染代码
├── native/
│   ├── macos/         # Swift + SwiftUI/AppKit 原生客户端
│   ├── windows/       # C# + WinUI 3 原生客户端
│   └── shared/        # 共享文档 Renderer、桥接协议与测试用例
├── tests/
│   ├── unit/          # Vitest 单元测试
│   └── e2e/           # Playwright 端到端测试
├── build/             # 应用图标与打包资源
├── docs/screenshots/  # README 截图
└── release/           # 本地构建产物（不提交）
```

## 测试

```bash
npm run typecheck
npm test
npm run test:e2e
```

Playwright 配置使用本机 Google Chrome，不额外下载 Chromium。

原生客户端测试：

```bash
# macOS
cd native/macos
swift test

# Windows
cd ../windows
dotnet test tests/Markmen.Core.Tests/Markmen.Core.Tests.csproj
```

`.github/workflows/native-ci.yml` 会分别在 macOS 与 Windows Runner 上验证原生客户端；推送 `v*-native.*` 标签时，`.github/workflows/native-release.yml` 会构建双平台安装包、生成校验文件并创建预发布 Release。

## 文件与隐私

文档、图片和应用设置都保存在本机。应用没有账户体系、远程同步或订阅逻辑。粘贴图片时会写入当前文档旁的 `assets/` 文件夹。

原生客户端默认每 24 小时访问一次 GitHub Releases 检查新版本，也可以在偏好设置中关闭自动检查；检查请求不会上传文档内容。发现新版本时只打开对应平台的安装包链接，不会自动下载、安装或覆盖当前版本。

## 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 新建 | `⌘ N` |
| 打开文件 | `⌘ O` |
| 打开文件夹 | `⇧ ⌘ O` |
| 保存 | `⌘ S` |
| 保存为 | `⇧ ⌘ S` |
| 查找 | `⌘ F` |
| 查找和替换 | `⌥ ⌘ F` |
| 源代码模式 | `⌘ /` |
| 侧边栏 | `⇧ ⌘ L` |
| 加粗 | `⌘ B` |
| 斜体 | `⌘ I` |
| 超链接 | `⌘ K` |
| 插入图片 | `⇧ ⌘ I` |

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=ldcdut/markmen&type=Date)](https://star-history.com/#ldcdut/markmen&Date)
