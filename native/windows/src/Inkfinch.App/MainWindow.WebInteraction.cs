using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Inkfinch.App.Services;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;
using Windows.ApplicationModel.DataTransfer;

namespace Inkfinch.App;

public sealed partial class MainWindow
{
    private const int MaxDroppedDocuments = 20;
    private const int MaxDroppedImages = 12;
    private const long MaxDroppedTextBytes = 8 * 1024 * 1024;
    private const int MaxDroppedImageBase64Length = 28 * 1024 * 1024;
    private const long MaxDroppedImagesBase64Length = 44 * 1024 * 1024;

    private bool _webInteractionInitialized;
    private bool _webInteractionErrorReported;

    private Task InitializeWebInteractionAsync()
    {
        if (_coreWebView2 is null)
        {
            return Task.CompletedTask;
        }

        if (!_webInteractionInitialized)
        {
            _webInteractionInitialized = true;
            _coreWebView2.NavigationCompleted += OnWebInteractionNavigationCompleted;
        }

        return Task.CompletedTask;
    }

    private async Task<bool> HandleWebInteractionMessageAsync(JsonElement root)
    {
        if (!string.Equals(GetString(root, "type"), "webFileDrop", StringComparison.Ordinal))
        {
            return false;
        }

        var documentId = GetString(root, "documentId");
        var documents = ReadDroppedDocuments(root);
        var images = ReadDroppedImages(root);
        var notices = ReadDroppedSkipped(root);

        if (images.Count > 0)
        {
            await InsertDroppedImagesAsync(documentId, images, notices);
        }

        OpenDroppedDocuments(documents, notices);

        if (notices.Count > 0)
        {
            ShowMessage(
                $"已跳过部分拖入内容：{SummarizeNotices(notices)}",
                InfoBarSeverity.Warning);
        }

        return true;
    }

    private async Task ExecuteClipboardCommandAsync(string command)
    {
        var normalized = command.Trim().ToLowerInvariant();
        if (_coreWebView2 is null || _allowClose)
        {
            ShowMessage("文档渲染器尚未就绪，无法执行编辑命令。");
            return;
        }

        try
        {
            switch (normalized)
            {
                case "selectall":
                    await SelectAllInWebDocumentAsync();
                    return;
                case "copy":
                case "cut":
                    await CopyOrCutWebSelectionAsync(normalized == "cut");
                    return;
                case "paste":
                    await PasteIntoWebDocumentAsync();
                    return;
                default:
                    ShowMessage($"不支持的编辑命令：{command}");
                    return;
            }
        }
        catch (Exception exception) when (
            exception is COMException
                or InvalidOperationException
                or ObjectDisposedException
                or JsonException
                or ArgumentException)
        {
            if (!_allowClose)
            {
                ShowMessage($"编辑命令失败：{exception.Message}");
            }
        }
    }

    private async Task SelectAllInWebDocumentAsync()
    {
        var result = await EvaluateWebInteractionAsync(
            "window.__inkfinchWebInteraction?.selectAll() ?? null");
        if (!result.Ok)
        {
            ShowMessage(DescribeWebInteractionFailure(result), InfoBarSeverity.Warning);
        }
    }

    private async Task CopyOrCutWebSelectionAsync(bool cut)
    {
        var state = await EvaluateWebInteractionAsync(
            "window.__inkfinchWebInteraction?.getSelection() ?? null");
        if (!state.Ok)
        {
            ShowMessage(DescribeWebInteractionFailure(state), InfoBarSeverity.Warning);
            return;
        }

        if (cut && !state.Editable)
        {
            ShowMessage("当前文档为只读，无法剪切。", InfoBarSeverity.Warning);
            return;
        }

        if (!state.HasSelection || string.IsNullOrEmpty(state.Text))
        {
            ShowMessage("当前没有选中的文本。", InfoBarSeverity.Informational);
            return;
        }

        if (cut && !state.CanDelete)
        {
            ShowMessage("请先在文档编辑区内选择文本。", InfoBarSeverity.Warning);
            return;
        }

        SetClipboardText(state.Text);
        if (!cut)
        {
            return;
        }

        var deleted = await EvaluateWebInteractionAsync(
            "window.__inkfinchWebInteraction?.deleteSelection() ?? null");
        if (!deleted.Ok)
        {
            ShowMessage(
                $"已复制到剪贴板，但未能删除选区：{DescribeWebInteractionFailure(deleted)}");
        }
    }

