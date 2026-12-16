namespace Inkfinch.Core.Models;

public static class WelcomeDocument
{
    public const string Markdown = """
        # 欢迎使用 Inkfinch

        Inkfinch 是一款专注、安静、完全本地的 Markdown 阅读器。

        ## 开始写作

        直接在当前文档中输入内容，Markdown 会在编辑时即时呈现为熟悉的排版。使用 `Ctrl+O` 打开文件，或把 Markdown 文件拖入窗口。

        - 所见即所得的编辑体验
        - 文件与图片始终留在本机
        - 支持表格、任务列表、代码块与数学公式

        > 你的文字属于你。Inkfinch 没有账户，没有订阅，也没有云同步依赖。

        ## 常用语法

        输入 **加粗**、*斜体*、~~删除线~~ 或 `行内代码`，就可以看到内容自然成形。

        ```javascript
        const editor = "local-first";
        console.log(editor);
        ```

        | 功能 | 快捷键 | 说明 |
        | --- | --- | --- |
        | 新建 | Ctrl N | 创建新文档 |
        | 打开 | Ctrl O | 打开本地文件 |
        | 保存 | Ctrl S | 保存到磁盘 |
        | 查找 | Ctrl F | 搜索当前文档 |

        - [x] 打开 Inkfinch
        - [ ] 写下第一段文字
        - [ ] 导出为 PDF

        ---

        从左侧大纲快速跳转，或按 `Ctrl+Shift+L` 收好侧边栏，给自己一块安静的写作空间。
        """;
}
