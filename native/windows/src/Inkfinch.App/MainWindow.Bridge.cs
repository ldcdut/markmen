using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Runtime.InteropServices;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.Web.WebView2.Core;
using Windows.System;
using Windows.Storage.Pickers;
using Windows.Storage.Streams;
using WinRT.Interop;

namespace Inkfinch.App;

public sealed partial class MainWindow
{
    private const string WebView2DownloadUrl =
        "https://developer.microsoft.com/microsoft-edge/webview2/";
    private static readonly JsonSerializerOptions NativeJsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private readonly SemaphoreSlim _sendGate = new(1, 1);
    private CoreWebView2? _coreWebView2;
    private string? _rendererDocumentId;
    private bool _activeDocumentSyncRunning;
    private bool _activeDocumentSyncRequested;
    private int _rendererOperationDepth;
    private bool _resyncRendererAfterOperation;
    private bool _hasSelection;
    private string? _linkHref;

    private void OnUndoClick(object sender, RoutedEventArgs e) =>
        _ = SendBridgeAsync(new { type = "undo" });

    private void OnRedoClick(object sender, RoutedEventArgs e) =>
        _ = SendBridgeAsync(new { type = "redo" });

    private void OnFormatClick(object sender, RoutedEventArgs e)
    {
        if (sender is MenuFlyoutItem { Tag: string command } && command.Length > 0)
        {
            _ = SendBridgeAsync(new { type = "format", command });
        }
    }

    private void OnMathBlockClick(object sender, RoutedEventArgs e) =>
        _ = SendBridgeAsync(new { type = "insertMathBlock" });

    private async void OnCutClick(object sender, RoutedEventArgs e) =>
        await ExecuteClipboardCommandAsync("cut");

    private async void OnCopyClick(object sender, RoutedEventArgs e) =>
        await ExecuteClipboardCommandAsync("copy");

    private async void OnPasteClick(object sender, RoutedEventArgs e) =>
        await ExecuteClipboardCommandAsync("paste");

    private async void OnSelectAllClick(object sender, RoutedEventArgs e) =>
        await ExecuteClipboardCommandAsync("selectAll");

    private void OnToggleSourceModeClick(object sender, RoutedEventArgs e) => ToggleSourceMode();

    private void ToggleSourceMode()
    {
        _sourceMode = !_sourceMode;
        _ = SendBridgeAsync(new { type = "setSourceMode", sourceMode = _sourceMode });
    }

