import Foundation

public enum UpdateCheckError: Error, Equatable, Sendable {
    case invalidCurrentVersion
    case unexpectedStatus(Int)
    case malformedResponse
}

public struct InkfinchReleaseVersion: Equatable, Comparable, Sendable, CustomStringConvertible {
    public let major: Int
    public let minor: Int
    public let patch: Int
    public let nativeBuild: Int
    public let rawValue: String

    public init?(_ value: String) {
        guard value == value.trimmingCharacters(in: .whitespacesAndNewlines),
              value.hasPrefix("v") else {
            return nil
        }

        let body = String(value.dropFirst())
        let parts = body.components(separatedBy: "-native.")
        guard parts.count == 2 else { return nil }

        let versionParts = parts[0].split(separator: ".", omittingEmptySubsequences: false)
        guard versionParts.count == 3 else { return nil }

        let numbers = versionParts.compactMap { Self.parseNumber(String($0), allowZero: true) }
        guard numbers.count == 3,
              let nativeBuild = Self.parseNumber(parts[1], allowZero: false) else {
            return nil
        }

        major = numbers[0]
        minor = numbers[1]
        patch = numbers[2]
        self.nativeBuild = nativeBuild
        rawValue = value
    }

    public var description: String {
        rawValue
    }

    public static func < (
        lhs: InkfinchReleaseVersion,
        rhs: InkfinchReleaseVersion
    ) -> Bool {
        (lhs.major, lhs.minor, lhs.patch, lhs.nativeBuild)
            < (rhs.major, rhs.minor, rhs.patch, rhs.nativeBuild)
    }

    private static func parseNumber(_ value: String, allowZero: Bool) -> Int? {
        guard !value.isEmpty,
              value.allSatisfy(\.isNumber),
              value.count == 1 || !value.hasPrefix("0"),
              let number = Int(value),
              allowZero || number > 0 else {
            return nil
        }
        return number
    }
}

public struct UpdateRelease: Equatable, Sendable {
    public let version: InkfinchReleaseVersion
    public let tagName: String
    public let name: String
    public let notes: String
    public let publishedAt: String?
    public let assetName: String
    public let downloadURL: URL
    public let assetSize: Int?

    public init(
        version: InkfinchReleaseVersion,
        tagName: String,
        name: String,
        notes: String,
        publishedAt: String?,
        assetName: String,
        downloadURL: URL,
        assetSize: Int?
    ) {
        self.version = version
        self.tagName = tagName
        self.name = name
        self.notes = notes
        self.publishedAt = publishedAt
        self.assetName = assetName
        self.downloadURL = downloadURL
        self.assetSize = assetSize
    }
}

public enum UpdateCheckOutcome: Equatable, Sendable {
    case upToDate(currentVersion: String)
    case available(UpdateRelease)
    case noCompatibleRelease(currentVersion: String)
}

public enum UpdateReleaseSelector {
    public static let macOSArm64AssetSuffix = "-native-macos-arm64.dmg"

    public static func latestRelease(
        from data: Data,
        assetSuffix: String = macOSArm64AssetSuffix
    ) throws -> UpdateRelease? {
        let releases: [GitHubRelease]
        do {
            releases = try JSONDecoder().decode([GitHubRelease].self, from: data)
        } catch {
            throw UpdateCheckError.malformedResponse
        }

        var latest: UpdateRelease?
        for release in releases where !release.draft {
            guard let version = InkfinchReleaseVersion(release.tagName),
                  let asset = matchingAsset(in: release.assets, suffix: assetSuffix),
                  isAllowedDownloadURL(asset.browserDownloadURL),
                  latest.map({ version > $0.version }) ?? true else {
                continue
            }

            latest = UpdateRelease(
                version: version,
                tagName: release.tagName,
                name: release.name ?? release.tagName,
                notes: release.body ?? "",
                publishedAt: release.publishedAt,
                assetName: asset.name,
                downloadURL: asset.browserDownloadURL,
                assetSize: asset.size
            )
        }
        return latest
    }

