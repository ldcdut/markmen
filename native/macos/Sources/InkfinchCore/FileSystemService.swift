import Foundation

public enum FileSystemError: LocalizedError {
    case invalidBase64
    case invalidImageExtension

    public var errorDescription: String? {
        switch self {
        case .invalidBase64:
            return "无效的图片数据"
        case .invalidImageExtension:
            return "不支持的图片格式"
        }
    }
}

public enum FileSystemService {
    public static func readDocument(at path: String) throws -> String {
        let data = try Data(contentsOf: URL(fileURLWithPath: path))
        guard let content = String(data: data, encoding: .utf8) else {
            throw CocoaError(.fileReadInapplicableStringEncoding)
        }
        return content
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
    }

    public static func writeAtomic(_ content: String, to path: String) throws {
        let target = URL(fileURLWithPath: path)
        let directory = target.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let temporary = directory.appendingPathComponent(
            ".\(target.lastPathComponent).inkfinch-\(UUID().uuidString).tmp"
        )
        defer { try? FileManager.default.removeItem(at: temporary) }
        try content.write(to: temporary, atomically: true, encoding: .utf8)
        if FileManager.default.fileExists(atPath: path) {
            _ = try FileManager.default.replaceItemAt(target, withItemAt: temporary)
        } else {
            try FileManager.default.moveItem(at: temporary, to: target)
        }
    }

    public static func folderTree(at folderPath: String, maxDepth: Int = 8) throws -> [FileNode] {
        try entries(in: folderPath, depth: 0, maxDepth: maxDepth)
    }

    public static func folderTreeAsync(
        at folderPath: String,
        maxDepth: Int = 8
    ) async throws -> [FileNode] {
        let worker = Task.detached(priority: .userInitiated) { () throws -> [FileNode] in
            try Task.checkCancellation()
            return try folderTree(at: folderPath, maxDepth: maxDepth)
        }
        return try await withTaskCancellationHandler {
            try await worker.value
        } onCancel: {
            worker.cancel()
        }
    }

    public static func saveImage(
        base64: String,
        extension rawExtension: String,
        name rawName: String,
        documentPath: String?,
        fallbackDirectory: URL
    ) throws -> (path: String, relativePath: String) {
        let safeExtension = rawExtension
            .unicodeScalars
            .filter { CharacterSet.alphanumerics.contains($0) }
            .map(String.init)
            .joined()
            .lowercased()
        let imageExtension = safeExtension.isEmpty ? "png" : safeExtension
        guard PathUtilities.imageExtensions.contains(imageExtension) else {
            throw FileSystemError.invalidImageExtension
        }

        let encoded = base64.split(separator: ",", maxSplits: 1).last.map(String.init) ?? base64
        guard let data = Data(base64Encoded: encoded, options: [.ignoreUnknownCharacters]),
              !data.isEmpty else {
            throw FileSystemError.invalidBase64
        }

        let targetDirectory: String
        if let documentPath {
            targetDirectory = PathUtilities.parentDirectory(documentPath)
        } else {
            targetDirectory = fallbackDirectory.path
        }
        let assetsDirectory = URL(fileURLWithPath: targetDirectory).appendingPathComponent("assets")
        try FileManager.default.createDirectory(at: assetsDirectory, withIntermediateDirectories: true)

        let rawNameString = rawName as NSString
        let detectedExtension = rawNameString.pathExtension.lowercased()
        let baseWithoutExtension: String
        if !detectedExtension.isEmpty,
           PathUtilities.imageExtensions.contains(detectedExtension) {
            baseWithoutExtension = rawNameString.deletingPathExtension
        } else {
            baseWithoutExtension = rawName
        }
        let baseName = baseWithoutExtension
            .unicodeScalars
            .filter { CharacterSet.alphanumerics.contains($0) || "._-".unicodeScalars.contains($0) }
            .map(String.init)
            .joined()
        let safeName = baseName.isEmpty ? "image-\(Int(Date().timeIntervalSince1970 * 1000))" : baseName
        var destination = assetsDirectory.appendingPathComponent("\(safeName).\(imageExtension)")
        var counter = 2
        while FileManager.default.fileExists(atPath: destination.path) {
            destination = assetsDirectory.appendingPathComponent("\(safeName)-\(counter).\(imageExtension)")
            counter += 1
        }
        try data.write(to: destination, options: .atomic)
        return (
            destination.path,
            "assets/\(destination.lastPathComponent)"
        )
    }

    public static func mimeType(for path: String) -> String {
        switch (path as NSString).pathExtension.lowercased() {
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "avif": return "image/avif"
        case "bmp": return "image/bmp"
        case "ico": return "image/x-icon"
        default: return "application/octet-stream"
        }
    }

    private static func entries(in directory: String, depth: Int, maxDepth: Int) throws -> [FileNode] {
        try Task.checkCancellation()
        guard depth <= maxDepth else { return [] }
        let urls = try FileManager.default.contentsOfDirectory(
            at: URL(fileURLWithPath: directory),
            includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey],
            options: [.skipsHiddenFiles]
        )
        let filtered = urls.filter { url in
            let name = url.lastPathComponent
            return name != "node_modules" && !name.hasPrefix(".")
        }
        let sorted = filtered.sorted { lhs, rhs in
            let leftDirectory = (try? lhs.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            let rightDirectory = (try? rhs.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            if leftDirectory != rightDirectory { return leftDirectory }
            return lhs.lastPathComponent.localizedStandardCompare(rhs.lastPathComponent) == .orderedAscending
        }
        var nodes: [FileNode] = []
        nodes.reserveCapacity(sorted.count)
        for url in sorted {
            try Task.checkCancellation()
            let values = try? url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
            let isDirectory = values?.isDirectory ?? false
            let isSymlink = values?.isSymbolicLink ?? false
            if isDirectory {
                var children: [FileNode] = []
                if !isSymlink {
                    do {
                        children = try entries(
                            in: url.path,
                            depth: depth + 1,
                            maxDepth: maxDepth
                        )
                    } catch is CancellationError {
                        throw CancellationError()
                    } catch {
                        children = []
                    }
                }
                nodes.append(
                    FileNode(
                        name: url.lastPathComponent,
                        path: url.path,
                        kind: .folder,
                        children: children
                    )
                )
            } else {
                let kind: FileNodeKind = PathUtilities.isSupportedDocument(url.path) ? .file : .other
                nodes.append(
                    FileNode(
                        name: url.lastPathComponent,
                        path: url.path,
                        kind: kind
                    )
                )
            }
        }
        return nodes
    }
}
