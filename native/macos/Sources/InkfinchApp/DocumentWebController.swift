import AppKit
import Foundation
import InkfinchCore
import WebKit

final class DocumentWebController: NSObject, ObservableObject {
    @Published private(set) var isReady = false
    @Published private(set) var loadError: String?

    var onMessage: (([String: Any]) -> Void)?

    private(set) var webView: WKWebView?
    private var rendererDirectory: URL?
    private var pendingMessages: [[String: Any]] = []
    private var messageProxy: ScriptMessageProxy?
    private var schemeProxy: AssetSchemeProxy?
    private var appSchemeProxy: AssetSchemeProxy?

    func makeWebView() -> WKWebView {
        if let webView {
            return webView
        }

        let configuration = WKWebViewConfiguration()
        let userContentController = WKUserContentController()
        let errorCapture = WKUserScript(
            source: """
            window.__inkfinchErrors = [];
            window.addEventListener("error", function (event) {
              var message = String(event.message || event.error || "resource error");
              window.__inkfinchErrors.push(message);
              try {
                window.webkit.messageHandlers.inkfinch.postMessage({ type: "debug", message: message });
              } catch (_) {}
            });
            window.addEventListener("unhandledrejection", function (event) {
              var message = String(event.reason && (event.reason.stack || event.reason.message) || event.reason || "unhandled rejection");
              window.__inkfinchErrors.push(message);
              try {
                window.webkit.messageHandlers.inkfinch.postMessage({ type: "debug", message: message });
              } catch (_) {}
            });
            """,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        userContentController.addUserScript(errorCapture)
        let messageProxy = ScriptMessageProxy { [weak self] message in
            self?.receiveScriptMessage(message)
        }
        self.messageProxy = messageProxy
        userContentController.add(messageProxy, name: "inkfinch")

        let schemeProxy = AssetSchemeProxy { [weak self] task in
            self?.handleAssetRequest(task)
        }
        self.schemeProxy = schemeProxy
        configuration.setURLSchemeHandler(schemeProxy, forURLScheme: "inkfinch-asset")
        let appSchemeProxy = AssetSchemeProxy { [weak self] task in
            self?.handleAppRequest(task)
        }
        self.appSchemeProxy = appSchemeProxy
        configuration.setURLSchemeHandler(appSchemeProxy, forURLScheme: "inkfinch-app")
        configuration.userContentController = userContentController

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsMagnification = false
        if #available(macOS 13.3, *) {
            webView.isInspectable = true
        }
        self.webView = webView

        loadRenderer(into: webView)
        return webView
    }

    func send(_ message: [String: Any]) {
        if isReady {
            inject(message)
        } else {
            pendingMessages.append(message)
        }
    }

    func printDocument() {
        guard let webView else { return }
        let printInfo = NSPrintInfo.shared.copy() as? NSPrintInfo ?? NSPrintInfo.shared
        printInfo.horizontalPagination = .fit
        printInfo.verticalPagination = .automatic
        printInfo.topMargin = 24
        printInfo.bottomMargin = 24
        printInfo.leftMargin = 24
        printInfo.rightMargin = 24
        let operation = webView.printOperation(with: printInfo)
        operation.showsPrintPanel = true
        operation.showsProgressPanel = true
        operation.run()
    }

