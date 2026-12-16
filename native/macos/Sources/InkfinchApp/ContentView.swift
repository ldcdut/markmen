import AppKit
import InkfinchCore
import SwiftUI
import UniformTypeIdentifiers
import WebKit

struct ContentView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.colorScheme) private var colorScheme
    @State private var dropTargeted = false

    var body: some View {
        VStack(spacing: 0) {
            TabStripView()
            Divider()
            HStack(spacing: 0) {
                if model.showSidebar {
                    InkfinchSidebarView()
                        .frame(width: 220)
                    Divider()
                }
                DocumentPane()
                    .frame(minWidth: 470, maxWidth: .infinity, maxHeight: .infinity)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            Divider()
            StatusBarView()
        }
        .frame(minWidth: 760, minHeight: 520)
        .background(
            WindowAccessor { window in
                if let window {
                    model.attach(window: window)
                }
            }
        )
        .background(Color(nsColor: .windowBackgroundColor))
        .toolbar {
            ToolbarItemGroup(placement: .navigation) {
                Button {
                    model.toggleSidebar()
                } label: {
                    Image(systemName: "sidebar.left")
                }
                .help("显示或隐藏侧边栏")

                Button {
                    model.openFilePanel()
                } label: {
                    Image(systemName: "folder")
                }
                .help("打开文件")

                Button {
                    model.saveActiveDocument()
                } label: {
                    Image(systemName: "square.and.arrow.down")
                }
                .help("保存")
            }
            ToolbarItemGroup(placement: .primaryAction) {
                Button {
                    model.toggleSourceMode()
                } label: {
                    Image(systemName: model.sourceMode ? "doc.richtext.fill" : "doc.richtext")
                }
                .help(model.sourceMode ? "返回富文本视图" : "源代码模式")

                Menu {
                    ForEach(ThemeName.allCases) { theme in
                        Button {
                            model.updatePreferences { $0.theme = theme }
                        } label: {
                            Text(theme.rawValue)
                        }
                    }
                } label: {
                    Image(systemName: "paintpalette")
                }
                .help("阅读主题")

                Button {
                    model.showSearch()
                } label: {
                    Image(systemName: "magnifyingglass")
                }
                .help("查找")
            }
        }
        .onAppear {
            model.handleSystemDarkChange(colorScheme == .dark)
        }
        .onChange(of: colorScheme) { _, newValue in
            model.handleSystemDarkChange(newValue == .dark)
        }
        .dropDestination(for: URL.self) { urls, _ in
            model.handleDroppedURLs(urls)
            return true
        } isTargeted: { targeted in
            dropTargeted = targeted
        }
        .overlay(alignment: .top) {
            if let message = model.infoMessage {
                Text(message)
                    .font(.system(size: 12, weight: .medium))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(.regularMaterial, in: Capsule())
                    .overlay(Capsule().stroke(Color.primary.opacity(0.08)))
                    .shadow(color: .black.opacity(0.14), radius: 10, y: 3)
                    .padding(.top, 10)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .overlay {
            if dropTargeted {
                RoundedRectangle(cornerRadius: 8)
                    .stroke(Color.accentColor, lineWidth: 2)
                    .padding(5)
                    .allowsHitTesting(false)
            }
        }
        .alert(
            "Inkfinch",
            isPresented: Binding(
                get: { model.errorMessage != nil },
                set: { visible in
                    if !visible { model.errorMessage = nil }
                }
            )
        ) {
            Button("好", role: .cancel) {
                model.errorMessage = nil
            }
        } message: {
            Text(model.errorMessage ?? "")
        }
        .animation(.easeOut(duration: 0.18), value: model.infoMessage)
    }
}

private struct TabStripView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        HStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 1) {
                    ForEach(model.tabs) { tab in
                        TabItem(tab: tab, active: tab.id == model.activeTabID)
                    }
                }
                .padding(.horizontal, 4)
            }
            Button {
                model.newTab()
            } label: {
                Image(systemName: "plus")
                    .font(.system(size: 11, weight: .medium))
                    .frame(width: 28, height: 28)
            }
            .buttonStyle(.plain)
            .help("新建标签页")
            .padding(.trailing, 6)
        }
        .frame(height: 36)
        .background(Color(nsColor: .windowBackgroundColor))
    }
}

