import Foundation
import XCTest
@testable import InkfinchCore

final class UpdateCheckerTests: XCTestCase {
    func testReleaseVersionParsesAndComparesNativeBuildsNumerically() throws {
        let buildFour = try XCTUnwrap(InkfinchReleaseVersion("v1.0.1-native.4"))
        let buildTen = try XCTUnwrap(InkfinchReleaseVersion("v1.0.1-native.10"))
        let nextMinor = try XCTUnwrap(InkfinchReleaseVersion("v1.0.2-native.1"))

        XCTAssertLessThan(buildFour, buildTen)
        XCTAssertLessThan(buildTen, nextMinor)
        XCTAssertEqual(buildFour.major, 1)
        XCTAssertEqual(buildFour.minor, 0)
        XCTAssertEqual(buildFour.patch, 1)
        XCTAssertEqual(buildFour.nativeBuild, 4)

        XCTAssertNil(InkfinchReleaseVersion("1.0.1-native.4"))
        XCTAssertNil(InkfinchReleaseVersion("v1.0.1"))
        XCTAssertNil(InkfinchReleaseVersion("v1.0.1-native.0"))
        XCTAssertNil(InkfinchReleaseVersion("v1.0.1-native.04"))
        XCTAssertNil(InkfinchReleaseVersion("v01.0.1-native.4"))
    }

    func testSelectorChoosesHighestCompatibleReleaseAndRejectsUnsafeEntries() throws {
        let data = try releaseData([
            release(
                tag: "v1.0.1-native.99",
                draft: true,
                assets: [
                    (
                        "Inkfinch-1.0.1-native-macos-arm64.dmg",
                        "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.99/Inkfinch.dmg"
                    )
                ]
            ),
            release(
                tag: "v1.0.1-native.4",
                assets: [
                    (
                        "Inkfinch-1.0.1-native-macos-arm64.dmg",
                        "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.4/Inkfinch.dmg"
                    )
                ]
            ),
            release(
                tag: "v1.0.1-native.10",
                assets: [
                    (
                        "Inkfinch-1.0.1-native-macos-arm64.dmg",
                        "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.10/Inkfinch.dmg"
                    )
                ]
            ),
            release(
                tag: "v1.0.2-native.11",
                assets: [
                    (
                        "Inkfinch-1.0.2-native-macos-arm64.dmg",
                        "https://example.com/ldcdut/inkfinch/releases/download/v1.0.2-native.11/Inkfinch.dmg"
                    )
                ]
            ),
            release(
                tag: "v1.0.3-native.1",
                assets: [
                    (
                        "Inkfinch-1.0.3-native-win-x64.zip",
                        "https://github.com/ldcdut/inkfinch/releases/download/v1.0.3-native.1/Inkfinch.zip"
                    )
                ]
            ),
        ])

        let latest = try XCTUnwrap(UpdateReleaseSelector.latestRelease(from: data))
        XCTAssertEqual(latest.tagName, "v1.0.1-native.10")
        XCTAssertEqual(latest.assetName, "Inkfinch-1.0.1-native-macos-arm64.dmg")
        XCTAssertEqual(latest.downloadURL.host, "github.com")
    }

    func testSelectorReturnsNilWhenThereIsNoCompatibleMacRelease() throws {
        let data = try releaseData([
            release(
                tag: "v1.0.2-native.1",
                assets: [
                    (
                        "Inkfinch-1.0.2-native-win-x64.zip",
                        "https://github.com/ldcdut/inkfinch/releases/download/v1.0.2-native.1/Inkfinch.zip"
                    )
                ]
            )
        ])

        XCTAssertNil(try UpdateReleaseSelector.latestRelease(from: data))
    }