    @MainActor
    func createPDF() async throws -> Data {
        guard let webView else {
            throw NSError(
                domain: "io.inkfinch.reader",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "文档尚未加载"]
            )
        }
        let configuration = WKPDFConfiguration()
        return try await withCheckedThrowingContinuation { continuation in
            webView.createPDF(configuration: configuration) { result in
                continuation.resume(with: result)
            }
        }
    }

    @MainActor
    func evaluateJavaScript(_ script: String) async throws -> Any? {
        guard let webView else {
            throw NSError(
                domain: "io.inkfinch.reader",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "文档视图尚未创建"]
            )
        }
        return try await withCheckedThrowingContinuation { continuation in
            webView.evaluateJavaScript(script) { value, error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume(returning: value)
                }
            }
        }
    }

    private func loadRenderer(into webView: WKWebView) {
        guard let indexURL = locateRendererIndex() else {
            loadError = "未找到共享文档渲染器，请先运行 npm run build:native:renderer。"
            webView.loadHTMLString(Self.fallbackHTML, baseURL: nil)
            return
        }
        rendererDirectory = indexURL.deletingLastPathComponent()
        loadError = nil
        guard let appURL = URL(string: "inkfinch-app://local/index.html") else {
            loadError = "无法构造渲染器地址。"
            return
        }
        webView.load(URLRequest(url: appURL))
    }

    private func locateRendererIndex() -> URL? {
        if let bundled = Bundle.main.url(
            forResource: "index",
            withExtension: "html",
            subdirectory: "Renderer"
        ) {
            return bundled
        }

        let environment = ProcessInfo.processInfo.environment
        if let override = environment["INKFINCH_RENDERER_DIR"], !override.isEmpty {
            let candidate = URL(fileURLWithPath: override, isDirectory: true)
                .appendingPathComponent("index.html")
            if FileManager.default.fileExists(atPath: candidate.path) {
                return candidate
            }
        }

        let sourceDirectory = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        let repositoryCandidate = sourceDirectory
            .appendingPathComponent("../../../shared/editor/dist/index.html")
            .standardizedFileURL
        if FileManager.default.fileExists(atPath: repositoryCandidate.path) {
            return repositoryCandidate
        }
        return nil
    }

    private func receiveScriptMessage(_ message: WKScriptMessage) {
        let payload: [String: Any]?
        if let dictionary = message.body as? [String: Any] {
            payload = dictionary
        } else if let string = message.body as? String,
                  let data = string.data(using: .utf8),
                  let dictionary = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            payload = dictionary
        } else {
            payload = nil
        }

        guard let payload else { return }
        let handle = { [weak self] in
            guard let self else { return }
            if (payload["type"] as? String) == "debug" {
                print("INKFINCH_RENDERER_DEBUG \(payload["message"] ?? "")")
                fflush(stdout)
            }
            if (payload["type"] as? String) == "ready" {
                self.isReady = true
                self.loadError = nil
                let queued = self.pendingMessages
                self.pendingMessages.removeAll()
                self.onMessage?(payload)
                for queuedMessage in queued
                where !["openDocument", "setPreferences"].contains(queuedMessage["type"] as? String ?? "") {
                    self.inject(queuedMessage)
                }
                return
            }
            self.onMessage?(payload)
        }
        if Thread.isMainThread {
            handle()
        } else {
            DispatchQueue.main.async(execute: handle)
        }
    }

    private func inject(_ message: [String: Any]) {
        guard let webView,
              JSONSerialization.isValidJSONObject(message),
              let data = try? JSONSerialization.data(withJSONObject: message, options: []),
              var json = String(data: data, encoding: .utf8) else {
            return
        }
        json = json
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        let script = "window.InkfinchNative && window.InkfinchNative.receive(\(json));"
        webView.evaluateJavaScript(script) { _, error in
            if let error {
                DispatchQueue.main.async {
                    self.loadError = "渲染器通信失败：\(error.localizedDescription)"
                }
            }
        }
    }

    private func handleAssetRequest(_ task: WKURLSchemeTask) {
        guard let url = task.request.url,
              url.scheme == "inkfinch-asset",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let encodedPath = components.queryItems?.first(where: { $0.name == "path" })?.value,
              let path = encodedPath.removingPercentEncoding,
              PathUtilities.isAbsolutePath(path),
              PathUtilities.isSupportedImage(path) else {
            task.didFailWithError(
                NSError(
                    domain: NSURLErrorDomain,
                    code: NSURLErrorBadURL,
                    userInfo: [NSLocalizedDescriptionKey: "无效的本地图片地址"]
                )
            )
            return
        }

        do {
            let data = try Data(contentsOf: URL(fileURLWithPath: path))
            let response = URLResponse(
                url: url,
                mimeType: FileSystemService.mimeType(for: path),
                expectedContentLength: data.count,
                textEncodingName: nil
            )
            task.didReceive(response)
            task.didReceive(data)
            task.didFinish()
        } catch {
            task.didFailWithError(error)
        }
    }

    private func handleAppRequest(_ task: WKURLSchemeTask) {
        guard let url = task.request.url,
              url.scheme == "inkfinch-app",
              let rendererDirectory else {
            failSchemeTask(
                task,
                error: NSError(
                    domain: NSURLErrorDomain,
                    code: NSURLErrorFileDoesNotExist,
                    userInfo: [NSLocalizedDescriptionKey: "渲染器尚未就绪"]
                )
            )
            return
        }

        let requestedPath = url.path.removingPercentEncoding ?? url.path
        let relativePath = requestedPath
            .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let fileURL = rendererDirectory
            .appendingPathComponent(relativePath.isEmpty ? "index.html" : relativePath)
            .standardizedFileURL
        let allowedRoot = rendererDirectory.standardizedFileURL.path
        guard fileURL.path == allowedRoot || fileURL.path.hasPrefix("\(allowedRoot)/") else {
            failSchemeTask(
                task,
                error: NSError(
                    domain: NSURLErrorDomain,
                    code: NSURLErrorNoPermissionsToReadFile,
                    userInfo: [NSLocalizedDescriptionKey: "禁止访问渲染器目录之外的资源"]
                )
            )
            return
        }

        do {
            let data = try Data(contentsOf: fileURL)
            let response = URLResponse(
                url: url,
                mimeType: Self.webMimeType(for: fileURL.path),
                expectedContentLength: data.count,
                textEncodingName: fileURL.pathExtension.lowercased() == "html" ? "utf-8" : nil
            )
            task.didReceive(response)
            task.didReceive(data)
            task.didFinish()
        } catch {
            failSchemeTask(task, error: error)
        }
    }

    private func failSchemeTask(_ task: WKURLSchemeTask, error: Error) {
        task.didFailWithError(error)
    }

    private static func webMimeType(for path: String) -> String {
        switch (path as NSString).pathExtension.lowercased() {
        case "html": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "ttf": return "font/ttf"
        case "otf": return "font/otf"
        default: return FileSystemService.mimeType(for: path)
        }
    }

    private static let fallbackHTML = """
    <!doctype html>
    <html lang="zh-CN">
    <head>
      <meta charset="utf-8">
      <style>
        html,body{height:100%;margin:0;background:#f7f7f7;color:#555;font:14px -apple-system,BlinkMacSystemFont,sans-serif}
        main{height:100%;display:grid;place-items:center;padding:32px;text-align:center}
        code{background:#e9e9e9;padding:2px 5px;border-radius:4px}
      </style>
    </head>
    <body><main>共享文档渲染器尚未构建。请先运行 <code>npm run build:native:renderer</code>。</main></body>
    </html>
    """

    @MainActor
    func diagnostics() async -> String {
        let script = """
        JSON.stringify({
          readyState: document.readyState,
          bodyText: (document.body && document.body.innerText || "").slice(0, 300),
          rootHTML: (document.getElementById("root") && document.getElementById("root").innerHTML || "").slice(0, 500),
          scriptCount: document.scripts.length,
          bridge: typeof window.InkfinchNative,
          errors: window.__inkfinchErrors || [],
          location: location.href
        })
        """
        return (try? await evaluateJavaScript(script)) as? String ?? "{}"
    }
}

