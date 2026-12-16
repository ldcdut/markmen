import XCTest
@testable import InkfinchCore

final class InkfinchCoreTests: XCTestCase {
    private struct CoreFixtures: Decodable {
        struct OutlineCase: Decodable {
            let name: String
            let markdown: String
            let expected: [ExpectedOutline]
        }
        struct ExpectedOutline: Decodable {
            let line: Int
            let headingIndex: Int
            let level: Int
            let text: String
        }
        struct SearchCase: Decodable {
            let name: String
            let source: String
            let query: String
            let expected: [ExpectedSearch]
        }
        struct ExpectedSearch: Decodable {
            let line: Int
            let column: Int
            let length: Int
            let offset: Int
        }
        struct WordCountCase: Decodable {
            let name: String
            let markdown: String
            let expected: Int
        }
        struct ThemeCase: Decodable {
            let theme: String
            let followSystem: Bool
            let systemDark: Bool
            let expected: String
        }
        struct AssetCase: Decodable {
            let documentPath: String
            let src: String
            let expected: String?
        }

        let outline: [OutlineCase]
        let search: [SearchCase]
        let wordCount: [WordCountCase]
        let themes: [ThemeCase]
        let assets: [AssetCase]
    }

    private func fixtures() throws -> CoreFixtures {
        let fileURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .appendingPathComponent("../../../shared/fixtures/core-cases.json")
            .standardizedFileURL
        let data = try Data(contentsOf: fileURL)
        return try JSONDecoder().decode(CoreFixtures.self, from: data)
    }

    func testSharedOutlineFixtures() throws {
        for testCase in try fixtures().outline {
            let items = MarkdownAnalysis.outline(in: testCase.markdown)
            XCTAssertEqual(items.count, testCase.expected.count, testCase.name)
            for (actual, expected) in zip(items, testCase.expected) {
                XCTAssertEqual(actual.line, expected.line, testCase.name)
                XCTAssertEqual(actual.headingIndex, expected.headingIndex, testCase.name)
                XCTAssertEqual(actual.level, expected.level, testCase.name)
                XCTAssertEqual(actual.text, expected.text, testCase.name)
            }
        }
    }

    func testSharedSearchFixtures() throws {
        for testCase in try fixtures().search {
            let matches = MarkdownAnalysis.search(in: testCase.source, query: testCase.query)
            XCTAssertEqual(matches.count, testCase.expected.count, testCase.name)
            for (actual, expected) in zip(matches, testCase.expected) {
                XCTAssertEqual(actual.line, expected.line, testCase.name)
                XCTAssertEqual(actual.column, expected.column, testCase.name)
                XCTAssertEqual(actual.length, expected.length, testCase.name)
                XCTAssertEqual(actual.offset, expected.offset, testCase.name)
            }
        }
    }

    func testSharedWordCountFixtures() throws {
        for testCase in try fixtures().wordCount {
            XCTAssertEqual(
                MarkdownAnalysis.wordCount(testCase.markdown),
                testCase.expected,
                testCase.name
            )
        }
    }

    func testSharedThemeFixtures() throws {
        for testCase in try fixtures().themes {
            let normalized = ThemeName.normalize(testCase.theme)
            let resolved = ThemeName.resolve(
                theme: normalized,
                followSystem: testCase.followSystem,
                systemDark: testCase.systemDark
            )
            XCTAssertEqual(resolved.rawValue, testCase.expected)
        }
    }

    func testSharedAssetFixtures() throws {
        for testCase in try fixtures().assets {
            XCTAssertEqual(
                PathUtilities.resolveAssetPath(
                    documentPath: testCase.documentPath,
                    src: testCase.src
                ),
                testCase.expected
            )
        }
    }