    private async Task PasteIntoWebDocumentAsync()
    {
        var state = await EvaluateWebInteractionAsync(
            "window.__inkfinchWebInteraction?.getSelection() ?? null");
        if (!state.Ok)
        {
            ShowMessage(DescribeWebInteractionFailure(state), InfoBarSeverity.Warning);
            return;
        }

        if (!state.HasEditor)
        {
            ShowMessage("当前没有可粘贴的文档。", InfoBarSeverity.Warning);
            return;
        }

        if (!state.Editable)
        {
            ShowMessage("当前文档为只读，无法粘贴。", InfoBarSeverity.Warning);
            return;
        }

        var clipboard = Clipboard.GetContent();
        if (!clipboard.Contains(StandardDataFormats.Text))
        {
            ShowMessage("剪贴板中没有可粘贴的文本。", InfoBarSeverity.Informational);
            return;
        }

        var text = await clipboard.GetTextAsync();
        if (string.IsNullOrEmpty(text))
        {
            ShowMessage("剪贴板中没有可粘贴的文本。", InfoBarSeverity.Informational);
            return;
        }

        var literal = JsonStringLiteral(text);
        var inserted = await EvaluateWebInteractionAsync(
            $"window.__inkfinchWebInteraction?.insertText({literal}) ?? null");
        if (!inserted.Ok)
        {
            ShowMessage(DescribeWebInteractionFailure(inserted), InfoBarSeverity.Warning);
        }
    }

    private async Task InsertDroppedImagesAsync(
        string? documentId,
        IReadOnlyList<DroppedImage> images,
        List<string> notices)
    {
        var active = _workspace.ActiveTab;
        if (active is null ||
            string.IsNullOrWhiteSpace(documentId) ||
            !string.Equals(active.Id, documentId, StringComparison.Ordinal))
        {
            notices.Add("图片（活动文档已切换）");
            return;
        }

        if (_sourceMode)
        {
            notices.Add("图片（源代码模式下无法插入）");
            return;
        }

        if (!_rendererReady || _coreWebView2 is null)
        {
            notices.Add("图片（文档渲染器尚未就绪）");
            return;
        }

        var documentPath = active.Path;
        long totalBase64Length = 0;
        for (var index = 0; index < images.Count; index++)
        {
            var image = images[index];
            var name = SanitizeDroppedName(image.Name, "image.png");

            if (!IsSameActiveDocument(active, documentPath))
            {
                notices.Add($"{name}（活动文档已切换，剩余 {images.Count - index} 张图片未插入）");
                break;
            }

            var extension = string.IsNullOrWhiteSpace(image.Extension)
                ? Path.GetExtension(name)
                : image.Extension;
            if (!ImageAssetService.IsAllowedExtension(extension))
            {
                notices.Add($"{name}（不支持的图片格式）");
                continue;
            }

            if (string.IsNullOrWhiteSpace(image.Base64))
            {
                notices.Add($"{name}（缺少图片数据）");
                continue;
            }

            totalBase64Length += image.Base64.Length;
            if (image.Base64.Length > MaxDroppedImageBase64Length ||
                totalBase64Length > MaxDroppedImagesBase64Length)
            {
                notices.Add($"{name}（图片数据过大）");
                continue;
            }

            try
            {
                var saved = await ImageAssetService.SaveBase64Async(
                    documentPath,
                    name,
                    extension,
                    image.Base64,
                    AppDataPaths.UnsavedAssetsDirectory);
                if (!IsSameActiveDocument(active, documentPath))
                {
                    TryDeleteDroppedAsset(saved.Path);
                    notices.Add($"{name}（活动文档已切换，未插入）");
                    break;
                }

                if (_sourceMode)
                {
                    TryDeleteDroppedAsset(saved.Path);
                    notices.Add($"{name}（已切换到源代码模式，未插入）");
                    break;
                }

                var source = string.IsNullOrWhiteSpace(documentPath)
                    ? saved.Path
                    : saved.RelativePath;
                await SendBridgeAsync(new
                {
                    type = "insertImage",
                    src = source,
                    alt = Path.GetFileNameWithoutExtension(name)
                });
            }
            catch (Exception exception) when (
                exception is IOException
                    or UnauthorizedAccessException
                    or NotSupportedException
                    or ArgumentException)
            {
                notices.Add($"{name}（{exception.Message}）");
            }
        }
    }

