import Foundation

public enum PathUtilities {
    public static let supportedExtensions: Set<String> = [
        "md", "markdown", "mmd", "mdown", "mkd", "mdwn", "mdtxt",
        "mdtext", "rmarkdown", "rmd", "apib", "qmd", "mdx", "txt", "text"
    ]

    public static let imageExtensions: Set<String> = [
        "png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"
    ]

    public static func basename(_ path: String) -> String {
        let parts = path.split(whereSeparator: { $0 == "/" || $0 == "\\" })
        return parts.last.map(String.init) ?? path
    }

    public static func parentDirectory(_ filePath: String) -> String {
        guard !filePath.isEmpty else { return "" }
        let usesBackslash = filePath.contains("\\")
        let separator: Character = usesBackslash ? "\\" : "/"
        let normalized = filePath.replacingOccurrences(of: "\\", with: "/")
        var parts = normalized.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        parts.removeLast()
        if parts.isEmpty { return "." }
        if parts.count == 1, parts[0].range(of: #"^[A-Za-z]:$"#, options: .regularExpression) != nil {
            return "\(parts[0])\(separator)"
        }
        let joined = parts.joined(separator: "/")
        if joined.isEmpty {
            return normalized.hasPrefix("/") ? "/" : "."
        }
        if usesBackslash {
            return joined.replacingOccurrences(of: "/", with: "\\")
        }
        return joined
    }

    public static func isRemoteOrSpecialURL(_ value: String) -> Bool {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.range(of: #"^[A-Za-z]:"#, options: .regularExpression) != nil {
            return false
        }
        return trimmed.range(
            of: #"^(?:[a-z][a-z0-9+.-]*:|//)"#,
            options: [.regularExpression, .caseInsensitive]
        ) != nil
    }

    public static func isAbsolutePath(_ value: String) -> Bool {
        value.hasPrefix("/")
            || value.range(of: #"^[A-Za-z]:[\\/]"#, options: .regularExpression) != nil
            || value.hasPrefix("\\\\")
    }

    public static func resolvePortablePath(
        baseDirectory: String,
        relativePath: String
    ) -> String {
        let usesBackslash = baseDirectory.contains("\\")
        let base = baseDirectory.replacingOccurrences(of: "\\", with: "/")
        let relative = relativePath.replacingOccurrences(of: "\\", with: "/")
        let hasDrive = base.range(of: #"^[A-Za-z]:"#, options: .regularExpression) != nil
        let isUNC = base.hasPrefix("//")
        let isPosixAbsolute = base.hasPrefix("/") && !isUNC
        let combined = "\(base.trimmingCharacters(in: CharacterSet(charactersIn: "/")))/\(relative)"
        var resolved: [String] = []
        for part in combined.split(separator: "/", omittingEmptySubsequences: true) {
            if part == "." { continue }
            if part == ".." {
                if let last = resolved.last, last != ".." {
                    resolved.removeLast()
                } else if !isPosixAbsolute && !hasDrive {
                    resolved.append("..")
                }
                continue
            }
            resolved.append(String(part))
        }
        var joined = resolved.joined(separator: "/")
        if isPosixAbsolute { joined = "/\(joined)" }
        else if isUNC { joined = "//\(joined)" }
        if usesBackslash {
            return joined.replacingOccurrences(of: "/", with: "\\")
        }
        return joined
    }

    public static func resolveAssetPath(documentPath: String?, src: String) -> String? {
        var trimmed = src.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("<") { trimmed.removeFirst() }
        if trimmed.hasSuffix(">") { trimmed.removeLast() }
        guard !trimmed.isEmpty, !isRemoteOrSpecialURL(trimmed) else { return nil }
        let decoded = trimmed.removingPercentEncoding ?? trimmed
        if isAbsolutePath(decoded) { return decoded }
        guard let documentPath, !documentPath.isEmpty else { return nil }
        let directory = parentDirectory(documentPath)
        guard !directory.isEmpty else { return nil }
        return resolvePortablePath(baseDirectory: directory, relativePath: decoded)
    }

    public static func toAssetURL(_ absolutePath: String) -> String {
        let encoded = absolutePath.addingPercentEncoding(
            withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&+="))
        ) ?? absolutePath
        return "inkfinch-asset://local/?path=\(encoded)"
    }

    public static func isSupportedDocument(_ path: String) -> Bool {
        let ext = (path as NSString).pathExtension.lowercased()
        return ext.isEmpty || supportedExtensions.contains(ext)
    }

    public static func isSupportedImage(_ path: String) -> Bool {
        let ext = (path as NSString).pathExtension.lowercased()
        return imageExtensions.contains(ext)
    }
}