    func testSettingsRoundTripAndPartialDecode() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("inkfinch-core-tests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = SettingsStore(fileURL: directory.appendingPathComponent("settings.json"))
        var preferences = Preferences()
        preferences.theme = .night
        preferences.fontSize = 19
        preferences.autoSave = false
        let settings = AppSettings(
            recentFiles: ["/tmp/a.md"],
            recentFolders: ["/tmp"],
            lastFolder: "/tmp",
            lastFile: "/tmp/a.md",
            preferences: preferences
        )
        try store.save(settings)
        XCTAssertEqual(store.load(), settings)

        let partial = #"{"theme":"night","fontSize":20}"#
        let decoded = try JSONDecoder().decode(Preferences.self, from: Data(partial.utf8))
        XCTAssertEqual(decoded.theme, .night)
        XCTAssertEqual(decoded.fontSize, 20)
        XCTAssertTrue(decoded.autoPair)
    }

    func testSaveImageWritesAdjacentAssetsAndAvoidsCollisions() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("inkfinch-image-tests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let document = directory.appendingPathComponent("doc.md").path
        let payload = Data("png-bytes".utf8).base64EncodedString()

        let first = try FileSystemService.saveImage(
            base64: payload,
            extension: "png",
            name: "clip",
            documentPath: document,
            fallbackDirectory: directory
        )
        let second = try FileSystemService.saveImage(
            base64: payload,
            extension: "png",
            name: "clip",
            documentPath: document,
            fallbackDirectory: directory
        )
        XCTAssertEqual(first.relativePath, "assets/clip.png")
        XCTAssertEqual(second.relativePath, "assets/clip-2.png")
        XCTAssertTrue(FileManager.default.fileExists(atPath: first.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: second.path))
    }

    func testReadingMinutesHasOneMinuteMinimum() {
        XCTAssertEqual(MarkdownAnalysis.readingMinutes(for: 0), 1)
        XCTAssertEqual(MarkdownAnalysis.readingMinutes(for: 250), 1)
        XCTAssertEqual(MarkdownAnalysis.readingMinutes(for: 251), 2)
    }

    func testAtomicWriteOverwritesExistingDocument() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("inkfinch-write-tests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let path = directory.appendingPathComponent("note.md").path
        try FileSystemService.writeAtomic("first\n", to: path)
        try FileSystemService.writeAtomic("second\n", to: path)
        XCTAssertEqual(try FileSystemService.readDocument(at: path), "second\n")
    }

