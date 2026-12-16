import Foundation

public final class SettingsStore {
    public let fileURL: URL

    public init(fileURL: URL? = nil) {
        if let fileURL {
            self.fileURL = fileURL
        } else {
            let support = FileManager.default.urls(
                for: .applicationSupportDirectory,
                in: .userDomainMask
            ).first ?? URL(fileURLWithPath: NSHomeDirectory())
                .appendingPathComponent("Library/Application Support")
            let applicationDirectory = support
                .appendingPathComponent("Inkfinch", isDirectory: true)
            Self.migrateLegacyApplicationSupportIfNeeded(in: support)
            self.fileURL = applicationDirectory
                .appendingPathComponent("settings.json")
        }
    }

    @discardableResult
    static func migrateLegacyApplicationSupportIfNeeded(
        in parentDirectory: URL,
        fileManager: FileManager = .default
    ) -> Bool {
        let destination = parentDirectory.appendingPathComponent(
            "Inkfinch",
            isDirectory: true
        )
        let legacy = parentDirectory.appendingPathComponent(
            "Markmen",
            isDirectory: true
        )
        guard !fileManager.fileExists(atPath: destination.path),
              fileManager.fileExists(atPath: legacy.path) else {
            return false
        }

        do {
            try fileManager.copyItem(at: legacy, to: destination)
            return true
        } catch {
            try? fileManager.removeItem(at: destination)
            return false
        }
    }

    public func load() -> AppSettings {
        guard let data = try? Data(contentsOf: fileURL),
              let settings = try? JSONDecoder().decode(AppSettings.self, from: data) else {
            return AppSettings()
        }
        return settings
    }

    public func save(_ settings: AppSettings) throws {
        try FileManager.default.createDirectory(
            at: fileURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let data = try encoder.encode(settings)
        try data.write(to: fileURL, options: .atomic)
    }

    public var applicationSupportDirectory: URL {
        fileURL.deletingLastPathComponent()
    }
}