    public static func latestRelease(fromAtom data: Data) throws -> UpdateRelease? {
        let entries: [AtomEntry]
        do {
            entries = try GitHubAtomFeedParser().parse(data: data)
        } catch {
            throw UpdateCheckError.malformedResponse
        }

        var latest: UpdateRelease?
        for entry in entries {
            guard let linkURL = entry.releasePageURL.flatMap(URL.init(string:)),
                  let tagName = releaseTag(from: linkURL),
                  let version = InkfinchReleaseVersion(tagName),
                  version.rawValue == tagName,
                  let downloadURL = atomDownloadURL(for: version),
                  latest.map({ version > $0.version }) ?? true else {
                continue
            }

            let title = collapseWhitespace(entry.title)
            latest = UpdateRelease(
                version: version,
                tagName: tagName,
                name: title.isEmpty ? tagName : title,
                notes: AtomHTMLText.clean(entry.contentHTML),
                publishedAt: entry.updated,
                assetName: atomAssetName(for: version),
                downloadURL: downloadURL,
                assetSize: nil
            )
        }
        return latest
    }

    static func atomAssetName(for version: InkfinchReleaseVersion) -> String {
        let versionNumber = "\(version.major).\(version.minor).\(version.patch)"
        return "Inkfinch-\(versionNumber)\(macOSArm64AssetSuffix)"
    }

    static func atomDownloadURL(for version: InkfinchReleaseVersion) -> URL? {
        let assetName = atomAssetName(for: version)
        let tagName = version.rawValue
        var components = URLComponents()
        components.scheme = "https"
        components.host = "github.com"
        components.path = [
            "",
            "ldcdut",
            "inkfinch",
            "releases",
            "download",
            tagName,
            assetName
        ].joined(separator: "/")
        guard let url = components.url,
              components.port == nil,
              components.user == nil,
              components.query == nil,
              components.fragment == nil,
              isStrictDownloadURL(
                url,
                tagName: tagName,
                assetName: assetName
              ) else {
            return nil
        }
        return url
    }

    private static func releaseTag(from releasePageURL: URL) -> String? {
        guard let components = URLComponents(
            url: releasePageURL,
            resolvingAgainstBaseURL: false
        ),
        components.scheme?.lowercased() == "https",
        components.host?.lowercased() == "github.com",
        components.port == nil,
        components.user == nil,
        components.query == nil,
        components.fragment == nil else {
            return nil
        }

        let pathParts = components.path
            .split(separator: "/", omittingEmptySubsequences: true)
            .map(String.init)
        guard pathParts.count == 5,
              Array(pathParts.prefix(4)) == [
                "ldcdut",
                "inkfinch",
                "releases",
                "tag"
              ],
              let tagName = pathParts.last,
              InkfinchReleaseVersion(tagName)?.rawValue == tagName else {
            return nil
        }
        return tagName
    }

    private static func isStrictDownloadURL(
        _ url: URL,
        tagName: String,
        assetName: String
    ) -> Bool {
        guard let components = URLComponents(
            url: url,
            resolvingAgainstBaseURL: false
        ) else {
            return false
        }

        let expectedPath = [
            "",
            "ldcdut",
            "inkfinch",
            "releases",
            "download",
            tagName,
            assetName
        ].joined(separator: "/")
        return components.scheme == "https"
            && components.host == "github.com"
            && components.port == nil
            && components.user == nil
            && components.query == nil
            && components.fragment == nil
            && components.path == expectedPath
            && url.absoluteString
                == "https://github.com\(expectedPath)"
    }

    private static func collapseWhitespace(_ value: String) -> String {
        value
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
    }

    private static func matchingAsset(
        in assets: [GitHubRelease.Asset],
        suffix: String
    ) -> GitHubRelease.Asset? {
        assets.first { asset in
            asset.name.hasPrefix("Inkfinch-")
                && asset.name.hasSuffix(suffix)
                && !asset.name.contains("/")
                && !asset.name.contains("\\")
                && !asset.name.contains("..")
        }
    }