    func testServiceReturnsAvailableUpdateAndSendsExpectedRequest() async throws {
        let data = try releaseData([
            release(
                tag: "v1.0.1-native.5",
                assets: [
                    (
                        "Inkfinch-1.0.1-native-macos-arm64.dmg",
                        "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.5/Inkfinch.dmg"
                    )
                ]
            )
        ])
        let recorder = RequestRecorder()
        let service = UpdateService { request in
            await recorder.record(request)
            let response = try XCTUnwrap(
                HTTPURLResponse(
                    url: request.url!,
                    statusCode: 200,
                    httpVersion: nil,
                    headerFields: nil
                )
            )
            return (data, response)
        }

        let outcome = try await service.checkForUpdates(
            currentVersion: "v1.0.1-native.4"
        )
        guard case .available(let release) = outcome else {
            return XCTFail("Expected an available update.")
        }
        XCTAssertEqual(release.tagName, "v1.0.1-native.5")

        let request = await recorder.request
        XCTAssertEqual(
            request?.url?.absoluteString,
            "https://api.github.com/repos/ldcdut/inkfinch/releases?per_page=30"
        )
        XCTAssertEqual(
            request?.value(forHTTPHeaderField: "Accept"),
            "application/vnd.github+json"
        )
        XCTAssertEqual(
            request?.value(forHTTPHeaderField: "User-Agent"),
            "Inkfinch/v1.0.1-native.4"
        )
    }

    func testServiceReportsUpToDateAndNoCompatibleRelease() async throws {
        let newerData = try releaseData([
            release(
                tag: "v1.0.1-native.5",
                assets: [
                    (
                        "Inkfinch-1.0.1-native-macos-arm64.dmg",
                        "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.5/Inkfinch.dmg"
                    )
                ]
            )
        ])
        let upToDateService = UpdateService { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: nil,
                headerFields: nil
            )!
            return (newerData, response)
        }
        let upToDate = try await upToDateService.checkForUpdates(
            currentVersion: "v1.0.1-native.5"
        )
        XCTAssertEqual(upToDate, .upToDate(currentVersion: "v1.0.1-native.5"))

