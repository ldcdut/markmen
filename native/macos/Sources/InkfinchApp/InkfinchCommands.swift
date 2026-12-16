import InkfinchCore
import SwiftUI

struct InkfinchCommands: Commands {
    @ObservedObject var model: AppModel

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("新建标签页") {
                model.newTab()
            }
            .keyboardShortcut("n", modifiers: .command)

            Button("打开文件…") {
                model.openFilePanel()
            }
            .keyboardShortcut("o", modifiers: .command)

            Button("打开文件夹…") {
                model.openFolderPanel()
            }
            .keyboardShortcut("o", modifiers: [.command, .shift])
        }

        CommandGroup(replacing: .saveItem) {
            Button("保存") {
                model.saveActiveDocument()
            }
            .keyboardShortcut("s", modifiers: .command)

            Button("另存为…") {
                model.saveActiveDocumentAs()
            }
            .keyboardShortcut("s", modifiers: [.command, .shift])

            Divider()

            Button("导出 HTML…") {
                model.exportHTML()
            }

            Button("导出 PDF…") {
                model.exportPDF()
            }
        }

        CommandGroup(replacing: .printItem) {
            Button("打印…") {
                model.printDocument()
            }
            .keyboardShortcut("p", modifiers: .command)
        }

        CommandGroup(replacing: .appSettings) {
            SettingsLink {
                Text("设置…")
            }
            .keyboardShortcut(",", modifiers: .command)
        }

        CommandGroup(after: .appInfo) {
            Button(model.isCheckingForUpdates ? "正在检查更新…" : "检查更新…") {
                model.checkForUpdates(manual: true)
            }
            .disabled(model.isCheckingForUpdates)
        }

        CommandMenu("格式") {
            Button("加粗") {
                model.sendFormat("bold")
            }
            .keyboardShortcut("b", modifiers: .command)

            Button("斜体") {
                model.sendFormat("italic")
            }
            .keyboardShortcut("i", modifiers: .command)

            Button("下划线") {
                model.sendFormat("underline")
            }
            .keyboardShortcut("u", modifiers: .command)

            Button("删除线") {
                model.sendFormat("strike")
            }

            Button("行内代码") {
                model.sendFormat("code")
            }

            Button("超链接…") {
                model.sendFormat("link")
            }
            .keyboardShortcut("k", modifiers: .command)

            Menu("标题") {
                Button("一级标题") { model.sendFormat("heading1") }
                Button("二级标题") { model.sendFormat("heading2") }
                Button("三级标题") { model.sendFormat("heading3") }
                Button("四级标题") { model.sendFormat("heading4") }
                Button("五级标题") { model.sendFormat("heading5") }
                Button("六级标题") { model.sendFormat("heading6") }
                Button("正文") { model.sendFormat("paragraph") }
            }

            Button("无序列表") {
                model.sendFormat("bulletList")
            }

            Button("有序列表") {
                model.sendFormat("orderedList")
            }

            Button("任务列表") {
                model.sendFormat("taskList")
            }

            Button("引用") {
                model.sendFormat("blockquote")
            }

            Button("代码块") {
                model.sendFormat("codeBlock")
            }

            Button("公式块") {
                model.insertMathBlock()
            }
            .keyboardShortcut("m", modifiers: [.command, .shift])

            Button("水平分割线") {
                model.sendFormat("horizontalRule")
            }

            Divider()

            Button("清除格式") {
                model.sendFormat("clearFormat")
            }
        }

        CommandMenu("视图") {
            Button(model.showSidebar ? "隐藏侧边栏" : "显示侧边栏") {
                model.toggleSidebar()
            }
            .keyboardShortcut("l", modifiers: [.command, .shift])

            Button("大纲") {
                model.setSidebarView(.outline)
                model.setShowSidebar(true)
            }

            Button("文件树") {
                model.setSidebarView(.files)
                model.setShowSidebar(true)
            }

            Button("搜索") {
                model.showSearch()
            }
            .keyboardShortcut("f", modifiers: .command)

            Button("查找和替换") {
                model.showSearch()
            }
            .keyboardShortcut("f", modifiers: [.command, .option])

            Divider()

            Button(model.sourceMode ? "返回富文本视图" : "源代码模式") {
                model.toggleSourceMode()
            }
            .keyboardShortcut("/", modifiers: .command)

            Button("查找下一个") {
                model.findNext()
            }
            .keyboardShortcut("g", modifiers: .command)

            Button("查找上一个") {
                model.findPrevious()
            }
            .keyboardShortcut("g", modifiers: [.command, .shift])

            Divider()

            Menu("阅读主题") {
                ForEach(ThemeName.allCases) { theme in
                    Button(theme.rawValue) {
                        model.updatePreferences { preferences in
                            preferences.theme = theme
                        }
                    }
                }
            }
        }
    }
}