extension DocumentWebController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loadError = nil
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loadError = "文档渲染器加载失败：\(error.localizedDescription)"
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        loadError = "文档渲染器加载失败：\(error.localizedDescription)"
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        isReady = false
        loadError = nil
        pendingMessages.removeAll()
        loadRenderer(into: webView)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.scheme == "inkfinch-app" {
            decisionHandler(.allow)
            return
        }
        if url.isFileURL {
            if let rendererDirectory,
               url.standardizedFileURL.path.hasPrefix(rendererDirectory.standardizedFileURL.path) {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
            return
        }
        if url.absoluteString.hasPrefix("about:") || url.absoluteString.hasPrefix("data:") {
            decisionHandler(.allow)
            return
        }
        if navigationAction.navigationType == .linkActivated,
           ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }
}

private final class ScriptMessageProxy: NSObject, WKScriptMessageHandler {
    private let handler: (WKScriptMessage) -> Void

    init(handler: @escaping (WKScriptMessage) -> Void) {
        self.handler = handler
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        handler(message)
    }
}

private final class AssetSchemeProxy: NSObject, WKURLSchemeHandler {
    private let handler: (WKURLSchemeTask) -> Void

    init(handler: @escaping (WKURLSchemeTask) -> Void) {
        self.handler = handler
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        handler(urlSchemeTask)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}
