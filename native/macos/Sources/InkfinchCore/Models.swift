import Foundation

public enum ThemeName: String, CaseIterable, Codable, Identifiable, Sendable {
    case github = "Github"
    case gothic = "Gothic"
    case newsprint = "Newsprint"
    case night = "Night"
    case pixyll = "Pixyll"
    case whitey = "Whitey"

    public var id: String { rawValue }

    public var isDark: Bool {
        self == .night
    }

    public static func normalize(_ value: String?) -> ThemeName {
        guard let value else { return .github }
        return ThemeName.allCases.first {
            $0.rawValue.caseInsensitiveCompare(value) == .orderedSame
        } ?? .github
    }

    public static func resolve(
        theme: ThemeName,
        followSystem: Bool,
        systemDark: Bool
    ) -> ThemeName {
        followSystem && systemDark ? .night : theme
    }
}

public enum SidebarView: String, CaseIterable, Codable, Identifiable, Sendable {
    case outline
    case files
    case search

    public var id: String { rawValue }
}

public struct Preferences: Codable, Equatable, Sendable {
    public var autoSave: Bool
    public var autoPair: Bool
    public var smartQuotes: Bool
    public var spellCheck: Bool
    public var restoreSession: Bool
    public var fontSize: Double
    public var contentWidth: Double
    public var theme: ThemeName
    public var followSystem: Bool
    public var sidebarView: SidebarView
    public var showSidebar: Bool
    public var autoCheckUpdates: Bool

    public init(
        autoSave: Bool = true,
        autoPair: Bool = true,
        smartQuotes: Bool = false,
        spellCheck: Bool = true,
        restoreSession: Bool = true,
        fontSize: Double = 16,
        contentWidth: Double = 860,
        theme: ThemeName = .github,
        followSystem: Bool = false,
        sidebarView: SidebarView = .outline,
        showSidebar: Bool = true,
        autoCheckUpdates: Bool = true
    ) {
        self.autoSave = autoSave
        self.autoPair = autoPair
        self.smartQuotes = smartQuotes
        self.spellCheck = spellCheck
        self.restoreSession = restoreSession
        self.fontSize = fontSize
        self.contentWidth = contentWidth
        self.theme = theme
        self.followSystem = followSystem
        self.sidebarView = sidebarView
        self.showSidebar = showSidebar
        self.autoCheckUpdates = autoCheckUpdates
    }

    private enum CodingKeys: String, CodingKey {
        case autoSave
        case autoPair
        case smartQuotes
        case spellCheck
        case restoreSession
        case fontSize
        case contentWidth
        case theme
        case followSystem
        case sidebarView
        case showSidebar
        case autoCheckUpdates
    }

    public init(from decoder: Decoder) throws {
        let defaults = Preferences()
        let container = try decoder.container(keyedBy: CodingKeys.self)
        autoSave = try container.decodeIfPresent(Bool.self, forKey: .autoSave) ?? defaults.autoSave
        autoPair = try container.decodeIfPresent(Bool.self, forKey: .autoPair) ?? defaults.autoPair
        smartQuotes = try container.decodeIfPresent(Bool.self, forKey: .smartQuotes) ?? defaults.smartQuotes
        spellCheck = try container.decodeIfPresent(Bool.self, forKey: .spellCheck) ?? defaults.spellCheck
        restoreSession = try container.decodeIfPresent(Bool.self, forKey: .restoreSession) ?? defaults.restoreSession
        fontSize = try container.decodeIfPresent(Double.self, forKey: .fontSize) ?? defaults.fontSize
        contentWidth = try container.decodeIfPresent(Double.self, forKey: .contentWidth) ?? defaults.contentWidth
        let rawTheme = try container.decodeIfPresent(String.self, forKey: .theme)
        theme = ThemeName.normalize(rawTheme)
        followSystem = try container.decodeIfPresent(Bool.self, forKey: .followSystem) ?? defaults.followSystem
        let rawSidebar = try container.decodeIfPresent(String.self, forKey: .sidebarView)
        sidebarView = SidebarView(rawValue: rawSidebar ?? "") ?? defaults.sidebarView
        showSidebar = try container.decodeIfPresent(Bool.self, forKey: .showSidebar) ?? defaults.showSidebar
        autoCheckUpdates = try container.decodeIfPresent(
            Bool.self,
            forKey: .autoCheckUpdates
        ) ?? defaults.autoCheckUpdates
    }
}

