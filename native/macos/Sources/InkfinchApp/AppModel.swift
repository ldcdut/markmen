import AppKit
import Combine
import Foundation
import InkfinchCore
import UniformTypeIdentifiers

@MainActor
final class AppModel: NSObject, ObservableObject {
    @Published private(set) var tabs: [DocumentTab]
    @Published private(set) var activeTabID: String
    @Published private(set) var preferences: Preferences
    @Published private(set) var sidebarView: SidebarView
    @Published private(set) var showSidebar: Bool
    @Published private(set) var sourceMode = false
    @Published private(set) var activeOutline: [OutlineItem] = []
    @Published private(set) var folderEntries: [FileNode] = []
    @Published private(set) var folderLoading = false
    @Published private(set) var recentFiles: [String]
    @Published private(set) var recentFolders: [String]
    @Published private(set) var selectionHasText = false
    @Published private(set) var selectionLinkHref: String?
    @Published private(set) var rendererReady = false
    @Published private(set) var systemDark = false
    @Published private(set) var isCheckingForUpdates = false
    @Published var errorMessage: String?
    @Published var infoMessage: String?
    @Published var searchQuery = "" {
        didSet {
            guard !suppressSearchDidSet else { return }
            searchIndex = 0
            refreshSearch(sendFind: true)
        }
    }
    @Published private(set) var searchMatches: [SearchMatch] = []
    @Published private(set) var searchIndex = 0
    @Published private(set) var folderPath: String?

    let web: DocumentWebController
    let settingsStore: SettingsStore

    private let updateService: UpdateService
    private var autoSaveTasks: [String: Task<Void, Never>] = [:]
    private var folderLoadTask: Task<Void, Never>?
    private var folderLoadToken: UUID?
    private var settingsSaveTask: Task<Void, Never>?
    private var infoDismissTask: Task<Void, Never>?
    private var pendingHTMLExport: (requestID: String, destination: URL)?
    private var lastContextLink: String?
    private var launchArgumentsProcessed = false
    private var launchUpdateCheckScheduled = false
    private var smokeTestStarted = false
    private var suppressSearchDidSet = false
    private var lastUpdateCheckAt: Date?
    private weak var window: NSWindow?

    override init() {
        let store = SettingsStore()
        let loaded = store.load()
        let welcome = DocumentTab(
            id: "welcome",
            name: "欢迎使用.md",
            content: Self.welcomeMarkdown
        )
        self.settingsStore = store
        self.web = DocumentWebController()
        self.updateService = UpdateService()
        self.preferences = loaded.preferences
        self.sidebarView = loaded.preferences.sidebarView
        self.showSidebar = loaded.preferences.showSidebar
        self.tabs = [welcome]
        self.activeTabID = welcome.id
        self.recentFiles = loaded.recentFiles
        self.recentFolders = loaded.recentFolders
        self.folderPath = nil
        self.lastUpdateCheckAt = loaded.lastUpdateCheckAt
        super.init()

        web.onMessage = { [weak self] message in
            self?.handleRendererMessage(message)
        }
        scheduleSmokeFallbackIfNeeded()

        if !loaded.recentFiles.isEmpty {
            self.recentFiles = loaded.recentFiles
        }
        if let folder = loaded.lastFolder {
            loadFolder(folder, addRecent: false, selectFiles: false, silent: true)
        }
        if loaded.preferences.restoreSession, let lastFile = loaded.lastFile {
            _ = openFile(lastFile, addRecent: false, silent: true)
        }
        refreshDerivedState()
    }

    var activeTab: DocumentTab {
        tabs.first(where: { $0.id == activeTabID }) ?? tabs[0]
    }

    var dirtyCount: Int {
        tabs.filter(\.isDirty).count
    }

    var effectiveTheme: ThemeName {
        ThemeName.resolve(
            theme: preferences.theme,
            followSystem: preferences.followSystem,
            systemDark: systemDark
        )
    }

    var folderName: String {
        guard let folderPath else { return "未打开文件夹" }
        return PathUtilities.basename(folderPath)
    }

    var isActiveDirty: Bool {
        activeTab.isDirty
    }

    var currentReleaseTag: String {
        let environment = ProcessInfo.processInfo.environment
        if let override = environment["INKFINCH_RELEASE_TAG_OVERRIDE"],
           InkfinchReleaseVersion(override) != nil {
            return override
        }
        if let tag = Bundle.main.object(
            forInfoDictionaryKey: "InkfinchReleaseTag"
        ) as? String, InkfinchReleaseVersion(tag) != nil {
            return tag
        }
        return "v1.1.0-native.1"
    }

    func attach(window: NSWindow) {
        self.window = window
        window.setFrameAutosaveName("InkfinchMainWindow")
        window.minSize = NSSize(width: 760, height: 520)
        updateWindowChrome()
    }

    func connectAppDelegate(_ delegate: AppDelegate) {
        delegate.connect(model: self)
    }

    func handleSystemDarkChange(_ dark: Bool) {
        let changed = systemDark != dark
        systemDark = dark
        updateAppearance()
        if changed, preferences.followSystem {
            sendPreferences()
            persistSettings()
        }
    }

    func processLaunchArguments() {
        guard !launchArgumentsProcessed else { return }
        launchArgumentsProcessed = true
        let fileManager = FileManager.default
        for argument in CommandLine.arguments.dropFirst() {
            if argument.hasPrefix("-") || argument.hasPrefix("--") { continue }
            let url = URL(fileURLWithPath: argument)
                .standardizedFileURL
            var isDirectory: ObjCBool = false
            guard fileManager.fileExists(atPath: url.path, isDirectory: &isDirectory) else { continue }
            if isDirectory.boolValue {
                openFolder(url.path, addRecent: true, selectFiles: true, silent: true)
            } else {
                _ = openFile(url.path, addRecent: true, silent: true)
            }
        }
    }