private struct TabItem: View {
    @EnvironmentObject private var model: AppModel
    let tab: DocumentTab
    let active: Bool
    @State private var hovering = false

    var body: some View {
        HStack(spacing: 6) {
            if tab.isDirty {
                Circle()
                    .fill(Color.orange)
                    .frame(width: 6, height: 6)
            }
            Text(tab.name)
                .font(.system(size: 12.5, weight: active ? .medium : .regular))
                .lineLimit(1)
                .truncationMode(.middle)
            Button {
                model.closeTab(tab.id)
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 8.5, weight: .semibold))
                    .frame(width: 17, height: 17)
                    .background(
                        Circle().fill(
                            hovering || active
                                ? Color.primary.opacity(0.08)
                                : Color.clear
                        )
                    )
            }
            .buttonStyle(.plain)
            .opacity(hovering || active ? 1 : 0.45)
        }
        .padding(.leading, 10)
        .padding(.trailing, 5)
        .frame(height: 30)
        .frame(minWidth: 108, maxWidth: 190)
        .background(
            RoundedRectangle(cornerRadius: 6)
                .fill(active ? Color.accentColor.opacity(0.14) : Color.clear)
        )
        .contentShape(Rectangle())
        .onTapGesture {
            model.selectTab(tab.id)
            model.focusDocument()
        }
        .onHover { hovering = $0 }
        .help(tab.path ?? tab.name)
    }
}

private struct InkfinchSidebarView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 2) {
                SidebarTabButton(
                    icon: "folder",
                    title: "文件",
                    active: model.sidebarView == .files,
                    help: "文件"
                ) {
                    model.setSidebarView(.files)
                }
                SidebarTabButton(
                    icon: "doc.text",
                    title: "大纲",
                    active: model.sidebarView == .outline,
                    help: "大纲"
                ) {
                    model.setSidebarView(.outline)
                }
                SidebarTabButton(
                    icon: "magnifyingglass",
                    title: nil,
                    active: model.sidebarView == .search,
                    help: "搜索"
                ) {
                    model.setSidebarView(.search)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 8)
            .frame(height: 37)

            Divider()

            Group {
                switch model.sidebarView {
                case .outline:
                    OutlineSidebar()
                case .files:
                    FileSidebar()
                case .search:
                    SearchSidebar()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color(nsColor: .windowBackgroundColor))
    }
}

private struct SidebarTabButton: View {
    let icon: String
    let title: String?
    let active: Bool
    let help: String
    let action: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.system(size: 14))
                if let title {
                    Text(title)
                        .font(.system(size: 12, weight: active ? .medium : .regular))
                }
            }
            .foregroundStyle(active ? Color.primary : Color.secondary)
            .frame(height: 29)
            .padding(.horizontal, title == nil ? 8 : 7)
            .frame(minWidth: 30)
            .background(
                RoundedRectangle(cornerRadius: 4)
                    .fill(
                        active
                            ? Color.primary.opacity(0.08)
                            : hovering ? Color.primary.opacity(0.04) : Color.clear
                    )
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
        .help(help)
        .accessibilityLabel(help)
    }
}

private struct OutlineSidebar: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(spacing: 0) {
            SidebarPanelTitle("大纲")

            if model.activeOutline.isEmpty {
                SidebarEmptyState(
                    icon: "list.bullet.indent",
                    title: "当前文档没有标题"
                )
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 1) {
                        ForEach(model.activeOutline) { item in
                            Button {
                                model.jumpToHeading(item)
                            } label: {
                                Text(item.text)
                                    .font(.system(size: 12, weight: item.level == 1 ? .semibold : .regular))
                                    .foregroundStyle(item.level == 1 ? Color.primary : Color.secondary)
                                    .lineLimit(1)
                                    .truncationMode(.tail)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .padding(.vertical, 4)
                                    .padding(.leading, CGFloat(item.level - 1) * 13 + 6)
                                    .padding(.trailing, 6)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .help(item.text)
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 2)
                }
            }
        }
    }
}