    private static func isAllowedDownloadURL(_ url: URL) -> Bool {
        guard let components = URLComponents(
            url: url,
            resolvingAgainstBaseURL: false
        ) else {
            return false
        }

        let allowedPrefix = [
            "ldcdut",
            "inkfinch",
            "releases",
            "download"
        ]
        let pathParts = components.path
            .split(separator: "/", omittingEmptySubsequences: true)
            .map(String.init)

        return components.scheme?.lowercased() == "https"
            && components.host?.lowercased() == "github.com"
            && components.port == nil
            && components.user == nil
            && Array(pathParts.prefix(allowedPrefix.count)) == allowedPrefix
            && pathParts.count > allowedPrefix.count
    }

    private struct GitHubRelease: Decodable {
        struct Asset: Decodable {
            let name: String
            let size: Int?
            let browserDownloadURL: URL

            private enum CodingKeys: String, CodingKey {
                case name
                case size
                case browserDownloadURL = "browser_download_url"
            }
        }

        let tagName: String
        let name: String?
        let body: String?
        let draft: Bool
        let publishedAt: String?
        let assets: [Asset]

        private enum CodingKeys: String, CodingKey {
            case tagName = "tag_name"
            case name
            case body
            case draft
            case publishedAt = "published_at"
            case assets
        }
    }
}

private struct AtomEntry {
    var title = ""
    var updated: String?
    var releasePageURL: String?
    var contentHTML = ""
}

private final class GitHubAtomFeedParser: NSObject, XMLParserDelegate {
    private enum CaptureField {
        case title
        case updated
        case content

        var elementName: String {
            switch self {
            case .title:
                return "title"
            case .updated:
                return "updated"
            case .content:
                return "content"
            }
        }
    }

    private var entries: [AtomEntry] = []
    private var currentEntry: AtomEntry?
    private var captureField: CaptureField?
    private var textBuffer = ""
    private var sawFeed = false
    private var parserError: Error?

    func parse(data: Data) throws -> [AtomEntry] {
        let parser = XMLParser(data: data)
        parser.delegate = self
        parser.shouldProcessNamespaces = false
        parser.shouldResolveExternalEntities = false
        guard parser.parse(), parserError == nil, sawFeed else {
            throw UpdateCheckError.malformedResponse
        }
        return entries
    }

    func parser(
        _ parser: XMLParser,
        didStartElement elementName: String,
        namespaceURI: String?,
        qualifiedName qName: String?,
        attributes attributeDict: [String: String] = [:]
    ) {
        let element = localName(elementName)
        if element == "feed" {
            sawFeed = true
            return
        }
        if element == "entry" {
            currentEntry = AtomEntry()
            captureField = nil
            textBuffer = ""
            return
        }
        guard currentEntry != nil else { return }

        switch element {
        case "link":
            guard captureField == nil,
                  currentEntry?.releasePageURL == nil,
                  attributeDict["rel"]?.lowercased() == "alternate",
                  attributeDict["type"]?.lowercased() == "text/html",
                  let href = attributeDict["href"] else {
                return
            }
            currentEntry?.releasePageURL = href
        case "title", "updated":
            guard captureField == nil else { return }
            captureField = element == "title" ? .title : .updated
            textBuffer = ""
        case "content":
            guard captureField == nil,
                  attributeDict["type"]?.lowercased() == "html" else {
                return
            }
            captureField = .content
            textBuffer = ""
        default:
            break
        }
    }

    func parser(_ parser: XMLParser, foundCharacters string: String) {
        guard captureField != nil else { return }
        textBuffer.append(string)
    }

    func parser(_ parser: XMLParser, foundCDATA CDATABlock: Data) {
        guard captureField != nil,
              let text = String(data: CDATABlock, encoding: .utf8) else {
            return
        }
        textBuffer.append(text)
    }

    func parser(
        _ parser: XMLParser,
        didEndElement elementName: String,
        namespaceURI: String?,
        qualifiedName qName: String?
    ) {
        let element = localName(elementName)
        if element == "entry" {
            if let currentEntry {
                entries.append(currentEntry)
            }
            currentEntry = nil
            captureField = nil
            textBuffer = ""
            return
        }
        guard let captureField,
              element == captureField.elementName else {
            return
        }

        switch captureField {
        case .title:
            currentEntry?.title = textBuffer
        case .updated:
            let value = textBuffer.trimmingCharacters(in: .whitespacesAndNewlines)
            currentEntry?.updated = value.isEmpty ? nil : value
        case .content:
            currentEntry?.contentHTML = textBuffer
        }
        self.captureField = nil
        textBuffer = ""
    }