    // MARK: - Updates

    func checkForUpdatesOnLaunchIfNeeded() {
        guard !launchUpdateCheckScheduled else { return }
        launchUpdateCheckScheduled = true
        guard preferences.autoCheckUpdates, !isCheckingForUpdates else { return }
        if let lastUpdateCheckAt {
            let elapsed = Date().timeIntervalSince(lastUpdateCheckAt)
            if elapsed >= 0, elapsed < 24 * 60 * 60 {
                return
            }
        }

        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            guard !Task.isCancelled, let self, self.preferences.autoCheckUpdates else {
                return
            }
            self.checkForUpdates(manual: false)
        }
    }

    func checkForUpdates(manual: Bool) {
        guard !isCheckingForUpdates else { return }
        if !manual {
            guard preferences.autoCheckUpdates else { return }
            if let lastUpdateCheckAt {
                let elapsed = Date().timeIntervalSince(lastUpdateCheckAt)
                if elapsed >= 0, elapsed < 24 * 60 * 60 {
                    return
                }
            }
        }

        isCheckingForUpdates = true
        let currentVersion = currentReleaseTag
        let service = updateService
        Task { @MainActor [weak self] in
            do {
                let outcome = try await service.checkForUpdates(
                    currentVersion: currentVersion
                )
                guard let self else { return }
                self.lastUpdateCheckAt = Date()
                self.scheduleSettingsSave()
                self.isCheckingForUpdates = false
                if !manual, !self.preferences.autoCheckUpdates {
                    return
                }
                self.handleUpdateOutcome(outcome, manual: manual)
            } catch {
                guard let self else { return }
                self.isCheckingForUpdates = false
                if manual {
                    self.showUpdateCheckError(error)
                }
            }
        }
    }

    private func handleUpdateOutcome(
        _ outcome: UpdateCheckOutcome,
        manual: Bool
    ) {
        switch outcome {
        case .available(let release):
            showAvailableUpdate(release)
        case .upToDate(let currentVersion):
            guard manual else { return }
            let alert = makeUpdateAlert(
                title: "检查更新",
                message: "当前已是最新版本（\(currentVersion)）。"
            )
            alert.runModal()
        case .noCompatibleRelease(let currentVersion):
            guard manual else { return }
            let alert = makeUpdateAlert(
                title: "检查更新",
                message: "暂未找到适用于 macOS Apple Silicon 的更新。\n\n当前版本：\(currentVersion)"
            )
            alert.addButton(withTitle: "打开 Releases")
            alert.addButton(withTitle: "好")
            if alert.runModal() == .alertFirstButtonReturn,
               let releasesURL = URL(
                string: "https://github.com/ldcdut/inkfinch/releases"
               ) {
                NSWorkspace.shared.open(releasesURL)
            }
        }
    }

    private func showAvailableUpdate(_ release: UpdateRelease) {
        var lines = [
            "当前版本：\(currentReleaseTag)",
            "最新版本：\(release.tagName)"
        ]
        let notes = formattedReleaseNotes(release.notes)
        if !notes.isEmpty {
            lines.append("")
            lines.append(notes)
        }
        lines.append("")
        lines.append("点击“下载更新”将打开 GitHub 上的 macOS 安装包下载页面。")

        let alert = makeUpdateAlert(
            title: "发现新版本 \(release.tagName)",
            message: lines.joined(separator: "\n")
        )
        alert.addButton(withTitle: "下载更新")
        alert.addButton(withTitle: "稍后")
        guard alert.runModal() == .alertFirstButtonReturn else { return }

        if NSWorkspace.shared.open(release.downloadURL) {
            showInfo("已在浏览器中打开更新下载页面")
        } else {
            showError("无法打开更新下载页面，请访问 GitHub Releases 手动下载。")
        }
    }

    private func showUpdateCheckError(_ error: Error) {
        let alert = makeUpdateAlert(
            title: "检查更新失败",
            message: updateErrorMessage(error)
        )
        alert.runModal()
    }

    private func makeUpdateAlert(title: String, message: String) -> NSAlert {
        let alert = NSAlert()
        alert.alertStyle = .informational
        alert.messageText = title
        alert.informativeText = message
        return alert
    }

    private func formattedReleaseNotes(_ rawNotes: String) -> String {
        let normalized = rawNotes
            .replacingOccurrences(of: "\r\n", with: "\n")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !normalized.isEmpty else { return "" }

        let cleaned = normalized
            .components(separatedBy: "\n")
            .map { line in
                line
                    .replacingOccurrences(
                        of: #"^#{1,6}\s+"#,
                        with: "",
                        options: .regularExpression
                    )
                    .replacingOccurrences(
                        of: #"^\s*[-*]\s+\[[ xX]\]\s+"#,
                        with: "• ",
                        options: .regularExpression
                    )
                    .replacingOccurrences(
                        of: #"^\s*[-*]\s+"#,
                        with: "• ",
                        options: .regularExpression
                    )
                    .trimmingCharacters(in: .whitespaces)
            }
            .filter { !$0.isEmpty }
            .prefix(10)
            .joined(separator: "\n")
        guard cleaned.count > 600 else { return cleaned }
        return String(cleaned.prefix(600)) + "…"
    }

    private func updateErrorMessage(_ error: Error) -> String {
        if let updateError = error as? UpdateCheckError {
            switch updateError {
            case .invalidCurrentVersion:
                return "当前版本信息无效，无法检查更新。"
            case .unexpectedStatus(let status) where status == 403 || status == 429:
                return "GitHub 暂时限制了更新请求，请稍后再试。"
            case .unexpectedStatus(let status) where status >= 500:
                return "GitHub 服务暂时不可用，请稍后再试。"
            case .unexpectedStatus:
                return "GitHub 返回了异常响应，请稍后再试。"
            case .malformedResponse:
                return "GitHub 返回了无法识别的更新信息。"
            }
        }
        if error is URLError {
            return "无法连接到 GitHub，请检查网络后重试。"
        }
        return "检查更新失败，请稍后重试。"
    }

    func handleDroppedURLs(_ urls: [URL]) {
        for url in urls {
            var isDirectory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else { continue }
            if isDirectory.boolValue {
                openFolder(url.path, addRecent: true, selectFiles: true, silent: false)
            } else {
                _ = openFile(url.path, addRecent: true, silent: false)
            }
        }
    }

    // MARK: - Documents and tabs

    @discardableResult
    func openFile(
        _ rawPath: String,
        addRecent: Bool = true,
        silent: Bool = false
    ) -> Bool {
        let path = URL(fileURLWithPath: rawPath).standardizedFileURL.path
        if let existing = tabs.first(where: { $0.path == path }) {
            selectTab(existing.id)
            return true
        }
        do {
            let content = try FileSystemService.readDocument(at: path)
            let words = MarkdownAnalysis.wordCount(content)
            let tab = DocumentTab(
                path: path,
                name: PathUtilities.basename(path),
                content: content,
                words: words,
                readingMinutes: MarkdownAnalysis.readingMinutes(for: words)
            )
            tabs = DocumentSession.openingFile(tab, in: tabs)
            activeTabID = tab.id
            if addRecent {
                recentFiles.removeAll(where: { $0 == path })
                recentFiles.insert(path, at: 0)
                recentFiles = Array(recentFiles.prefix(12))
            }
            if folderPath == nil {
                loadFolder(
                    PathUtilities.parentDirectory(path),
                    addRecent: false,
                    selectFiles: false,
                    silent: true
                )
            } else if let folderPath,
                      !path.hasPrefix(folderPath.hasSuffix("/") ? folderPath : "\(folderPath)/") {
                loadFolder(
                    PathUtilities.parentDirectory(path),
                    addRecent: false,
                    selectFiles: false,
                    silent: true
                )
            }
            refreshDerivedState()
            updateWindowChrome()
            sendOpenDocument()
            scheduleSettingsSave()
            return true
        } catch {
            if !silent {
                showError("无法打开文件：\(error.localizedDescription)")
            }
            return false
        }
    }

    func openFilePanel() {
        let panel = NSOpenPanel()
        panel.title = "打开 Markdown 文件"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = true
        panel.allowedContentTypes = [.plainText]
        panel.allowsOtherFileTypes = true
        if panel.runModal() == .OK {
            for url in panel.urls {
                _ = openFile(url.path, addRecent: true, silent: false)
            }
        }
    }

    func openFolderPanel() {
        let panel = NSOpenPanel()
        panel.title = "打开文件夹"
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        if panel.runModal() == .OK, let url = panel.url {
            openFolder(url.path, addRecent: true, selectFiles: true, silent: false)
        }
    }

    func openFolder(
        _ path: String,
        addRecent: Bool = true,
        selectFiles: Bool = true,
        silent: Bool = false
    ) {
        loadFolder(path, addRecent: addRecent, selectFiles: selectFiles, silent: silent)
    }

    func newTab() {
        let tab = DocumentTab()
        tabs.append(tab)
        activeTabID = tab.id
        refreshDerivedState()
        updateWindowChrome()
        sendOpenDocument()
        scheduleSettingsSave()
    }

    func selectTab(_ id: String) {
        guard tabs.contains(where: { $0.id == id }), activeTabID != id else { return }
        activeTabID = id
        refreshDerivedState()
        updateWindowChrome()
        sendOpenDocument()
        scheduleSettingsSave()
    }

    func closeTab(_ id: String) {
        guard let tab = tabs.first(where: { $0.id == id }) else { return }
        if tab.isDirty {
            switch confirmSaveChanges(for: tab) {
            case .cancel:
                return
            case .save:
                guard saveTab(id: id, forceSaveAs: false) else { return }
            case .discard:
                break
            }
        }
        autoSaveTasks[id]?.cancel()
        autoSaveTasks.removeValue(forKey: id)
        let closed = DocumentSession.closingTab(
            id,
            from: tabs,
            activeTabID: activeTabID
        )
        tabs = closed.tabs
        activeTabID = closed.activeTabID
        refreshDerivedState()
        updateWindowChrome()
        sendOpenDocument()
        scheduleSettingsSave()
    }

    func closeActiveTab() {
        closeTab(activeTabID)
    }

    func saveActiveDocument() {
        _ = saveTab(id: activeTabID, forceSaveAs: false)
    }

    func saveActiveDocumentAs() {
        _ = saveTab(id: activeTabID, forceSaveAs: true)
    }

    @discardableResult
    private func saveTab(id: String, forceSaveAs: Bool) -> Bool {
        guard let index = tabs.firstIndex(where: { $0.id == id }) else { return false }
        var tab = tabs[index]
        let previousPath = tab.path
        var destination: URL?

        if forceSaveAs || tab.path == nil {
            let panel = NSSavePanel()
            panel.title = forceSaveAs ? "另存为" : "保存文档"
            panel.nameFieldStringValue = tab.name.isEmpty ? "未命名.md" : tab.name
            panel.canCreateDirectories = true
            panel.isExtensionHidden = false
            if let markdownType = UTType(filenameExtension: "md") {
                panel.allowedContentTypes = [markdownType]
            } else {
                panel.allowedContentTypes = [.plainText]
            }
            guard panel.runModal() == .OK, var url = panel.url else { return false }
            if url.pathExtension.isEmpty {
                url.appendPathExtension("md")
            }
            destination = url
        } else if let path = tab.path {
            destination = URL(fileURLWithPath: path)
        }

        guard let destination else { return false }
        do {
            try FileSystemService.writeAtomic(tab.content, to: destination.path)
            tab.path = destination.path
            tab.name = destination.lastPathComponent
            tab.savedContent = tab.content
            tabs[index] = tab
            recentFiles.removeAll(where: { $0 == destination.path })
            recentFiles.insert(destination.path, at: 0)
            recentFiles = Array(recentFiles.prefix(12))
            if activeTabID == id {
                updateWindowChrome()
                if previousPath != destination.path {
                    sendOpenDocument()
                }
            }
            scheduleSettingsSave()
            showInfo("已保存 \(destination.lastPathComponent)")
            return true
        } catch {
            showError("保存失败：\(error.localizedDescription)")
            return false
        }
    }

    func saveAllDocuments() -> Bool {
        for tab in tabs where tab.isDirty {
            if !saveTab(id: tab.id, forceSaveAs: false) {
                return false
            }
        }
        return true
    }

    func confirmTermination() -> Bool {
        let dirtyTabs = tabs.filter(\.isDirty)
        guard !dirtyTabs.isEmpty else { return true }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "有未保存的更改"
        alert.informativeText = "以下文档尚未保存：\(dirtyTabs.map(\.name).joined(separator: "、"))"
        alert.addButton(withTitle: "保存并退出")
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "不保存")
        switch alert.runModal() {
        case .alertFirstButtonReturn:
            return saveAllDocuments()
        case .alertSecondButtonReturn:
            return false
        default:
            return true
        }
    }

    private enum CloseChoice {
        case save
        case discard
        case cancel
    }

    private func confirmSaveChanges(for tab: DocumentTab) -> CloseChoice {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "保存对“\(tab.name)”的更改？"
        alert.informativeText = "如果不保存，最近的更改将丢失。"
        alert.addButton(withTitle: "保存")
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "不保存")
        switch alert.runModal() {
        case .alertFirstButtonReturn:
            return .save
        case .alertSecondButtonReturn:
            return .cancel
        default:
            return .discard
        }
    }

    // MARK: - Folder and search

    private func loadFolder(
        _ path: String,
        addRecent: Bool,
        selectFiles: Bool,
        silent: Bool
    ) {
        let normalizedPath = URL(fileURLWithPath: path).standardizedFileURL.path
        folderLoadTask?.cancel()
        let token = UUID()
        folderLoadToken = token
        folderLoading = true

        folderLoadTask = Task { [weak self] in
            do {
                let entries = try await FileSystemService.folderTreeAsync(
                    at: normalizedPath
                )
                guard !Task.isCancelled,
                      let self,
                      self.folderLoadToken == token else { return }
                self.folderPath = normalizedPath
                self.folderEntries = entries
                self.folderLoading = false
                self.folderLoadTask = nil
                if addRecent {
                    self.recentFolders.removeAll(where: { $0 == normalizedPath })
                    self.recentFolders.insert(normalizedPath, at: 0)
                    self.recentFolders = Array(self.recentFolders.prefix(8))
                }
                if selectFiles {
                    self.setSidebarView(.files)
                    self.setShowSidebar(true)
                }
                self.scheduleSettingsSave()
            } catch is CancellationError {
                guard let self, self.folderLoadToken == token else { return }
                self.folderLoading = false
                self.folderLoadTask = nil
            } catch {
                guard !Task.isCancelled,
                      let self,
                      self.folderLoadToken == token else { return }
                self.folderLoading = false
                self.folderLoadTask = nil
                if !silent {
                    self.showError("无法打开文件夹：\(error.localizedDescription)")
                }
            }
        }
    }

    func refreshFolder() {
        guard let folderPath else { return }
        loadFolder(folderPath, addRecent: false, selectFiles: false, silent: false)
    }

    func setSidebarView(_ view: SidebarView) {
        guard sidebarView != view || preferences.sidebarView != view else { return }
        sidebarView = view
        preferences.sidebarView = view
        sendPreferences()
        scheduleSettingsSave()
    }

    func setShowSidebar(_ visible: Bool) {
        guard showSidebar != visible || preferences.showSidebar != visible else { return }
        showSidebar = visible
        preferences.showSidebar = visible
        sendPreferences()
        scheduleSettingsSave()
        updateWindowChrome()
    }

    func toggleSidebar() {
        setShowSidebar(!showSidebar)
    }

    func showSearch() {
        setSidebarView(.search)
        setShowSidebar(true)
        NotificationCenter.default.post(name: .inkfinchFocusSearch, object: nil)
    }

    func selectSearchMatch(_ index: Int) {
        guard searchMatches.indices.contains(index) else { return }
        searchIndex = index
        web.send([
            "type": "find",
            "query": searchQuery,
            "occurrenceIndex": index
        ])
    }

    func findNext() {
        guard !searchMatches.isEmpty else { return }
        let next = (searchIndex + 1) % searchMatches.count
        selectSearchMatch(next)
    }

    func findPrevious() {
        guard !searchMatches.isEmpty else { return }
        let previous = (searchIndex - 1 + searchMatches.count) % searchMatches.count
        selectSearchMatch(previous)
    }

    func replaceCurrent(with replacement: String) {
        guard !searchQuery.isEmpty else { return }
        web.send([
            "type": "replace",
            "query": searchQuery,
            "replacement": replacement,
            "occurrenceIndex": searchIndex,
            "all": false
        ])
    }

    func replaceAll(with replacement: String) {
        guard !searchQuery.isEmpty else { return }
        web.send([
            "type": "replace",
            "query": searchQuery,
            "replacement": replacement,
            "occurrenceIndex": 0,
            "all": true
        ])
    }

    private func refreshSearch(sendFind: Bool) {
        let matches = MarkdownAnalysis.search(in: activeTab.content, query: searchQuery)
        searchMatches = matches
        if matches.isEmpty {
            searchIndex = 0
            return
        }
        searchIndex = min(max(0, searchIndex), matches.count - 1)
        if sendFind {
            selectSearchMatch(searchIndex)
        }
    }

    // MARK: - Renderer commands and events

    func toggleSourceMode() {
        sourceMode.toggle()
        web.send(["type": "setSourceMode", "sourceMode": sourceMode])
    }

    func setSourceMode(_ enabled: Bool) {
        guard sourceMode != enabled else { return }
        sourceMode = enabled
        web.send(["type": "setSourceMode", "sourceMode": sourceMode])
    }

    func sendFormat(_ command: String) {
        web.send(["type": "format", "command": command])
    }

    func insertMathBlock() {
        web.send(["type": "insertMathBlock"])
    }

    func undo() {
        web.send(["type": "undo"])
    }

    func redo() {
        web.send(["type": "redo"])
    }

    func focusDocument() {
        web.send(["type": "focus"])
    }

    func jumpToHeading(_ item: OutlineItem) {
        web.send([
            "type": "scrollToHeading",
            "headingIndex": item.headingIndex
        ])
    }

    func updatePreferences(_ update: (inout Preferences) -> Void) {
        let previousAutoSave = preferences.autoSave
        var next = preferences
        update(&next)
        next.theme = ThemeName.normalize(next.theme.rawValue)
        next.fontSize = min(max(next.fontSize, 11), 30)
        next.contentWidth = min(max(next.contentWidth, 520), 1200)
        preferences = next
        sidebarView = next.sidebarView
        showSidebar = next.showSidebar
        if !next.autoSave {
            cancelAllAutoSaveTasks()
        } else if !previousAutoSave {
            for tab in tabs {
                scheduleAutoSave(for: tab.id)
            }
        }
        updateAppearance()
        sendPreferences()
        scheduleSettingsSave()
        updateWindowChrome()
    }

    func resetPreferences() {
        updatePreferences { next in
            next = Preferences()
        }
    }

    private func sendOpenDocument() {
        let tab = activeTab
        let document: [String: Any] = [
            "id": tab.id,
            "path": tab.path ?? NSNull(),
            "markdown": tab.content,
            "readOnly": false,
            "preferences": rendererPreferences()
        ]
        web.send([
            "type": "openDocument",
            "document": document
        ])
    }

    private func sendPreferences() {
        web.send([
            "type": "setPreferences",
            "preferences": rendererPreferences()
        ])
    }

    private func rendererPreferences() -> [String: Any] {
        [
            "theme": effectiveTheme.rawValue,
            "fontSize": preferences.fontSize,
            "contentWidth": preferences.contentWidth,
            "autoPair": preferences.autoPair,
            "smartQuotes": preferences.smartQuotes,
            "spellCheck": preferences.spellCheck,
            "sourceMode": sourceMode,
            "focusMode": false
        ]
    }

    private func handleRendererMessage(_ message: [String: Any]) {
        guard let type = message["type"] as? String else { return }
        switch type {
        case "ready":
            rendererReady = true
            sendOpenDocument()
            if sourceMode {
                web.send(["type": "setSourceMode", "sourceMode": true])
            }
            beginSmokeTestIfRequested()
        case "documentChanged":
            guard let documentID = message["documentId"] as? String,
                  documentID == activeTabID,
                  let markdown = message["markdown"] as? String else { return }
            updateActiveMarkdown(markdown)
        case "cursorChanged":
            guard let documentID = message["documentId"] as? String,
                  documentID == activeTabID else { return }
            updateCursor(message)
        case "outlineChanged":
            guard let documentID = message["documentId"] as? String,
                  documentID == activeTabID,
                  let rawOutline = message["outline"] as? [[String: Any]] else { return }
            activeOutline = rawOutline.compactMap { entry in
                guard let line = intValue(entry["line"]),
                      let index = intValue(entry["headingIndex"]),
                      let level = intValue(entry["level"]),
                      let text = entry["text"] as? String else { return nil }
                return OutlineItem(line: line, headingIndex: index, level: level, text: text)
            }
        case "selectionChanged":
            selectionHasText = (message["hasSelection"] as? Bool) ?? false
            selectionLinkHref = message["linkHref"] as? String
        case "linkClicked":
            if let url = message["url"] as? String {
                handleLink(url)
            }
        case "contextMenu":
            showContextMenu(message)
        case "findResult":
            if let index = intValue(message["occurrenceIndex"]),
               searchMatches.indices.contains(index) {
                searchIndex = index
            }
        case "exportReady":
            handleExportReady(message)
        case "request":
            handleRendererRequest(message)
        case "error":
            showError((message["message"] as? String) ?? "文档渲染器发生错误")
        default:
            break
        }
    }

    private func updateActiveMarkdown(_ markdown: String) {
        guard let index = tabs.firstIndex(where: { $0.id == activeTabID }) else { return }
        var tab = tabs[index]
        guard tab.content != markdown else { return }
        tab.content = markdown
        tab.words = MarkdownAnalysis.wordCount(markdown)
        tab.readingMinutes = MarkdownAnalysis.readingMinutes(for: tab.words)
        tabs[index] = tab
        activeOutline = MarkdownAnalysis.outline(in: markdown)
        refreshSearch(sendFind: false)
        updateWindowChrome()
        scheduleAutoSave(for: tab.id)
    }

    private func updateCursor(_ message: [String: Any]) {
        guard let index = tabs.firstIndex(where: { $0.id == activeTabID }) else { return }
        var tab = tabs[index]
        if let line = intValue(message["line"]) { tab.cursorLine = max(1, line) }
        if let column = intValue(message["column"]) { tab.cursorColumn = max(1, column) }
        if let words = intValue(message["words"]) { tab.words = max(0, words) }
        if let minutes = intValue(message["readingMinutes"]) {
            tab.readingMinutes = max(1, minutes)
        }
        tabs[index] = tab
    }

    private func handleRendererRequest(_ message: [String: Any]) {
        guard let requestID = message["requestId"] as? String,
              let method = message["method"] as? String else { return }
        let params = message["params"] as? [String: Any] ?? [:]
        switch method {
        case "saveImage":
            do {
                let documentPath: String?
                if let value = params["documentPath"] as? String, !value.isEmpty {
                    documentPath = value
                } else {
                    documentPath = nil
                }
                let result = try FileSystemService.saveImage(
                    base64: params["base64"] as? String ?? "",
                    extension: params["extension"] as? String ?? "png",
                    name: params["name"] as? String ?? "image",
                    documentPath: documentPath,
                    fallbackDirectory: settingsStore.applicationSupportDirectory
                )
                sendRendererResponse(
                    requestID: requestID,
                    ok: true,
                    value: [
                        "path": result.path,
                        "relativePath": result.relativePath
                    ]
                )
                refreshFolder()
            } catch {
                sendRendererResponse(
                    requestID: requestID,
                    ok: false,
                    error: error.localizedDescription
                )
            }
        case "readFileDataUrl":
            guard let path = params["path"] as? String,
                  PathUtilities.isSupportedImage(path) else {
                sendRendererResponse(
                    requestID: requestID,
                    ok: false,
                    error: "不支持的图片格式"
                )
                return
            }
            do {
                let data = try Data(contentsOf: URL(fileURLWithPath: path))
                let mime = FileSystemService.mimeType(for: path)
                sendRendererResponse(
                    requestID: requestID,
                    ok: true,
                    value: ["dataUrl": "data:\(mime);base64,\(data.base64EncodedString())"]
                )
            } catch {
                sendRendererResponse(
                    requestID: requestID,
                    ok: false,
                    error: error.localizedDescription
                )
            }
        default:
            sendRendererResponse(
                requestID: requestID,
                ok: false,
                error: "不支持的原生请求：\(method)"
            )
        }
    }

    private func sendRendererResponse(
        requestID: String,
        ok: Bool,
        value: Any? = nil,
        error: String? = nil
    ) {
        var message: [String: Any] = [
            "type": "response",
            "requestId": requestID,
            "ok": ok
        ]
        if ok {
            message["value"] = value ?? NSNull()
        } else {
            message["error"] = error ?? "未知错误"
        }
        web.send(message)
    }

    private func handleLink(_ rawURL: String) {
        let trimmed = rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if let url = URL(string: trimmed),
           ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") {
            NSWorkspace.shared.open(url)
            return
        }
        let pathPart = trimmed.split(separator: "#", maxSplits: 1).first.map(String.init) ?? trimmed
        if let localPath = PathUtilities.resolveAssetPath(
            documentPath: activeTab.path,
            src: pathPart
        ), PathUtilities.isSupportedDocument(localPath) {
            _ = openFile(localPath, addRecent: true, silent: false)
        }
    }

    private func intValue(_ value: Any?) -> Int? {
        if let number = value as? NSNumber { return number.intValue }
        if let int = value as? Int { return int }
        if let string = value as? String { return Int(string) }
        return nil
    }

    // MARK: - Export and print

    func exportHTML() {
        guard rendererReady else {
            showError("文档尚未准备好，请稍后再试")
            return
        }
        let panel = NSSavePanel()
        panel.title = "导出 HTML"
        panel.nameFieldStringValue = exportName(extension: "html")
        panel.allowedContentTypes = [.html]
        panel.canCreateDirectories = true
        guard panel.runModal() == .OK, let url = panel.url else { return }
        let requestID = UUID().uuidString
        pendingHTMLExport = (requestID, url)
        web.send([
            "type": "requestExportHtml",
            "requestId": requestID
        ])
    }

    private func handleExportReady(_ message: [String: Any]) {
        guard let requestID = message["requestId"] as? String,
              let pending = pendingHTMLExport,
              pending.requestID == requestID else { return }
        pendingHTMLExport = nil
        let ok = (message["ok"] as? Bool) ?? false
        if !ok {
            let errorMessage = (message["error"] as? String) ?? "导出 HTML 失败"
            showError(errorMessage)
            finishSmokeExportIfNeeded(success: false, message: errorMessage)
            return
        }
        guard let html = message["html"] as? String else {
            showError("导出内容为空")
            finishSmokeExportIfNeeded(success: false, message: "导出内容为空")
            return
        }
        do {
            try writeDataAtomic(Data(html.utf8), to: pending.destination)
            showInfo("已导出 \(pending.destination.lastPathComponent)")
            finishSmokeExportIfNeeded(success: true, message: pending.destination.path)
        } catch {
            showError("导出失败：\(error.localizedDescription)")
            finishSmokeExportIfNeeded(success: false, message: error.localizedDescription)
        }
    }

    func exportPDF() {
        guard rendererReady else {
            showError("文档尚未准备好，请稍后再试")
            return
        }
        let panel = NSSavePanel()
        panel.title = "导出 PDF"
        panel.nameFieldStringValue = exportName(extension: "pdf")
        panel.allowedContentTypes = [.pdf]
        panel.canCreateDirectories = true
        guard panel.runModal() == .OK, let url = panel.url else { return }
        Task { @MainActor in
            do {
                let data = try await web.createPDF()
                try writeDataAtomic(data, to: url)
                showInfo("已导出 \(url.lastPathComponent)")
            } catch {
                showError("导出 PDF 失败：\(error.localizedDescription)")
            }
        }
    }

    private func writeDataAtomic(_ data: Data, to url: URL) throws {
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try data.write(to: url, options: .atomic)
    }

    private func exportName(extension fileExtension: String) -> String {
        let base = (activeTab.name as NSString).deletingPathExtension
        return "\(base.isEmpty ? "Inkfinch" : base).\(fileExtension)"
    }

    func printDocument() {
        guard rendererReady else {
            showError("文档尚未准备好，请稍后再试")
            return
        }
        web.printDocument()
    }

    // MARK: - Context menu and appearance

    private func showContextMenu(_ message: [String: Any]) {
        guard let webView = web.webView else { return }
        let x = CGFloat((message["x"] as? NSNumber)?.doubleValue ?? 0)
        let y = CGFloat((message["y"] as? NSNumber)?.doubleValue ?? 0)
        lastContextLink = message["linkHref"] as? String

        let menu = NSMenu()
        menu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "")
        menu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "")
        menu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "")
        menu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "")
        menu.addItem(.separator())

        addContextFormat("加粗", command: "bold", to: menu)
        addContextFormat("斜体", command: "italic", to: menu)
        addContextFormat("下划线", command: "underline", to: menu)
        addContextFormat("代码", command: "code", to: menu)
        addContextFormat("超链接", command: "link", to: menu)
        menu.addItem(.separator())
        addContextFormat("段落", command: "paragraph", to: menu)
        addContextFormat("一级标题", command: "heading1", to: menu)
        addContextFormat("二级标题", command: "heading2", to: menu)
        addContextFormat("引用", command: "blockquote", to: menu)
        addContextFormat("代码块", command: "codeBlock", to: menu)
        addContextFormat("无序列表", command: "bulletList", to: menu)
        addContextFormat("有序列表", command: "orderedList", to: menu)
        addContextFormat("任务列表", command: "taskList", to: menu)
        addContextFormat("公式块", command: "mathBlock", to: menu)

        if let link = lastContextLink, !link.isEmpty {
            menu.addItem(.separator())
            let item = NSMenuItem(
                title: "打开链接",
                action: #selector(handleContextLink(_:)),
                keyEquivalent: ""
            )
            item.target = self
            menu.addItem(item)
        }

        let height = webView.bounds.height
        let point = NSPoint(x: x, y: max(0, height - y))
        menu.popUp(positioning: nil, at: point, in: webView)
    }

    private func addContextFormat(_ title: String, command: String, to menu: NSMenu) {
        let item = NSMenuItem(
            title: title,
            action: #selector(handleContextFormat(_:)),
            keyEquivalent: ""
        )
        item.target = self
        item.representedObject = command
        menu.addItem(item)
    }

    @objc private func handleContextFormat(_ sender: NSMenuItem) {
        guard let command = sender.representedObject as? String else { return }
        if command == "mathBlock" {
            insertMathBlock()
        } else {
            sendFormat(command)
        }
    }

    @objc private func handleContextLink(_ sender: NSMenuItem) {
        guard let link = lastContextLink else { return }
        handleLink(link)
    }

    private func updateAppearance() {
        guard let application = NSApp else { return }
        if preferences.followSystem {
            application.appearance = nil
        } else {
            application.appearance = NSAppearance(
                named: effectiveTheme.isDark ? .darkAqua : .aqua
            )
        }
    }

    // MARK: - Persistence and derived state

    private func refreshDerivedState() {
        let tab = activeTab
        activeOutline = MarkdownAnalysis.outline(in: tab.content)
        refreshSearch(sendFind: false)
    }

    private func scheduleAutoSave(for tabID: String) {
        autoSaveTasks[tabID]?.cancel()
        autoSaveTasks.removeValue(forKey: tabID)
        guard let tab = tabs.first(where: { $0.id == tabID }),
              DocumentSession.shouldAutoSave(tab, enabled: preferences.autoSave) else {
            return
        }
        let expectedContent = tab.content
        autoSaveTasks[tabID] = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 900_000_000)
            guard !Task.isCancelled else { return }
            await MainActor.run {
                guard self?.preferences.autoSave == true else { return }
                self?.performAutoSave(tabID: tabID, expectedContent: expectedContent)
            }
        }
    }

    private func performAutoSave(tabID: String, expectedContent: String) {
        autoSaveTasks.removeValue(forKey: tabID)
        guard preferences.autoSave else { return }
        guard let index = tabs.firstIndex(where: { $0.id == tabID }) else { return }
        let tab = tabs[index]
        guard DocumentSession.shouldAutoSave(tab, enabled: preferences.autoSave),
              tab.content == expectedContent,
              let path = tab.path else { return }
        do {
            try FileSystemService.writeAtomic(expectedContent, to: path)
            if let currentIndex = tabs.firstIndex(where: { $0.id == tabID }) {
                var current = tabs[currentIndex]
                if current.content == expectedContent {
                    current.savedContent = expectedContent
                    tabs[currentIndex] = current
                }
            }
            if activeTabID == tabID {
                updateWindowChrome()
            }
            scheduleSettingsSave()
        } catch {
            showError("自动保存失败：\(error.localizedDescription)")
        }
    }

    private func cancelAllAutoSaveTasks() {
        for task in autoSaveTasks.values {
            task.cancel()
        }
        autoSaveTasks.removeAll()
    }

    private func scheduleSettingsSave() {
        settingsSaveTask?.cancel()
        settingsSaveTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            await MainActor.run {
                self?.persistSettings()
            }
        }
    }

    func persistSettings() {
        settingsSaveTask?.cancel()
        settingsSaveTask = nil
        let settings = AppSettings(
            recentFiles: recentFiles,
            recentFolders: recentFolders,
            lastFolder: folderPath,
            lastFile: DocumentSession.lastFile(
                activeTabID: activeTabID,
                tabs: tabs
            ),
            lastUpdateCheckAt: lastUpdateCheckAt,
            preferences: preferences
        )
        do {
            try settingsStore.save(settings)
        } catch {
            showError("保存设置失败：\(error.localizedDescription)")
        }
    }

    func flushSettings() {
        persistSettings()
    }

    private func updateWindowChrome() {
        guard let window else { return }
        let tab = activeTab
        window.title = "\(tab.name)\(tab.isDirty ? " — 已编辑" : "") · Inkfinch"
        window.isDocumentEdited = tab.isDirty
        window.representedURL = tab.path.map { URL(fileURLWithPath: $0) }
    }

    private func showError(_ message: String) {
        errorMessage = message
    }

    private func showInfo(_ message: String) {
        infoMessage = message
        infoDismissTask?.cancel()
        infoDismissTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 2_400_000_000)
            guard !Task.isCancelled else { return }
            await MainActor.run {
                if self?.infoMessage == message {
                    self?.infoMessage = nil
                }
            }
        }
    }

    private func beginSmokeTestIfRequested() {
        let environment = ProcessInfo.processInfo.environment
        guard environment["INKFINCH_SMOKE_TEST"] == "1", !smokeTestStarted else { return }
        smokeTestStarted = true
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_800_000_000)
            do {
                let probe = """
                JSON.stringify({
                  bridge: typeof window.InkfinchNative?.receive === "function",
                  editor: Boolean(document.querySelector(".markdown-prose")),
                  heading: document.querySelector(".markdown-prose h1")?.textContent ?? null,
                  activeTheme: document.documentElement.dataset.theme ?? null,
                  title: document.title
                })
                """
                let raw = try await web.evaluateJavaScript(probe)
                let result = raw as? String ?? "{}"
                if let outputPath = environment["INKFINCH_SMOKE_OUTPUT"], !outputPath.isEmpty {
                    try? result.write(
                        toFile: outputPath,
                        atomically: true,
                        encoding: .utf8
                    )
                }
                print("INKFINCH_SMOKE_OK \(result)")
                fflush(stdout)
                if let exportPath = environment["INKFINCH_SMOKE_EXPORT_OUTPUT"],
                   !exportPath.isEmpty {
                    let requestID = UUID().uuidString
                    pendingHTMLExport = (
                        requestID,
                        URL(fileURLWithPath: exportPath)
                    )
                    web.send([
                        "type": "requestExportHtml",
                        "requestId": requestID
                    ])
                    return
                }
                NSApp.terminate(nil)
            } catch {
                print("INKFINCH_SMOKE_FAILED \(error.localizedDescription)")
                fflush(stdout)
                NSApp.terminate(nil)
            }
        }
    }

    private func finishSmokeExportIfNeeded(success: Bool, message: String) {
        let environment = ProcessInfo.processInfo.environment
        guard environment["INKFINCH_SMOKE_TEST"] == "1",
              let outputPath = environment["INKFINCH_SMOKE_EXPORT_OUTPUT"],
              !outputPath.isEmpty else { return }
        print(
            success
                ? "INKFINCH_SMOKE_EXPORT_OK \(message)"
                : "INKFINCH_SMOKE_EXPORT_FAILED \(message)"
        )
        fflush(stdout)
        NSApp.terminate(nil)
    }

    private func scheduleSmokeFallbackIfNeeded() {
        let environment = ProcessInfo.processInfo.environment
        guard environment["INKFINCH_SMOKE_TEST"] == "1" else { return }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 6_000_000_000)
            guard !smokeTestStarted else { return }
            smokeTestStarted = true
            let diagnostics = await web.diagnostics()
            if let outputPath = environment["INKFINCH_SMOKE_OUTPUT"], !outputPath.isEmpty {
                try? diagnostics.write(
                    toFile: outputPath,
                    atomically: true,
                    encoding: .utf8
                )
            }
            print("INKFINCH_SMOKE_DIAGNOSTICS \(diagnostics)")
            fflush(stdout)
            NSApp.terminate(nil)
        }
    }

    static let welcomeMarkdown = """
    # 欢迎使用 Inkfinch

    Inkfinch（墨雀）是一款专注、安静、完全本地的 Markdown 阅读器。

    ## 开始阅读

    使用 `⌘ O` 打开文件，或把 Markdown 文件拖入窗口。

    - 原生 macOS 窗口、菜单、文件树与设置
    - 文件与图片始终留在本机
    - 支持表格、任务列表、代码块、数学公式与 Mermaid

    > 你的文字属于你。Inkfinch 没有账户，没有订阅，也没有云同步依赖。

    ## 常用语法

    输入 **加粗**、*斜体*、~~删除线~~ 或 `行内代码`，就可以看到内容自然成形。

    ```javascript
    const editor = "local-first";
    console.log(editor);
    ```

    | 功能 | 快捷键 | 说明 |
    | --- | --- | --- |
    | 新建 | ⌘ N | 创建新文档 |
    | 打开 | ⌘ O | 打开本地文件 |
    | 保存 | ⌘ S | 保存到磁盘 |
    | 查找 | ⌘ F | 搜索当前文档 |

    - [x] 打开 Inkfinch
    - [ ] 写下第一段文字
    - [ ] 导出为 PDF

    ---

    从左侧大纲快速跳转，或按 `⇧ ⌘ L` 收好侧边栏。
    """
}

extension Notification.Name {
    static let inkfinchFocusSearch = Notification.Name("io.inkfinch.focusSearch")
}
