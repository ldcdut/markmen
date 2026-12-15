# Markmen

Markmen 是一款本地优先、无需账户与订阅的 Markdown 阅读器。

## 功能

- 打开、阅读本地 Markdown 文档
- 文件树浏览、文档大纲与全文查找
- 代码块高亮、表格、任务列表、数学公式与 Mermaid 图表渲染
- Github、Gothic、Newsprint、Night、Pixyll、Whitey 六套阅读主题
- 导出为 HTML、PDF 或 Markdown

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

## 测试

```bash
npm run typecheck
npm test
npx playwright test
```

Playwright 配置使用本机 Google Chrome，不额外下载 Chromium。

## 文件与隐私

文档、图片和应用设置都保存在本机。应用没有账户体系、远程同步或订阅逻辑。粘贴图片时会写入当前文档旁的 `assets/` 文件夹。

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