private struct SidebarPanelTitle: View {
    let title: String

    init(_ title: String) {
        self.title = title
    }

    var body: some View {
        HStack {
            Text(title)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.secondary)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 15)
        .padding(.top, 11)
        .padding(.bottom, 6)
    }
}

private struct FileSidebar: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                Image(systemName: "folder")
                    .foregroundStyle(.secondary)
                Text(model.folderName)
                    .font(.system(size: 12.5, weight: .medium))
                    .lineLimit(1)
                Spacer()
                if model.folderLoading {
                    ProgressView()
                        .controlSize(.mini)
                        .help("正在读取文件夹")
                }
                Button {
                    model.openFolderPanel()
                } label: {
                    Image(systemName: "folder.badge.plus")
                }
                .buttonStyle(.borderless)
                .help("打开文件夹")
                Button {
                    model.refreshFolder()
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .buttonStyle(.borderless)
                .disabled(model.folderPath == nil)
                .help("刷新文件树")
            }
            .padding(.horizontal, 10)
            .frame(height: 34)

            Divider()

            if model.folderEntries.isEmpty && model.folderLoading {
                VStack(spacing: 8) {
                    ProgressView()
                        .controlSize(.small)
                    Text("正在读取文件夹…")
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if model.folderEntries.isEmpty {
                SidebarEmptyState(
                    icon: "folder",
                    title: "尚未打开文件夹",
                    actionTitle: "选择文件夹",
                    action: { model.openFolderPanel() }
                )
            } else {
                List {
                    OutlineGroup(model.folderEntries, children: \.optionalChildren) { node in
                        FileRow(node: node)
                    }
                }
                .listStyle(.sidebar)
                .scrollContentBackground(.hidden)
            }
        }
    }
}

private struct FileRow: View {
    @EnvironmentObject private var model: AppModel
    let node: FileNode

    var body: some View {
        switch node.kind {
        case .folder:
            Label(node.name, systemImage: "folder.fill")
                .font(.system(size: 12.5))
                .foregroundStyle(.primary)
        case .file:
            Button {
                _ = model.openFile(node.path, addRecent: true, silent: false)
            } label: {
                Label(node.name, systemImage: "doc.text")
                    .font(.system(size: 12.5))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .contextMenu {
                Button("在 Finder 中显示") {
                    NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: node.path)])
                }
                Button("刷新") {
                    model.refreshFolder()
                }
            }
        case .other:
            Label(node.name, systemImage: "doc")
                .font(.system(size: 12.5))
                .foregroundStyle(.tertiary)
        }
    }
}

private struct SearchSidebar: View {
    @EnvironmentObject private var model: AppModel
    @State private var replacement = ""
    @FocusState private var queryFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            SidebarPanelTitle("在文档中搜索")

            VStack(spacing: 7) {
                HStack(spacing: 6) {
                    TextField("查找当前文档", text: $model.searchQuery)
                        .textFieldStyle(.roundedBorder)
                        .focused($queryFocused)
                        .onSubmit {
                            model.findNext()
                        }
                    Text(resultSummary)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .frame(minWidth: 38, alignment: .trailing)
                }
                HStack(spacing: 6) {
                    TextField("替换为", text: $replacement)
                        .textFieldStyle(.roundedBorder)
                    Button("替换") {
                        model.replaceCurrent(with: replacement)
                    }
                    .disabled(model.searchMatches.isEmpty)
                    Button("全部") {
                        model.replaceAll(with: replacement)
                    }
                    .disabled(model.searchMatches.isEmpty)
                }
                HStack {
                    Spacer()
                    Button {
                        model.findPrevious()
                    } label: {
                        Image(systemName: "chevron.up")
                    }
                    .disabled(model.searchMatches.isEmpty)
                    .buttonStyle(.borderless)
                    .help("上一个")
                    Button {
                        model.findNext()
                    } label: {
                        Image(systemName: "chevron.down")
                    }
                    .disabled(model.searchMatches.isEmpty)
                    .buttonStyle(.borderless)
                    .help("下一个")
                }
            }
            .padding(10)