    private void OpenDroppedDocuments(
        IReadOnlyList<DroppedDocument> documents,
        List<string> notices)
    {
        var opened = 0;
        foreach (var document in documents)
        {
            var name = SanitizeDroppedName(document.Name, "未命名.md");
            if (document.Content is null)
            {
                notices.Add($"{name}（缺少文本内容）");
                continue;
            }

            if (Encoding.UTF8.GetByteCount(document.Content) > MaxDroppedTextBytes)
            {
                notices.Add($"{name}（文档超过 8 MB）");
                continue;
            }

            if (opened >= MaxDroppedDocuments)
            {
                notices.Add($"{name}（超过单次 {MaxDroppedDocuments} 个文档限制）");
                continue;
            }

            var tab = _workspace.NewTab(name);
            _workspace.UpdateContent(tab.Id, document.Content);
            opened++;
        }
    }

    private bool IsSameActiveDocument(DocumentTab tab, string? documentPath)
    {
        return ReferenceEquals(_workspace.ActiveTab, tab)
            && string.Equals(tab.Path, documentPath, StringComparison.OrdinalIgnoreCase);
    }

    private async void OnWebInteractionNavigationCompleted(
        CoreWebView2 sender,
        CoreWebView2NavigationCompletedEventArgs args)
    {
        if (!args.IsSuccess || _allowClose)
        {
            return;
        }

        await EnsureWebInteractionInjectedAsync();
        if (_rendererReady &&
            _workspace.ActiveTab is { } tab &&
            !string.Equals(_rendererDocumentId, tab.Id, StringComparison.Ordinal) &&
            !_allowClose)
        {
            await SendActiveDocumentAsync();
        }
    }

    private async Task EnsureWebInteractionInjectedAsync()
    {
        if (_coreWebView2 is null || _allowClose)
        {
            return;
        }

        try
        {
            await ExecuteWebScriptAsync(WebInteractionScripts.Injection);
            _webInteractionErrorReported = false;
        }
        catch (Exception exception) when (
            exception is COMException or InvalidOperationException or ObjectDisposedException)
        {
            if (!_allowClose && !_webInteractionErrorReported)
            {
                _webInteractionErrorReported = true;
                ShowMessage($"无法启用文档拖放与剪贴板支持：{exception.Message}");
            }
        }
    }

    private async Task<WebInteractionResult> EvaluateWebInteractionAsync(string expression)
    {
        await EnsureWebInteractionInjectedAsync();
        var raw = await ExecuteWebScriptAsync(expression);
        if (string.IsNullOrWhiteSpace(raw) ||
            string.Equals(raw, "null", StringComparison.Ordinal) ||
            string.Equals(raw, "undefined", StringComparison.Ordinal))
        {
            return new WebInteractionResult(Error: "文档交互脚本不可用。");
        }

        return JsonSerializer.Deserialize<WebInteractionResult>(raw, NativeJsonOptions)
            ?? new WebInteractionResult(Error: "文档交互脚本返回了无效结果。");
    }

    private async Task<string?> ExecuteWebScriptAsync(string script)
    {
        if (_coreWebView2 is null || _allowClose)
        {
            return null;
        }

        try
        {
            await _sendGate.WaitAsync();
        }
        catch (ObjectDisposedException)
        {
            return null;
        }

        try
        {
            if (_coreWebView2 is null || _allowClose)
            {
                return null;
            }

            return await _coreWebView2.ExecuteScriptAsync(script);
        }
        finally
        {
            try
            {
                _sendGate.Release();
            }
            catch (ObjectDisposedException)
            {
                // The window has already disposed its send gate.
            }
        }
    }