    private void OnThemeMenuClick(object sender, RoutedEventArgs e)
    {
        if (sender is not MenuFlyoutItem { Tag: string theme })
        {
            return;
        }

        _settings.Preferences.Theme = ThemeNames.Normalize(theme);
        _settings.Preferences.FollowSystem = false;
        ApplyTheme();
        ScheduleSettingsSave();
        _ = SendPreferencesAsync();
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            try
            {
                var browserVersion = CoreWebView2Environment.GetAvailableBrowserVersionString();
                if (string.IsNullOrWhiteSpace(browserVersion))
                {
                    throw new InvalidOperationException("WebView2 Runtime is unavailable.");
                }
            }
            catch (Exception)
            {
                LoadingOverlay.Visibility = Visibility.Collapsed;
                await ShowWebView2InstallPromptAsync();
                return;
            }

            var rendererDirectory = ResolveRendererDirectory();
            await DocumentWebView.EnsureCoreWebView2Async();
            _coreWebView2 = DocumentWebView.CoreWebView2
                ?? throw new InvalidOperationException("WebView2 初始化失败。");

            _coreWebView2.Settings.IsStatusBarEnabled = false;
            _coreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            _coreWebView2.Settings.AreDefaultScriptDialogsEnabled = false;
            _coreWebView2.Settings.IsWebMessageEnabled = true;
            _coreWebView2.Settings.AreDevToolsEnabled = System.Diagnostics.Debugger.IsAttached;

            await InitializeWebInteractionAsync();
            _coreWebView2.WebMessageReceived += OnWebMessageReceived;
            _coreWebView2.WebResourceRequested += OnWebResourceRequested;
            _coreWebView2.NavigationStarting += OnNavigationStarting;
            _coreWebView2.NewWindowRequested += OnNewWindowRequested;
            _coreWebView2.AddWebResourceRequestedFilter(
                "https://inkfinch-asset.local/*",
                CoreWebView2WebResourceContext.All);
            _coreWebView2.SetVirtualHostNameToFolderMapping(
                "inkfinch-app.local",
                rendererDirectory,
                CoreWebView2HostResourceAccessKind.Allow);
            _coreWebView2.Navigate("https://inkfinch-app.local/index.html");
        }
        catch (Exception exception)
        {
            LoadingOverlay.Visibility = Visibility.Collapsed;
            ShowMessage($"无法启动文档渲染器：{exception.Message}");
        }
    }

    private async Task ShowWebView2InstallPromptAsync()
    {
        var dialog = new ContentDialog
        {
            XamlRoot = RootGrid.XamlRoot,
            Title = "需要安装 WebView2 Runtime",
            Content = new TextBlock
            {
                Text = "Inkfinch 需要 Microsoft Edge WebView2 Runtime 才能显示文档。"
                    + "点击“下载 WebView2”将打开微软官方安装页面，安装完成后请重新启动 Inkfinch。",
                TextWrapping = TextWrapping.Wrap
            },
            PrimaryButtonText = "下载 WebView2",
            CloseButtonText = "稍后",
            DefaultButton = ContentDialogButton.Primary
        };

        if (await ShowDialogSerializedAsync(dialog) == ContentDialogResult.Primary)
        {
            try
            {
                using var process = System.Diagnostics.Process.Start(
                    new System.Diagnostics.ProcessStartInfo
                    {
                        FileName = WebView2DownloadUrl,
                        UseShellExecute = true
                    });
                ShowMessage(
                    "请安装 WebView2 Runtime 后重新启动 Inkfinch。",
                    InfoBarSeverity.Warning);
            }
            catch (Exception exception)
            {
                ShowMessage($"无法打开 WebView2 下载页面：{exception.Message}");
            }
        }
        else
        {
            ShowMessage(
                "WebView2 Runtime 未安装，文档区域无法显示。",
                InfoBarSeverity.Warning);
        }
    }

    private static string ResolveRendererDirectory()
    {
        var current = new DirectoryInfo(AppContext.BaseDirectory);
        while (current is not null)
        {
            var candidates = new[]
            {
                Path.Combine(current.FullName, "Renderer"),
                Path.Combine(current.FullName, "native", "shared", "editor", "dist"),
                Path.Combine(current.FullName, "shared", "editor", "dist")
            };
            foreach (var candidate in candidates)
            {
                if (File.Exists(Path.Combine(candidate, "index.html")))
                {
                    return candidate;
                }
            }

            current = current.Parent;
        }

        throw new DirectoryNotFoundException(
            "找不到 native/shared/editor/dist/index.html，请先运行 npm run build:native:renderer。");
    }

    private void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
    {
        if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri))
        {
            return;
        }

        if (string.Equals(uri.Host, "inkfinch-app.local", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(uri.Host, "inkfinch-asset.local", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(uri.Scheme, "about", StringComparison.OrdinalIgnoreCase))
        {
            _rendererReady = false;
            _rendererDocumentId = null;
            return;
        }

        args.Cancel = true;
        _ = OpenExternalAsync(args.Uri);
    }

    private void OnNewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        args.Handled = true;
        _ = OpenExternalAsync(args.Uri);
    }

    private async void OnWebResourceRequested(
        CoreWebView2 sender,
        CoreWebView2WebResourceRequestedEventArgs args)
    {
        var deferral = args.GetDeferral();
        try
        {
            var uri = new Uri(args.Request.Uri);
            if (!string.Equals(uri.Host, "inkfinch-asset.local", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            var path = GetQueryParameter(uri, "path");
            if (string.IsNullOrWhiteSpace(path) ||
                !Path.IsPathRooted(path) ||
                !ImageAssetService.IsAllowedImage(path) ||
                !File.Exists(path))
            {
                args.Response = await CreateResourceResponseAsync(404, "Not Found", "text/plain", []);
                return;
            }

            var bytes = File.ReadAllBytes(path);
            args.Response = await CreateResourceResponseAsync(
                200,
                "OK",
                ImageAssetService.MimeTypeFor(path),
                bytes);
        }
        catch (Exception exception) when (
            exception is UriFormatException
                or IOException
                or UnauthorizedAccessException
                or ArgumentException)
        {
            args.Response = await CreateResourceResponseAsync(404, "Not Found", "text/plain", []);
        }
        finally
        {
            deferral.Complete();
        }
    }

    private async Task<CoreWebView2WebResourceResponse> CreateResourceResponseAsync(
        int statusCode,
        string reasonPhrase,
        string contentType,
        byte[] bytes)
    {
        var stream = new InMemoryRandomAccessStream();
        var writer = new DataWriter(stream.GetOutputStreamAt(0));
        writer.WriteBytes(bytes);
        await writer.StoreAsync();
        await writer.FlushAsync();
        writer.DetachStream();
        writer.Dispose();
        stream.Seek(0);
        return _coreWebView2!.Environment.CreateWebResourceResponse(
            stream,
            statusCode,
            reasonPhrase,
            $"Content-Type: {contentType}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
    }

    private async void OnWebMessageReceived(
        CoreWebView2 sender,
        CoreWebView2WebMessageReceivedEventArgs args)
    {
        try
        {
            using var document = JsonDocument.Parse(args.WebMessageAsJson);
            var root = document.RootElement;
            var type = GetString(root, "type");
            if (await HandleWebInteractionMessageAsync(root))
            {
                return;
            }

            switch (type)
            {
                case "ready":
                    _rendererReady = true;
                    _rendererDocumentId = null;
                    LoadingOverlay.Visibility = Visibility.Collapsed;
                    await EnsureWebInteractionInjectedAsync();
                    await SendActiveDocumentAsync();
                    break;
                case "documentChanged":
                    HandleRendererDocumentChanged(root);
                    break;
                case "cursorChanged":
                    HandleRendererCursorChanged(root);
                    break;
                case "outlineChanged":
                case "findResult":
                case "selectionChanged":
                    HandleRendererStateMessage(root, type);
                    break;
                case "linkClicked":
                    if (GetString(root, "url") is { Length: > 0 } url)
                    {
                        await OpenExternalAsync(url);
                    }

                    break;
                case "contextMenu":
                    ShowEditorContextMenu(root);
                    break;
                case "exportReady":
                    HandleExportReady(root);
                    break;
                case "printReady":
                    HandlePrintReady(root);
                    break;
                case "request":
                    await HandleHostRequestAsync(root);
                    break;
                case "error":
                    ShowMessage(GetString(root, "message") ?? "渲染器发生未知错误。");
                    break;
            }
        }
        catch (JsonException exception)
        {
            ShowMessage($"无法解析渲染器消息：{exception.Message}");
        }
        catch (Exception exception) when (
            exception is IOException
                or UnauthorizedAccessException
                or ArgumentException
                or InvalidOperationException)
        {
            ShowMessage($"处理渲染器消息失败：{exception.Message}");
        }
    }

    private void HandleRendererDocumentChanged(JsonElement root)
    {
        var documentId = GetString(root, "documentId");
        var markdown = GetString(root, "markdown");
        if (string.IsNullOrEmpty(documentId) || markdown is null)
        {
            return;
        }

        _workspace.UpdateContent(documentId, markdown);
        var tab = _workspace.Tabs.FirstOrDefault(item =>
            string.Equals(item.Id, documentId, StringComparison.Ordinal));
        if (tab is not null)
        {
            ScheduleAutoSave(tab);
        }
    }

    private void HandleRendererCursorChanged(JsonElement root)
    {
        var documentId = GetString(root, "documentId");
        if (!string.Equals(documentId, _workspace.ActiveTab?.Id, StringComparison.Ordinal))
        {
            return;
        }

        var line = GetInt(root, "line", 1);
        var column = GetInt(root, "column", 1);
        var words = GetInt(root, "words", 0);
        var minutes = GetInt(root, "readingMinutes", 1);
        CursorStatusText.Text = $"行 {line}，列 {column}";
        WordCountStatusText.Text = $"{words} 字";
        ReadingTimeStatusText.Text = $"预计阅读 {Math.Max(1, minutes)} 分钟";
    }

    private void HandleRendererStateMessage(JsonElement root, string? type)
    {
        if (type == "selectionChanged")
        {
            _hasSelection = GetBool(root, "hasSelection");
            _linkHref = GetString(root, "linkHref");
        }
        else if (type == "findResult")
        {
            _findOccurrence = GetInt(root, "occurrenceIndex", -1);
        }
    }

    private void HandleExportReady(JsonElement root)
    {
        var requestId = GetString(root, "requestId");
        if (string.IsNullOrEmpty(requestId) ||
            !_pendingExports.Remove(requestId, out var export))
        {
            return;
        }

        export.Completion.TrySetResult(new ExportReadyPayload(
            GetBool(root, "ok"),
            GetString(root, "html"),
            GetString(root, "error")));
    }

    private void HandlePrintReady(JsonElement root)
    {
        var requestId = GetString(root, "requestId");
        if (string.IsNullOrEmpty(requestId) ||
            !_pendingPrints.Remove(requestId, out var completion))
        {
            return;
        }

        completion.TrySetResult(new PrintReadyPayload(
            GetBool(root, "ok"),
            GetString(root, "error")));
    }

    private async Task HandleHostRequestAsync(JsonElement root)
    {
        var requestId = GetString(root, "requestId") ?? "";
        var method = GetString(root, "method") ?? "";
        var hasParams = root.TryGetProperty("params", out var parameters)
            && parameters.ValueKind == JsonValueKind.Object;
        try
        {
            object? value = method switch
            {
                "saveImage" when hasParams => await SaveImageFromRendererAsync(parameters),
                "readFileDataUrl" when hasParams => await ReadImageDataUrlAsync(parameters),
                _ => throw new NotSupportedException($"不支持的宿主请求：{method}")
            };
            await SendBridgeAsync(new
            {
                type = "response",
                requestId,
                ok = true,
                value
            });
        }
        catch (Exception exception) when (
            exception is IOException
                or UnauthorizedAccessException
                or ArgumentException
                or NotSupportedException
                or DecoderFallbackException)
        {
            await SendBridgeAsync(new
            {
                type = "response",
                requestId,
                ok = false,
                error = exception.Message
            });
        }
    }

    private static async Task<object> SaveImageFromRendererAsync(JsonElement parameters)
    {
        var documentPath = GetString(parameters, "documentPath");
        var name = GetString(parameters, "name") ?? "image.png";
        var extension = GetString(parameters, "extension") ?? Path.GetExtension(name).TrimStart('.');
        var base64 = GetString(parameters, "base64")
            ?? throw new ArgumentException("缺少图片数据。");
        var saved = await ImageAssetService.SaveBase64Async(
            documentPath,
            name,
            extension,
            base64,
            AppDataPaths.UnsavedAssetsDirectory);
        return new { path = saved.Path, relativePath = saved.RelativePath };
    }

    private static async Task<object> ReadImageDataUrlAsync(JsonElement parameters)
    {
        var path = GetString(parameters, "path")
            ?? throw new ArgumentException("缺少图片路径。");
        var dataUrl = await ImageAssetService.ReadFileDataUrlAsync(path);
        return new { dataUrl };
    }

    private async Task SendActiveDocumentAsync()
    {
        if (!_rendererReady || _coreWebView2 is null || _workspace.ActiveTab is null)
        {
            return;
        }

        if (_rendererOperationDepth > 0)
        {
            _resyncRendererAfterOperation = true;
            return;
        }

        if (_activeDocumentSyncRunning)
        {
            _activeDocumentSyncRequested = true;
            return;
        }

        _activeDocumentSyncRunning = true;
        try
        {
            do
            {
                _activeDocumentSyncRequested = false;
                if (!_rendererReady || _coreWebView2 is null)
                {
                    break;
                }

                if (_rendererOperationDepth > 0)
                {
                    _resyncRendererAfterOperation = true;
                    break;
                }

                if (_workspace.ActiveTab is not { } current)
                {
                    break;
                }

                await SendBridgePayloadsAsync(
                    new List<object> { CreateOpenDocumentPayload(current) },
                    renderedDocumentId: current.Id);
            }
            while (_activeDocumentSyncRequested);
        }
        finally
        {
            _activeDocumentSyncRunning = false;
        }
    }

    private object CreateOpenDocumentPayload(DocumentTab tab) =>
        new
        {
            type = "openDocument",
            document = new
            {
                id = tab.Id,
                path = tab.Path,
                markdown = tab.Content,
                readOnly = false,
                preferences = BuildRendererPreferences()
            }
        };

    private async Task SendPreferencesAsync()
    {
        if (!_rendererReady || _coreWebView2 is null)
        {
            return;
        }

        await SendBridgeAsync(new
        {
            type = "setPreferences",
            preferences = BuildRendererPreferences()
        });
    }

    private object BuildRendererPreferences()
    {
        var preferences = _settings.Preferences;
        var systemDark = preferences.FollowSystem
            ? RootGrid.ActualTheme == ElementTheme.Dark
            : Application.Current.RequestedTheme == ApplicationTheme.Dark;
        var theme = ThemeNames.Resolve(preferences.Theme, preferences.FollowSystem, systemDark);
        return new
        {
            theme,
            fontSize = preferences.FontSize,
            contentWidth = preferences.ContentWidth,
            autoPair = preferences.AutoPair,
            smartQuotes = preferences.SmartQuotes,
            spellCheck = preferences.SpellCheck,
            sourceMode = _sourceMode,
            focusMode = false
        };
    }

    private async Task SendBridgeAsync(object payload)
    {
        await SendBridgePayloadsAsync(new List<object> { payload });
    }

    private async Task<bool> SendOperationCommandAsync(
        DocumentTab tab,
        object command)
    {
        if (!_rendererReady)
        {
            return false;
        }

        var payloads = new List<object>(2);
        if (!string.Equals(_rendererDocumentId, tab.Id, StringComparison.Ordinal))
        {
            payloads.Add(CreateOpenDocumentPayload(tab));
        }

        payloads.Add(command);
        return await SendBridgePayloadsAsync(payloads, renderedDocumentId: tab.Id);
    }

    private async Task<bool> SendBridgePayloadsAsync(
        IReadOnlyList<object> payloads,
        string? renderedDocumentId = null)
    {
        if (_coreWebView2 is null)
        {
            return false;
        }

        await _sendGate.WaitAsync();
        try
        {
            if (_coreWebView2 is null)
            {
                return false;
            }

            var commands = payloads.Select(payload =>
            {
                var json = JsonSerializer.Serialize(payload, NativeJsonOptions)
                    .Replace("\u2028", "\\u2028", StringComparison.Ordinal)
                    .Replace("\u2029", "\\u2029", StringComparison.Ordinal);
                return $"window.InkfinchNative?.receive({json});";
            }).ToList();
            if (renderedDocumentId is not null)
            {
                commands.Add(
                    $"window.__inkfinchWebInteraction?.setDocumentId({JsonStringLiteral(renderedDocumentId)});");
            }

            var script = string.Join(Environment.NewLine, commands);
            await _coreWebView2.ExecuteScriptAsync(script);
            if (renderedDocumentId is not null)
            {
                _rendererDocumentId = renderedDocumentId;
            }

            return true;
        }
        catch (Exception exception) when (
            exception is COMException
                or InvalidOperationException
                or ObjectDisposedException)
        {
            if (!_allowClose)
            {
                ShowMessage($"无法向文档渲染器发送命令：{exception.Message}");
            }

            return false;
        }
        finally
        {
            _sendGate.Release();
        }
    }

    private void BeginRendererOperation() => _rendererOperationDepth++;

    private void EndRendererOperation(DocumentTab? target)
    {
        _rendererOperationDepth = Math.Max(0, _rendererOperationDepth - 1);
        if (_rendererOperationDepth > 0)
        {
            return;
        }

        var active = _workspace.ActiveTab;
        if (_resyncRendererAfterOperation ||
            (active is not null &&
             !string.Equals(_rendererDocumentId, active.Id, StringComparison.Ordinal)) ||
            (target is not null && !ReferenceEquals(target, active)))
        {
            _resyncRendererAfterOperation = false;
            _ = SendActiveDocumentAsync();
        }
    }

    private void ShowEditorContextMenu(JsonElement root)
    {
        var menu = new MenuFlyout();
        _hasSelection = GetBool(root, "hasSelection");
        _linkHref = GetString(root, "linkHref");
        if (_linkHref is { Length: > 0 } link)
        {
            var openLink = new MenuFlyoutItem { Text = "打开链接" };
            openLink.Click += async (_, _) => await OpenExternalAsync(link);
            menu.Items.Add(openLink);
            menu.Items.Add(new MenuFlyoutSeparator());
        }

        if (_hasSelection)
        {
            var copy = new MenuFlyoutItem { Text = "复制" };
            copy.Click += async (_, _) => await ExecuteClipboardCommandAsync("copy");
            var cut = new MenuFlyoutItem { Text = "剪切" };
            cut.Click += async (_, _) => await ExecuteClipboardCommandAsync("cut");
            menu.Items.Add(cut);
            menu.Items.Add(copy);
        }

        var paste = new MenuFlyoutItem { Text = "粘贴" };
        paste.Click += async (_, _) => await ExecuteClipboardCommandAsync("paste");
        var selectAll = new MenuFlyoutItem { Text = "全选" };
        selectAll.Click += async (_, _) => await ExecuteClipboardCommandAsync("selectAll");
        menu.Items.Add(paste);
        menu.Items.Add(selectAll);

        var x = GetDouble(root, "x");
        var y = GetDouble(root, "y");
        menu.ShowAt(
            DocumentWebView,
            new FlyoutShowOptions
            {
                Position = new Windows.Foundation.Point(Math.Max(0, x), Math.Max(0, y))
            });
    }

    private async Task OpenExternalAsync(string value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri))
        {
            return;
        }

        var scheme = uri.Scheme.ToLowerInvariant();
        if (scheme is not ("http" or "https" or "mailto"))
        {
            ShowMessage($"已阻止不安全的链接：{value}");
            return;
        }

        await Launcher.LaunchUriAsync(uri);
    }

    private async void OnExportHtmlClick(object sender, RoutedEventArgs e)
    {
        var active = _workspace.ActiveTab;
        if (active is null)
        {
            ShowMessage("当前没有可导出的文档。");
            return;
        }

        if (_coreWebView2 is null || !_rendererReady)
        {
            ShowMessage("文档渲染器尚未就绪，无法导出 HTML。");
            return;
        }

        var documentName = active.Name;
        var requestId = Guid.NewGuid().ToString("N");
        var completion = new TaskCompletionSource<ExportReadyPayload>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var pending = new PendingExport(active, documentName, completion);
        _pendingExports[requestId] = pending;
        try
        {
            ExportReadyPayload payload;
            BeginRendererOperation();
            try
            {
                if (!await SendOperationCommandAsync(
                        pending.Target,
                        new { type = "requestExportHtml", requestId }))
                {
                    throw new InvalidOperationException("无法连接文档渲染器。");
                }

                payload = await completion.Task.WaitAsync(TimeSpan.FromSeconds(20));
            }
            finally
            {
                EndRendererOperation(active);
            }

            if (!payload.Ok || string.IsNullOrEmpty(payload.Html))
            {
                throw new InvalidOperationException(payload.Error ?? "无法生成 HTML。");
            }

            var picker = new FileSavePicker
            {
                SuggestedStartLocation = PickerLocationId.DocumentsLibrary,
                SuggestedFileName = Path.GetFileNameWithoutExtension(pending.DocumentName)
            };
            picker.FileTypeChoices.Add("HTML", HtmlSaveExtensions);
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
            var file = await picker.PickSaveFileAsync();
            if (file is null)
            {
                return;
            }

            await File.WriteAllTextAsync(
                file.Path,
                payload.Html,
                new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
            ShowMessage($"已导出 HTML：{file.Path}", InfoBarSeverity.Success);
        }
        catch (Exception exception)
        {
            ShowMessage($"导出 HTML 失败：{exception.Message}");
        }
        finally
        {
            _pendingExports.Remove(requestId);
        }
    }

    private async void OnExportPdfClick(object sender, RoutedEventArgs e)
    {
        var active = _workspace.ActiveTab;
        if (active is null)
        {
            ShowMessage("当前没有可导出的文档。");
            return;
        }

        if (_coreWebView2 is null || !_rendererReady)
        {
            ShowMessage("文档渲染器尚未就绪，无法导出 PDF。");
            return;
        }

        var documentName = active.Name;
        BeginRendererOperation();
        try
        {
            var picker = new FileSavePicker
            {
                SuggestedStartLocation = PickerLocationId.DocumentsLibrary,
                SuggestedFileName = Path.GetFileNameWithoutExtension(documentName)
            };
            picker.FileTypeChoices.Add("PDF", PdfSaveExtensions);
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
            var file = await picker.PickSaveFileAsync();
            if (file is null)
            {
                return;
            }

            await PrepareDocumentForPrintAsync(active);
            var settings = _coreWebView2.Environment.CreatePrintSettings();
            settings.ShouldPrintBackgrounds = true;
            var success = await _coreWebView2.PrintToPdfAsync(file.Path, settings);
            if (!success)
            {
                ShowMessage("导出 PDF 失败。");
                return;
            }

            ShowMessage($"已导出 PDF：{file.Path}", InfoBarSeverity.Success);
        }
        catch (Exception exception)
        {
            ShowMessage($"导出 PDF 失败：{exception.Message}");
        }
        finally
        {
            EndRendererOperation(active);
        }
    }

    private void OnPrintClick(object sender, RoutedEventArgs e) => PrintDocument();

    private void PrintDocument() => _ = PrintDocumentAsync();

    private async Task PrintDocumentAsync()
    {
        if (_coreWebView2 is null || !_rendererReady)
        {
            ShowMessage("文档渲染器尚未就绪，无法打印。");
            return;
        }

        var active = _workspace.ActiveTab;
        if (active is null)
        {
            ShowMessage("当前没有可打印的文档。");
            return;
        }

        BeginRendererOperation();
        try
        {
            await PrepareDocumentForPrintAsync(active);
            _coreWebView2.ShowPrintUI(CoreWebView2PrintDialogKind.System);
        }
        catch (Exception exception)
        {
            ShowMessage($"无法打开打印对话框：{exception.Message}");
        }
        finally
        {
            EndRendererOperation(active);
        }
    }

    private async Task PrepareDocumentForPrintAsync(DocumentTab tab)
    {
        var requestId = Guid.NewGuid().ToString("N");
        var completion = new TaskCompletionSource<PrintReadyPayload>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        _pendingPrints[requestId] = completion;
        try
        {
            if (!await SendOperationCommandAsync(
                    tab,
                    new { type = "preparePrint", requestId }))
            {
                throw new InvalidOperationException("无法连接文档渲染器。");
            }

            var payload = await completion.Task.WaitAsync(TimeSpan.FromSeconds(20));
            if (!payload.Ok)
            {
                throw new InvalidOperationException(payload.Error ?? "无法准备打印文档。");
            }
        }
        finally
        {
            _pendingPrints.Remove(requestId);
        }
    }

    private static string? GetQueryParameter(Uri uri, string name)
    {
        foreach (var pair in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var separator = pair.IndexOf('=');
            var key = separator >= 0 ? pair[..separator] : pair;
            if (!string.Equals(key, name, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var value = separator >= 0 ? pair[(separator + 1)..] : "";
            return Uri.UnescapeDataString(value);
        }

        return null;
    }

    private static string? GetString(JsonElement element, string propertyName) =>
        element.TryGetProperty(propertyName, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    private static bool GetBool(JsonElement element, string propertyName) =>
        element.TryGetProperty(propertyName, out var value) &&
        value.ValueKind is JsonValueKind.True or JsonValueKind.False &&
        value.GetBoolean();

    private static int GetInt(JsonElement element, string propertyName, int fallback) =>
        element.TryGetProperty(propertyName, out var value) &&
        value.TryGetInt32(out var result)
            ? result
            : fallback;

    private static double GetDouble(JsonElement element, string propertyName) =>
        element.TryGetProperty(propertyName, out var value) &&
        value.TryGetDouble(out var result)
            ? result
            : 0;

    private sealed record PendingExport(
        DocumentTab Target,
        string DocumentName,
        TaskCompletionSource<ExportReadyPayload> Completion);

    private sealed record ExportReadyPayload(bool Ok, string? Html, string? Error);

    private sealed record PrintReadyPayload(bool Ok, string? Error);
}