    func testOutlineClosingFenceRequiresFenceCharactersAndWhitespaceOnly() {
        let markdown = """
        ```md
        # inside
        ``` not a closing fence
        ## still inside
        ```
        # after
        """
        let items = MarkdownAnalysis.outline(in: markdown)
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items.first?.line, 6)
        XCTAssertEqual(items.first?.text, "after")
    }

    func testParentDirectoryMatchesJavaScriptForRelativeAndRootPaths() {
        XCTAssertEqual(PathUtilities.parentDirectory("doc.md"), ".")
        XCTAssertEqual(PathUtilities.parentDirectory("docs/doc.md"), "docs")
        XCTAssertEqual(PathUtilities.parentDirectory("/a.md"), "/")
        XCTAssertEqual(PathUtilities.parentDirectory("C:\\a.md"), "C:\\")
        XCTAssertEqual(PathUtilities.parentDirectory("/tmp/docs/doc.md"), "/tmp/docs")
    }

    func testSaveImageDoesNotDuplicateExistingExtension() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("inkfinch-image-extension-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let document = directory.appendingPathComponent("doc.md").path
        let payload = Data("image".utf8).base64EncodedString()

        let first = try FileSystemService.saveImage(
            base64: payload,
            extension: "jpeg",
            name: "photo.jpeg",
            documentPath: document,
            fallbackDirectory: directory
        )
        let second = try FileSystemService.saveImage(
            base64: payload,
            extension: "jpeg",
            name: "photo.jpeg",
            documentPath: document,
            fallbackDirectory: directory
        )
        XCTAssertEqual(first.relativePath, "assets/photo.jpeg")
        XCTAssertEqual(second.relativePath, "assets/photo-2.jpeg")
    }

    func testWelcomeTabIsOnlyReplacedWhenUnmodified() {
        let welcome = DocumentTab(
            id: "welcome",
            name: "欢迎使用.md",
            content: "welcome"
        )
        let opened = DocumentTab(path: "/tmp/a.md", name: "a.md", content: "a")

        let replaced = DocumentSession.openingFile(opened, in: [welcome])
        XCTAssertEqual(replaced.map(\.id), [opened.id])

        var editedWelcome = welcome
        editedWelcome.content = "edited welcome"
        let retained = DocumentSession.openingFile(opened, in: [editedWelcome])
        XCTAssertEqual(retained.map(\.id), [welcome.id, opened.id])
        XCTAssertEqual(retained.first?.content, "edited welcome")
    }

    func testSessionLastFileAlwaysFollowsActiveTab() {
        let tabA = DocumentTab(id: "a", path: "/tmp/a.md", name: "a.md")
        let tabB = DocumentTab(id: "b", path: "/tmp/b.md", name: "b.md")
        var tabs = [tabA, tabB]
        XCTAssertEqual(
            DocumentSession.lastFile(activeTabID: "b", tabs: tabs),
            "/tmp/b.md"
        )

        var inactiveSave = tabs
        inactiveSave[1].path = "/tmp/b-renamed.md"
        XCTAssertEqual(
            DocumentSession.lastFile(activeTabID: "a", tabs: inactiveSave),
            "/tmp/a.md"
        )

        let closed = DocumentSession.closingTab(
            "b",
            from: tabs,
            activeTabID: "b"
        )
        tabs = closed.tabs
        XCTAssertEqual(closed.activeTabID, "a")
        XCTAssertEqual(
            DocumentSession.lastFile(
                activeTabID: closed.activeTabID,
                tabs: tabs
            ),
            "/tmp/a.md"
        )

        let inactiveClosed = DocumentSession.closingTab(
            "b",
            from: [tabA, tabB],
            activeTabID: "a"
        )
        XCTAssertEqual(inactiveClosed.activeTabID, "a")
        XCTAssertEqual(
            DocumentSession.lastFile(
                activeTabID: inactiveClosed.activeTabID,
                tabs: inactiveClosed.tabs
            ),
            "/tmp/a.md"
        )
    }

    func testAutoSavePolicyRequiresEnabledDirtySavedTab() {
        let dirtySaved = DocumentTab(
            path: "/tmp/a.md",
            name: "a.md",
            content: "changed",
            savedContent: "original"
        )
        XCTAssertTrue(DocumentSession.shouldAutoSave(dirtySaved, enabled: true))
        XCTAssertFalse(DocumentSession.shouldAutoSave(dirtySaved, enabled: false))

        var clean = dirtySaved
        clean.savedContent = clean.content
        XCTAssertFalse(DocumentSession.shouldAutoSave(clean, enabled: true))

        var untitled = dirtySaved
        untitled.path = nil
        XCTAssertFalse(DocumentSession.shouldAutoSave(untitled, enabled: true))
    }

    func testAsyncFolderTreeLoadsInBackgroundAndSkipsIgnoredEntries() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("inkfinch-tree-\(UUID().uuidString)")
        let docs = root.appendingPathComponent("docs")
        let hidden = root.appendingPathComponent(".hidden")
        let modules = root.appendingPathComponent("node_modules")
        defer { try? FileManager.default.removeItem(at: root) }
        try FileManager.default.createDirectory(at: docs, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: hidden, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: modules, withIntermediateDirectories: true)
        try "root".write(
            to: root.appendingPathComponent("root.md"),
            atomically: true,
            encoding: .utf8
        )
        try "child".write(
            to: docs.appendingPathComponent("child.md"),
            atomically: true,
            encoding: .utf8
        )
        try "ignored".write(
            to: hidden.appendingPathComponent("secret.md"),
            atomically: true,
            encoding: .utf8
        )

        async let wholeTree = FileSystemService.folderTreeAsync(at: root.path)
        async let docsTree = FileSystemService.folderTreeAsync(at: docs.path)
        let (tree, childTree) = try await (wholeTree, docsTree)
        XCTAssertEqual(tree.map(\.name), ["docs", "root.md"])
        XCTAssertEqual(tree.first?.children?.map(\.name), ["child.md"])
        XCTAssertEqual(childTree.map(\.name), ["child.md"])
        XCTAssertFalse(tree.contains(where: { $0.name == ".hidden" || $0.name == "node_modules" }))
    }

    func testLegacyApplicationSupportMigrationCopiesDataWithoutDeletingSource() throws {
        let parent = FileManager.default.temporaryDirectory
            .appendingPathComponent("inkfinch-migration-tests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: parent) }

        let legacy = parent.appendingPathComponent("Markmen", isDirectory: true)
        let legacyAssets = legacy
            .appendingPathComponent("Unsaved Assets", isDirectory: true)
        try FileManager.default.createDirectory(
            at: legacyAssets,
            withIntermediateDirectories: true
        )
        let legacySettings = #"{"recentFiles":["/tmp/a.md"]}"#
        let assetData = Data([0, 1, 2, 3])
        try legacySettings.write(
            to: legacy.appendingPathComponent("settings.json"),
            atomically: true,
            encoding: .utf8
        )
        try assetData.write(to: legacyAssets.appendingPathComponent("image.png"))

        XCTAssertTrue(
            SettingsStore.migrateLegacyApplicationSupportIfNeeded(in: parent)
        )
        let migrated = parent.appendingPathComponent("Inkfinch", isDirectory: true)
        XCTAssertEqual(
            try String(
                contentsOf: migrated.appendingPathComponent("settings.json"),
                encoding: .utf8
            ),
            legacySettings
        )
        XCTAssertEqual(
            try Data(
                contentsOf: migrated
                    .appendingPathComponent("Unsaved Assets", isDirectory: true)
                    .appendingPathComponent("image.png")
            ),
            assetData
        )
        XCTAssertTrue(
            FileManager.default.fileExists(
                atPath: legacy.appendingPathComponent("settings.json").path
            )
        )

        try "new-settings".write(
            to: migrated.appendingPathComponent("settings.json"),
            atomically: true,
            encoding: .utf8
        )
        XCTAssertFalse(
            SettingsStore.migrateLegacyApplicationSupportIfNeeded(in: parent)
        )
        XCTAssertEqual(
            try String(
                contentsOf: migrated.appendingPathComponent("settings.json"),
                encoding: .utf8
            ),
            "new-settings"
        )
    }

    func testBundleMetadataAndReadmeVersionsMatchProjectVersion() throws {
        let testsDirectory = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        let macOSDirectory = testsDirectory
            .deletingLastPathComponent()
            .deletingLastPathComponent()
        let repositoryRoot = macOSDirectory
            .deletingLastPathComponent()
            .deletingLastPathComponent()

        let packageObject = try JSONSerialization.jsonObject(
            with: Data(contentsOf: repositoryRoot.appendingPathComponent("package.json"))
        ) as? [String: Any]
        let projectVersion = try XCTUnwrap(packageObject?["version"] as? String)
        XCTAssertEqual(projectVersion, "1.1.0")

        let plistObject = try PropertyListSerialization.propertyList(
            from: Data(
                contentsOf: macOSDirectory.appendingPathComponent("Resources/Info.plist")
            ),
            format: nil
        ) as? [String: Any]
        XCTAssertEqual(
            plistObject?["CFBundleShortVersionString"] as? String,
            projectVersion
        )
        let releaseTag = try XCTUnwrap(
            plistObject?["InkfinchReleaseTag"] as? String
        )
        XCTAssertNotNil(InkfinchReleaseVersion(releaseTag))
        XCTAssertTrue(releaseTag.hasPrefix("v\(projectVersion)-native."))

        let readme = try String(
            contentsOf: macOSDirectory.appendingPathComponent("README.md"),
            encoding: .utf8
        )
        XCTAssertTrue(readme.contains("`\(projectVersion)`"))
    }
}