    private static List<DroppedDocument> ReadDroppedDocuments(JsonElement root)
    {
        var result = new List<DroppedDocument>();
        if (!root.TryGetProperty("documents", out var documents) ||
            documents.ValueKind != JsonValueKind.Array)
        {
            return result;
        }

        foreach (var item in documents.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            result.Add(new DroppedDocument(
                GetString(item, "name") ?? "未命名.md",
                GetString(item, "content")));
        }

        return result;
    }

    private static List<DroppedImage> ReadDroppedImages(JsonElement root)
    {
        var result = new List<DroppedImage>();
        if (!root.TryGetProperty("images", out var images) ||
            images.ValueKind != JsonValueKind.Array)
        {
            return result;
        }

        foreach (var item in images.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            result.Add(new DroppedImage(
                GetString(item, "name") ?? "image.png",
                GetString(item, "extension"),
                GetString(item, "base64")));
        }

        return result;
    }

    private static List<string> ReadDroppedSkipped(JsonElement root)
    {
        var result = new List<string>();
        if (!root.TryGetProperty("skipped", out var skipped) ||
            skipped.ValueKind != JsonValueKind.Array)
        {
            return result;
        }

        foreach (var item in skipped.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            var name = SanitizeDroppedName(GetString(item, "name"), "文件");
            var reason = GetString(item, "reason") ?? "无法处理";
            result.Add($"{name}（{reason}）");
        }

        return result;
    }

    private static string SanitizeDroppedName(string? rawName, string fallback)
    {
        if (string.IsNullOrWhiteSpace(rawName))
        {
            return fallback;
        }

        var normalized = rawName.Replace('\\', '/');
        var lastSeparator = normalized.LastIndexOf('/');
        var segment = (lastSeparator >= 0 ? normalized[(lastSeparator + 1)..] : normalized).Trim();
        if (segment.Length == 0 || segment is "." or "..")
        {
            return fallback;
        }

        var invalidCharacters = Path.GetInvalidFileNameChars();
        var cleaned = new string(
            segment.Select(character =>
                char.IsControl(character) || Array.IndexOf(invalidCharacters, character) >= 0
                    ? '-'
                    : character).ToArray()).Trim();
        if (cleaned.Length == 0 || cleaned is "." or "..")
        {
            return fallback;
        }

        return cleaned.Length > 180 ? cleaned[..180] : cleaned;
    }

    private static string SummarizeNotices(List<string> notices)
    {
        const int visibleCount = 3;
        var shown = string.Join("、", notices.Take(visibleCount));
        return notices.Count > visibleCount
            ? $"{shown} 等 {notices.Count} 项"
            : shown;
    }

    private static string DescribeWebInteractionFailure(WebInteractionResult result) =>
        result.Reason switch
        {
            "read-only" => "当前文档为只读，无法编辑。",
            "no-editor" => "当前没有可编辑的文档。",
            "no-selection" => "当前没有选中的文本。",
            "outside-editor" => "请先在文档编辑区内选择文本。",
            _ => result.Error ?? "文档交互失败。"
        };

    private static void SetClipboardText(string text)
    {
        var package = new DataPackage();
        package.SetText(text);
        Clipboard.SetContent(package);
        Clipboard.Flush();
    }

    private static string JsonStringLiteral(string value) =>
        JsonSerializer.Serialize(value, NativeJsonOptions)
            .Replace("\u2028", "\\u2028", StringComparison.Ordinal)
            .Replace("\u2029", "\\u2029", StringComparison.Ordinal);

    private static void TryDeleteDroppedAsset(string path)
    {
        try
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
        catch (Exception exception) when (
            exception is IOException or UnauthorizedAccessException)
        {
            // Removing an orphaned dropped image is best effort only.
        }
    }

    private sealed record DroppedDocument(string Name, string? Content);

    private sealed record DroppedImage(string Name, string? Extension, string? Base64);

    private sealed record WebInteractionResult(
        bool Ok = false,
        bool HasSelection = false,
        bool Editable = false,
        bool ReadOnly = false,
        bool HasEditor = false,
        bool CanDelete = false,
        string? Text = null,
        string? Source = null,
        string? Reason = null,
        string? Error = null);
}