        let emptyData = try releaseData([])
        let emptyService = UpdateService { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: nil,
                headerFields: nil
            )!
            return (emptyData, response)
        }
        let noCompatible = try await emptyService.checkForUpdates(
            currentVersion: "v1.0.1-native.5"
        )
        XCTAssertEqual(
            noCompatible,
            .noCompatibleRelease(currentVersion: "v1.0.1-native.5")
        )
    }

    func testServiceMapsHTTPAndPayloadErrors() async throws {
        let recorder = RequestRecorder()
        let unavailable = UpdateService { request in
            await recorder.record(request)
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 503,
                httpVersion: nil,
                headerFields: nil
            )!
            return (Data(), response)
        }
        await XCTAssertThrowsErrorAsync(try await unavailable.checkForUpdates(
            currentVersion: "v1.0.1-native.4"
        )) { error in
            XCTAssertEqual(error as? UpdateCheckError, .unexpectedStatus(503))
        }
        let unavailableRequests = await recorder.requests
        XCTAssertEqual(unavailableRequests.count, 1)

        let malformed = UpdateService { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: nil,
                headerFields: nil
            )!
            return (Data("not-json".utf8), response)
        }
        await XCTAssertThrowsErrorAsync(try await malformed.checkForUpdates(
            currentVersion: "v1.0.1-native.4"
        )) { error in
            XCTAssertEqual(error as? UpdateCheckError, .malformedResponse)
        }

        let offline = UpdateService { _ in
            throw URLError(.notConnectedToInternet)
        }
        await XCTAssertThrowsErrorAsync(try await offline.checkForUpdates(
            currentVersion: "v1.0.1-native.4"
        )) { error in
            XCTAssertEqual((error as? URLError)?.code, .notConnectedToInternet)
        }

        do {
            _ = try await offline.checkForUpdates(currentVersion: "1.0.1")
            XCTFail("Invalid current versions must be rejected before networking.")
        } catch {
            XCTAssertEqual(error as? UpdateCheckError, .invalidCurrentVersion)
        }
    }

    func testServiceFallsBackToAtomOn403And429() async throws {
        let atomData = atomFeed([
            atomEntry(
                tag: "v1.0.1-native.4",
                title: "Inkfinch v1.0.1 Native Preview 4",
                html: "<p>旧版本</p>"
            ),
            atomEntry(
                tag: "v1.0.1-native.5",
                title: "Inkfinch v1.0.1 Native Preview 5",
                html: """
                <h2>更新内容</h2>
                <ul>
                  <li>修复 &amp; 验证</li>
                  <li><code>Inkfinch</code></li>
                </ul>
                <p>结束<br>下一行</p>
                <script>不应显示</script>
                """
            ),
        ])
        let expectedDownloadURL =
            "https://github.com/ldcdut/inkfinch/releases/download/"
            + "v1.0.1-native.5/Inkfinch-1.0.1-native-macos-arm64.dmg"

        for statusCode in [403, 429] {
            let recorder = RequestRecorder()
            let service = UpdateService { request in
                await recorder.record(request)
                let url = request.url!
                if url.absoluteString
                    == "https://api.github.com/repos/ldcdut/inkfinch/releases?per_page=30" {
                    let response = HTTPURLResponse(
                        url: url,
                        statusCode: statusCode,
                        httpVersion: nil,
                        headerFields: nil
                    )!
                    return (Data(), response)
                }
                if url.absoluteString
                    == "https://github.com/ldcdut/inkfinch/releases.atom" {
                    let response = HTTPURLResponse(
                        url: url,
                        statusCode: 200,
                        httpVersion: nil,
                        headerFields: nil
                    )!
                    return (atomData, response)
                }
                throw URLError(.badURL)
            }

            let outcome = try await service.checkForUpdates(
                currentVersion: "v1.0.1-native.4"
            )
            guard case .available(let release) = outcome else {
                XCTFail("Expected Atom fallback to return an update for \(statusCode).")
                continue
            }

            XCTAssertEqual(release.tagName, "v1.0.1-native.5")
            XCTAssertEqual(release.name, "Inkfinch v1.0.1 Native Preview 5")
            XCTAssertEqual(
                release.downloadURL.absoluteString,
                expectedDownloadURL
            )
            XCTAssertEqual(
                release.assetName,
                "Inkfinch-1.0.1-native-macos-arm64.dmg"
            )
            XCTAssertNil(release.assetSize)
            XCTAssertEqual(
                release.notes,
                "更新内容\n• 修复 & 验证\n• Inkfinch\n结束\n下一行"
            )

            let requests = await recorder.requests
            XCTAssertEqual(requests.count, 2)
            XCTAssertEqual(
                requests.first?.url?.absoluteString,
                "https://api.github.com/repos/ldcdut/inkfinch/releases?per_page=30"
            )
            XCTAssertEqual(
                requests.last?.url?.absoluteString,
                "https://github.com/ldcdut/inkfinch/releases.atom"
            )
            XCTAssertTrue(
                requests.last?.value(forHTTPHeaderField: "Accept")?
                    .hasPrefix("application/atom+xml") == true
            )
            XCTAssertEqual(
                requests.last?.value(forHTTPHeaderField: "User-Agent"),
                "Inkfinch/v1.0.1-native.4"
            )
            XCTAssertNil(
                requests.last?.value(
                    forHTTPHeaderField: "X-GitHub-Api-Version"
                )
            )
        }
    }

    func testServiceReportsAtomFailureWhenFallbackAlsoFails() async throws {
        let httpFailure = UpdateService { request in
            let isAtom = request.url?.host == "github.com"
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: isAtom ? 500 : 403,
                httpVersion: nil,
                headerFields: nil
            )!
            return (Data(), response)
        }
        await XCTAssertThrowsErrorAsync(try await httpFailure.checkForUpdates(
            currentVersion: "v1.0.1-native.4"
        )) { error in
            XCTAssertEqual(error as? UpdateCheckError, .unexpectedStatus(500))
        }

        let malformedAtom = UpdateService { request in
            let isAtom = request.url?.host == "github.com"
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: isAtom ? 200 : 403,
                httpVersion: nil,
                headerFields: nil
            )!
            return (isAtom ? Data("<feed><entry>".utf8) : Data(), response)
        }
        await XCTAssertThrowsErrorAsync(try await malformedAtom.checkForUpdates(
            currentVersion: "v1.0.1-native.4"
        )) { error in
            XCTAssertEqual(error as? UpdateCheckError, .malformedResponse)
        }
    }

    func testServiceMapsAtomWithoutCompatibleRelease() async throws {
        let stableOnlyFeed = atomFeed([
            atomEntry(
                tag: "v1.0.2",
                title: "Stable",
                html: "<p>不是原生预览版本</p>"
            )
        ])
        let service = UpdateService { request in
            let isAtom = request.url?.host == "github.com"
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: isAtom ? 200 : 403,
                httpVersion: nil,
                headerFields: nil
            )!
            return (isAtom ? stableOnlyFeed : Data(), response)
        }

        let outcome = try await service.checkForUpdates(
            currentVersion: "v1.0.1-native.4"
        )
        XCTAssertEqual(
            outcome,
            .noCompatibleRelease(currentVersion: "v1.0.1-native.4")
        )
    }

    func testAtomSelectorHandlesCompatibleFilteringAndMalformedFeeds() throws {
        let compatibleFeed = atomFeed([
            atomEntry(
                tag: "v1.0.1-native.4",
                title: "Preview 4",
                html: "<p>旧版本</p>"
            ),
            atomEntry(
                tag: "v1.0.1-native.10",
                title: "Preview 10",
                html: "<p>最新原生版本</p>"
            ),
            atomEntry(
                tag: "v1.0.2-native.1",
                title: "Malicious Link",
                html: "<p>不应选择</p>",
                link: "https://example.com/ldcdut/inkfinch/releases/tag/v1.0.2-native.1"
            ),
        ])
        let selected = try XCTUnwrap(
            UpdateReleaseSelector.latestRelease(fromAtom: compatibleFeed)
        )
        XCTAssertEqual(selected.tagName, "v1.0.1-native.10")
        XCTAssertEqual(
            selected.downloadURL.absoluteString,
            "https://github.com/ldcdut/inkfinch/releases/download/"
                + "v1.0.1-native.10/Inkfinch-1.0.1-native-macos-arm64.dmg"
        )

        let stableOnlyFeed = atomFeed([
            atomEntry(
                tag: "v1.0.2",
                title: "Stable",
                html: "<p>不是原生预览版本</p>"
            )
        ])
        XCTAssertNil(
            try UpdateReleaseSelector.latestRelease(fromAtom: stableOnlyFeed)
        )

        XCTAssertThrowsError(
            try UpdateReleaseSelector.latestRelease(
                fromAtom: Data("<feed><entry>".utf8)
            )
        ) { error in
            XCTAssertEqual(error as? UpdateCheckError, .malformedResponse)
        }
        XCTAssertThrowsError(
            try UpdateReleaseSelector.latestRelease(
                fromAtom: Data("<rss></rss>".utf8)
            )
        ) { error in
            XCTAssertEqual(error as? UpdateCheckError, .malformedResponse)
        }
    }

    func testAtomDownloadURLConstructionIsStrict() throws {
        let version = try XCTUnwrap(
            InkfinchReleaseVersion("v1.0.1-native.10")
        )
        XCTAssertEqual(
            UpdateReleaseSelector.atomAssetName(for: version),
            "Inkfinch-1.0.1-native-macos-arm64.dmg"
        )

        let url = try XCTUnwrap(
            UpdateReleaseSelector.atomDownloadURL(for: version)
        )
        XCTAssertEqual(
            url.absoluteString,
            "https://github.com/ldcdut/inkfinch/releases/download/"
                + "v1.0.1-native.10/Inkfinch-1.0.1-native-macos-arm64.dmg"
        )
        let components = try XCTUnwrap(
            URLComponents(url: url, resolvingAgainstBaseURL: false)
        )
        XCTAssertEqual(components.scheme, "https")
        XCTAssertEqual(components.host, "github.com")
        XCTAssertNil(components.port)
        XCTAssertNil(components.user)
        XCTAssertNil(components.query)
        XCTAssertNil(components.fragment)
    }

    func testSettingsDefaultsAndPersistsUpdatePreferences() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("inkfinch-update-settings-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = SettingsStore(fileURL: directory.appendingPathComponent("settings.json"))
        var preferences = Preferences()
        preferences.autoCheckUpdates = false
        let checkedAt = Date(timeIntervalSince1970: 1_800_000_000)
        let settings = AppSettings(
            lastUpdateCheckAt: checkedAt,
            preferences: preferences
        )

        try store.save(settings)
        XCTAssertEqual(store.load(), settings)

        let legacy = try JSONDecoder().decode(
            Preferences.self,
            from: Data(#"{"theme":"night"}"#.utf8)
        )
        XCTAssertTrue(legacy.autoCheckUpdates)

        let legacySettings = try JSONDecoder().decode(
            AppSettings.self,
            from: Data(#"{"recentFiles":["/tmp/a.md"]}"#.utf8)
        )
        XCTAssertNil(legacySettings.lastUpdateCheckAt)
    }

    private func release(
        tag: String,
        draft: Bool = false,
        assets: [(name: String, url: String)]
    ) -> [String: Any] {
        [
            "tag_name": tag,
            "name": "Inkfinch \(tag)",
            "body": "更新内容",
            "draft": draft,
            "prerelease": true,
            "published_at": "2026-12-16T03:49:05Z",
            "assets": assets.map { asset in
                [
                    "name": asset.name,
                    "size": 13_621_401,
                    "browser_download_url": asset.url
                ] as [String: Any]
            }
        ]
    }

    private func releaseData(_ releases: [[String: Any]]) throws -> Data {
        try JSONSerialization.data(withJSONObject: releases)
    }

    private func atomEntry(
        tag: String,
        title: String,
        html: String,
        link: String? = nil,
        updated: String = "2026-12-16T03:49:05Z"
    ) -> String {
        let releaseLink = link
            ?? "https://github.com/ldcdut/inkfinch/releases/tag/\(tag)"
        return """
        <entry>
          <id>tag:github.com,2008:Repository/1/\(xmlEscape(tag))</id>
          <updated>\(xmlEscape(updated))</updated>
          <link rel="alternate" type="text/html" href="\(xmlEscape(releaseLink))"/>
          <title>\(xmlEscape(title))</title>
          <content type="html">\(xmlEscape(html))</content>
        </entry>
        """
    }

    private func atomFeed(_ entries: [String]) -> Data {
        let xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <title>Release notes from inkfinch</title>
          \(entries.joined(separator: "\n"))
        </feed>
        """
        return Data(xml.utf8)
    }

    private func xmlEscape(_ value: String) -> String {
        value
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\"", with: "&quot;")
    }
}

private actor RequestRecorder {
    private(set) var requests: [URLRequest] = []

    var request: URLRequest? {
        requests.first
    }

    func record(_ request: URLRequest) {
        requests.append(request)
    }
}

private func XCTAssertThrowsErrorAsync<T>(
    _ expression: @autoclosure () async throws -> T,
    _ errorHandler: (Error) -> Void,
    file: StaticString = #filePath,
    line: UInt = #line
) async {
    do {
        _ = try await expression()
        XCTFail("Expected expression to throw.", file: file, line: line)
    } catch {
        errorHandler(error)
    }
}