    func parser(_ parser: XMLParser, parseErrorOccurred parseError: Error) {
        parserError = parseError
    }

    private func localName(_ name: String) -> String {
        name.split(separator: ":").last.map(String.init) ?? name
    }
}

private enum AtomHTMLText {
    private static let blockElements: Set<String> = [
        "article",
        "blockquote",
        "div",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "ol",
        "p",
        "pre",
        "section",
        "table",
        "tr",
        "ul"
    ]

    static func clean(_ html: String) -> String {
        guard !html.isEmpty else { return "" }

        var output = ""
        var index = html.startIndex
        var ignoredElement: String?

        while index < html.endIndex {
            if html[index] == "<" {
                if html[index...].hasPrefix("<!--") {
                    let contentStart = html.index(index, offsetBy: 4)
                    if let commentEnd = html.range(
                        of: "-->",
                        range: contentStart..<html.endIndex
                    ) {
                        index = commentEnd.upperBound
                        continue
                    }
                    break
                }

                guard let tagEnd = html[index...].firstIndex(of: ">") else {
                    if ignoredElement == nil {
                        output.append(decodeEntities(String(html[index...])))
                    }
                    break
                }

                let tagStart = html.index(after: index)
                let rawTag = String(html[tagStart..<tagEnd])
                index = html.index(after: tagEnd)
                applyTag(
                    rawTag,
                    output: &output,
                    ignoredElement: &ignoredElement
                )
                continue
            }

            let nextTag = html[index...].firstIndex(of: "<") ?? html.endIndex
            if ignoredElement == nil {
                output.append(decodeEntities(String(html[index..<nextTag])))
            }
            index = nextTag
        }

        return collapseLines(output)
    }

    private static func applyTag(
        _ rawTag: String,
        output: inout String,
        ignoredElement: inout String?
    ) {
        let trimmed = rawTag.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let first = trimmed.first, first != "!", first != "?" else {
            return
        }

        let isClosing = first == "/"
        let body = trimmed.dropFirst(isClosing ? 1 : 0)
        let tagName = body
            .prefix { !$0.isWhitespace && $0 != "/" }
            .lowercased()
        guard !tagName.isEmpty else { return }

        if let ignored = ignoredElement {
            if isClosing, tagName == ignored {
                ignoredElement = nil
            }
            return
        }

        let isSelfClosing = trimmed.hasSuffix("/")
        if !isClosing, (tagName == "script" || tagName == "style") {
            if !isSelfClosing {
                ignoredElement = tagName
            }
            return
        }
        if tagName == "br" {
            if !output.isEmpty, output.last != "\n" {
                output.append("\n")
            }
            return
        }
        if tagName == "li" {
            if !isClosing {
                if !output.isEmpty, output.last != "\n" {
                    output.append("\n")
                }
                output.append("• ")
            }
            return
        }
        guard blockElements.contains(tagName) else { return }
        if !output.isEmpty, output.last != "\n" {
            output.append("\n")
        }
    }

    private static func decodeEntities(_ text: String) -> String {
        guard text.contains("&") else { return text }

        var result = ""
        var index = text.startIndex
        while index < text.endIndex {
            guard text[index] == "&" else {
                result.append(text[index])
                index = text.index(after: index)
                continue
            }

            let searchEnd = text.index(
                index,
                offsetBy: 16,
                limitedBy: text.endIndex
            ) ?? text.endIndex
            guard let semicolon = text[index..<searchEnd].firstIndex(of: ";") else {
                result.append("&")
                index = text.index(after: index)
                continue
            }

            let entityStart = text.index(after: index)
            let rawEntity = String(text[entityStart..<semicolon])
            if let decoded = decodeEntity(rawEntity) {
                result.append(contentsOf: decoded)
                index = text.index(after: semicolon)
            } else {
                result.append("&")
                index = text.index(after: index)
            }
        }
        return result
    }