            Divider()

            if model.searchQuery.isEmpty {
                SidebarEmptyState(
                    icon: "magnifyingglass",
                    title: "输入关键词搜索当前文档"
                )
            } else if model.searchMatches.isEmpty {
                SidebarEmptyState(
                    icon: "magnifyingglass",
                    title: "没有找到匹配项"
                )
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 1) {
                        ForEach(Array(model.searchMatches.enumerated()), id: \.element.id) { index, match in
                            Button {
                                model.selectSearchMatch(index)
                            } label: {
                                HStack(alignment: .top, spacing: 8) {
                                    Text("\(match.line)")
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .foregroundStyle(.tertiary)
                                        .frame(width: 28, alignment: .trailing)
                                    Text(match.lineText.isEmpty ? " " : match.lineText)
                                        .font(.system(size: 12))
                                        .lineLimit(2)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                .padding(.vertical, 5)
                                .padding(.horizontal, 6)
                                .background(
                                    RoundedRectangle(cornerRadius: 5)
                                        .fill(
                                            index == model.searchIndex
                                                ? Color.accentColor.opacity(0.16)
                                                : Color.clear
                                        )
                                )
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(6)
                }
            }
        }
        .onAppear {
            if model.sidebarView == .search {
                DispatchQueue.main.async { queryFocused = true }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .inkfinchFocusSearch)) { _ in
            queryFocused = true
        }
    }

    private var resultSummary: String {
        if model.searchMatches.isEmpty { return "0" }
        return "\(model.searchIndex + 1)/\(model.searchMatches.count)"
    }
}

private struct SidebarEmptyState: View {
    let icon: String
    let title: String
    var actionTitle: String?
    var action: (() -> Void)?

    var body: some View {
        VStack(spacing: 9) {
            Image(systemName: icon)
                .font(.system(size: 24, weight: .light))
                .foregroundStyle(.tertiary)
            Text(title)
                .font(.system(size: 12.5))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(18)
    }
}

private struct DocumentPane: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var web: DocumentWebController

    var body: some View {
        ZStack {
            DocumentWebView()
            if !web.isReady {
                if let loadError = web.loadError {
                    VStack(spacing: 10) {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.system(size: 28, weight: .light))
                            .foregroundStyle(.orange)
                        Text(loadError)
                            .font(.system(size: 13))
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: 380)
                    }
                    .padding(24)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                } else {
                    ProgressView("正在加载文档渲染器…")
                        .controlSize(.small)
                }
            }
        }
        .background(Color(nsColor: .textBackgroundColor))
    }
}

private struct DocumentWebView: View {
    @EnvironmentObject private var web: DocumentWebController

    var body: some View {
        WebViewRepresentable(controller: web)
            .ignoresSafeArea(.container, edges: .bottom)
    }
}

private struct WebViewRepresentable: NSViewRepresentable {
    let controller: DocumentWebController

    func makeNSView(context: Context) -> WKWebView {
        controller.makeWebView()
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}

private struct StatusBarView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        let tab = model.activeTab
        HStack(spacing: 12) {
            Text(tab.path ?? tab.name)
                .lineLimit(1)
                .truncationMode(.middle)
                .foregroundStyle(.secondary)
            Spacer(minLength: 12)
            Text("行 \(tab.cursorLine)，列 \(tab.cursorColumn)")
                .monospacedDigit()
            Text("\(tab.words) 字")
                .monospacedDigit()
            Text("约 \(tab.readingMinutes) 分钟")
                .monospacedDigit()
            HStack(spacing: 5) {
                Circle()
                    .fill(tab.isDirty ? Color.orange : Color.green.opacity(0.8))
                    .frame(width: 6, height: 6)
                Text(tab.isDirty ? "已编辑" : "已保存")
            }
        }
        .font(.system(size: 11))
        .padding(.horizontal, 10)
        .frame(height: 24)
        .background(Color(nsColor: .windowBackgroundColor))
    }
}