public struct AppSettings: Codable, Equatable, Sendable {
    public var recentFiles: [String]
    public var recentFolders: [String]
    public var lastFolder: String?
    public var lastFile: String?
    public var lastUpdateCheckAt: Date?
    public var preferences: Preferences

    public init(
        recentFiles: [String] = [],
        recentFolders: [String] = [],
        lastFolder: String? = nil,
        lastFile: String? = nil,
        lastUpdateCheckAt: Date? = nil,
        preferences: Preferences = Preferences()
    ) {
        self.recentFiles = recentFiles
        self.recentFolders = recentFolders
        self.lastFolder = lastFolder
        self.lastFile = lastFile
        self.lastUpdateCheckAt = lastUpdateCheckAt
        self.preferences = preferences
    }

    private enum CodingKeys: String, CodingKey {
        case recentFiles
        case recentFolders
        case lastFolder
        case lastFile
        case lastUpdateCheckAt
        case preferences
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        recentFiles = try container.decodeIfPresent([String].self, forKey: .recentFiles) ?? []
        recentFolders = try container.decodeIfPresent([String].self, forKey: .recentFolders) ?? []
        lastFolder = try container.decodeIfPresent(String.self, forKey: .lastFolder)
        lastFile = try container.decodeIfPresent(String.self, forKey: .lastFile)
        lastUpdateCheckAt = try container.decodeIfPresent(
            Date.self,
            forKey: .lastUpdateCheckAt
        )
        preferences = try container.decodeIfPresent(Preferences.self, forKey: .preferences) ?? Preferences()
    }
}

public struct DocumentTab: Identifiable, Equatable, Sendable {
    public let id: String
    public var path: String?
    public var name: String
    public var content: String
    public var savedContent: String
    public var cursorLine: Int
    public var cursorColumn: Int
    public var words: Int
    public var readingMinutes: Int

    public init(
        id: String = UUID().uuidString,
        path: String? = nil,
        name: String = "未命名.md",
        content: String = "",
        savedContent: String? = nil,
        cursorLine: Int = 1,
        cursorColumn: Int = 1,
        words: Int = 0,
        readingMinutes: Int = 1
    ) {
        self.id = id
        self.path = path
        self.name = name
        self.content = content
        self.savedContent = savedContent ?? content
        self.cursorLine = cursorLine
        self.cursorColumn = cursorColumn
        self.words = words
        self.readingMinutes = readingMinutes
    }

    public var isDirty: Bool {
        content != savedContent
    }
}

public struct OutlineItem: Identifiable, Codable, Equatable, Sendable {
    public var line: Int
    public var headingIndex: Int
    public var level: Int
    public var text: String

    public var id: String { "\(line)-\(headingIndex)" }

    public init(line: Int, headingIndex: Int, level: Int, text: String) {
        self.line = line
        self.headingIndex = headingIndex
        self.level = level
        self.text = text
    }
}

public struct SearchMatch: Identifiable, Codable, Equatable, Sendable {
    public var line: Int
    public var column: Int
    public var length: Int
    public var offset: Int
    public var lineText: String

    public var id: String { "\(offset)-\(length)" }

    public init(line: Int, column: Int, length: Int, offset: Int, lineText: String) {
        self.line = line
        self.column = column
        self.length = length
        self.offset = offset
        self.lineText = lineText
    }
}

public enum FileNodeKind: String, Codable, Sendable {
    case file
    case folder
    case other
}

public struct FileNode: Identifiable, Hashable, Codable, Sendable {
    public let id: String
    public let name: String
    public let path: String
    public let kind: FileNodeKind
    public let children: [FileNode]?

    public init(
        name: String,
        path: String,
        kind: FileNodeKind,
        children: [FileNode]? = nil
    ) {
        self.id = path
        self.name = name
        self.path = path
        self.kind = kind
        self.children = children
    }

    public var isDirectory: Bool {
        kind == .folder
    }

    public var optionalChildren: [FileNode]? {
        isDirectory ? (children ?? []) : nil
    }
}