    private static func decodeEntity(_ entity: String) -> String? {
        switch entity {
        case "amp":
            return "&"
        case "lt":
            return "<"
        case "gt":
            return ">"
        case "quot":
            return "\""
        case "apos":
            return "'"
        case "nbsp":
            return " "
        default:
            break
        }

        guard entity.hasPrefix("#") else { return nil }
        let valueText = entity.dropFirst()
        let value: UInt32?
        if valueText.hasPrefix("x") || valueText.hasPrefix("X") {
            value = UInt32(valueText.dropFirst(), radix: 16)
        } else {
            value = UInt32(valueText, radix: 10)
        }
        guard let value,
              value != 0,
              let scalar = UnicodeScalar(value) else {
            return nil
        }
        return String(scalar)
    }

    private static func collapseLines(_ value: String) -> String {
        value
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
            .replacingOccurrences(of: "\u{2028}", with: "\n")
            .replacingOccurrences(of: "\u{2029}", with: "\n")
            .components(separatedBy: "\n")
            .map { line in
                line
                    .split(whereSeparator: \.isWhitespace)
                    .joined(separator: " ")
            }
            .filter { !$0.isEmpty }
            .joined(separator: "\n")
    }
}

public struct UpdateService: Sendable {
    public typealias DataLoader =
        @Sendable (URLRequest) async throws -> (Data, URLResponse)

    private static let releasesURL = URL(
        string: "https://api.github.com/repos/ldcdut/inkfinch/releases?per_page=30"
    )!
    private static let releasesAtomURL = URL(
        string: "https://github.com/ldcdut/inkfinch/releases.atom"
    )!

    private let dataLoader: DataLoader

    public init(
        dataLoader: @escaping DataLoader = {
            try await URLSession.shared.data(for: $0)
        }
    ) {
        self.dataLoader = dataLoader
    }

    public func checkForUpdates(
        currentVersion: String
    ) async throws -> UpdateCheckOutcome {
        guard let current = InkfinchReleaseVersion(currentVersion) else {
            throw UpdateCheckError.invalidCurrentVersion
        }

        let request = Self.makeRequest(
            url: Self.releasesURL,
            accept: "application/vnd.github+json",
            currentVersion: currentVersion
        )
        let (data, response) = try await dataLoader(request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw UpdateCheckError.malformedResponse
        }

        switch httpResponse.statusCode {
        case 200:
            let latest = try UpdateReleaseSelector.latestRelease(from: data)
            return outcome(
                latest: latest,
                current: current,
                currentVersion: currentVersion
            )
        case 403, 429:
            return try await checkAtomFallback(
                current: current,
                currentVersion: currentVersion
            )
        default:
            throw UpdateCheckError.unexpectedStatus(httpResponse.statusCode)
        }
    }

    private func checkAtomFallback(
        current: InkfinchReleaseVersion,
        currentVersion: String
    ) async throws -> UpdateCheckOutcome {
        let request = Self.makeRequest(
            url: Self.releasesAtomURL,
            accept: "application/atom+xml, application/xml;q=0.9, */*;q=0.1",
            currentVersion: currentVersion
        )
        let (data, response) = try await dataLoader(request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw UpdateCheckError.malformedResponse
        }
        guard httpResponse.statusCode == 200 else {
            throw UpdateCheckError.unexpectedStatus(httpResponse.statusCode)
        }

        let latest = try UpdateReleaseSelector.latestRelease(fromAtom: data)
        return outcome(
            latest: latest,
            current: current,
            currentVersion: currentVersion
        )
    }

    private func outcome(
        latest: UpdateRelease?,
        current: InkfinchReleaseVersion,
        currentVersion: String
    ) -> UpdateCheckOutcome {
        guard let latest else {
            return .noCompatibleRelease(currentVersion: currentVersion)
        }
        if latest.version > current {
            return .available(latest)
        }
        return .upToDate(currentVersion: currentVersion)
    }

    private static func makeRequest(
        url: URL,
        accept: String,
        currentVersion: String
    ) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        request.setValue(accept, forHTTPHeaderField: "Accept")
        request.setValue(
            "Inkfinch/\(currentVersion)",
            forHTTPHeaderField: "User-Agent"
        )
        if url.host?.lowercased() == "api.github.com" {
            request.setValue(
                "2022-11-28",
                forHTTPHeaderField: "X-GitHub-Api-Version"
            )
        }
        return request
    }
}
