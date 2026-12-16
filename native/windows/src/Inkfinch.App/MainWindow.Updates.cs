using Inkfinch.App.Services;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.System;

namespace Inkfinch.App;

public sealed partial class MainWindow
{
    private static readonly TimeSpan AutomaticUpdateCheckInterval = TimeSpan.FromHours(24);
    private readonly UpdateService _updateService = new();
    private bool _updateCheckInProgress;

    private async void OnCheckForUpdatesClick(object sender, RoutedEventArgs e) =>
        await CheckForUpdatesAsync(manual: true);

    private async Task CheckForUpdatesAsync(bool manual)
    {
        if (_updateCheckInProgress)
        {
            return;
        }

        if (!manual && !ShouldAutomaticallyCheckForUpdates())
        {
            return;
        }

        if (!ReleaseTag.TryParse(BuildMetadata.CurrentReleaseTag, out var currentVersion))
        {
            if (manual)
            {
                await ShowUpdateMessageAsync(
                    "检查更新",
                    "当前构建缺少有效的版本标签，无法检查更新。");
            }

            return;
        }

        _updateCheckInProgress = true;
        CheckForUpdatesMenuItem.IsEnabled = false;
        try
        {
            AvailableUpdate? update;
            try
            {
                update = await _updateService.CheckAsync(currentVersion);
            }
            catch (UpdateCheckException exception)
            {
                if (manual)
                {
                    await ShowUpdateMessageAsync(
                        "检查更新失败",
                        exception.Message);
                }

                return;
            }

            _settings.LastUpdateCheckAt = DateTimeOffset.UtcNow;
            ScheduleSettingsSave();
            if (update is not null)
            {
                await ShowAvailableUpdateAsync(update, manual);
            }
            else if (manual)
            {
                await ShowUpdateMessageAsync(
                    "检查更新",
                    $"当前已是最新版本（{currentVersion}）。");
            }
        }
        finally
        {
            _updateCheckInProgress = false;
            if (!_shutdownInProgress && RootGrid.XamlRoot is not null)
            {
                CheckForUpdatesMenuItem.IsEnabled = true;
            }
        }
    }

    private bool ShouldAutomaticallyCheckForUpdates()
    {
        if (!_settings.Preferences.AutoCheckUpdates)
        {
            return false;
        }

        var lastChecked = _settings.LastUpdateCheckAt;
        if (lastChecked is null)
        {
            return true;
        }

        var now = DateTimeOffset.UtcNow;
        return lastChecked.Value > now ||
               now - lastChecked.Value >= AutomaticUpdateCheckInterval;
    }

    private async Task ShowAvailableUpdateAsync(AvailableUpdate update, bool manual)
    {
        var content = new StackPanel { Spacing = 10 };
        content.Children.Add(
            new TextBlock
            {
                Text = $"当前版本：{update.CurrentVersion}\n最新版本：{update.LatestVersion}",
                TextWrapping = TextWrapping.Wrap
            });
        var notes = FormatReleaseNotes(update.Notes);
        if (notes.Length > 0)
        {
            content.Children.Add(
                new TextBlock
                {
                    Text = notes,
                    TextWrapping = TextWrapping.Wrap
                });
        }
        content.Children.Add(
            new TextBlock
            {
                Text = $"下载文件：{update.AssetName}\n\n"
                    + "点击“下载更新”将打开 GitHub Releases 获取新版安装包。"
                    + "Inkfinch 不会自动下载、安装或覆盖当前版本。",
                TextWrapping = TextWrapping.Wrap
            });

        var dialog = new ContentDialog
        {
            XamlRoot = RootGrid.XamlRoot,
            Title = "发现新版本",
            Content = new ScrollViewer
            {
                MaxHeight = 420,
                Content = content,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto
            },
            PrimaryButtonText = "下载更新",
            CloseButtonText = "稍后",
            DefaultButton = ContentDialogButton.Primary
        };
        if (await ShowDialogSerializedAsync(
                dialog,
                isUpdatePrompt: true,
                canShow: () =>
                    manual || _settings.Preferences.AutoCheckUpdates) !=
            ContentDialogResult.Primary)
        {
            return;
        }

        if (!await Launcher.LaunchUriAsync(update.DownloadUri))
        {
            ShowMessage("无法打开更新下载页面，请稍后重试。");
        }
        else
        {
            ShowMessage(
                "已在浏览器中打开更新下载页面。",
                InfoBarSeverity.Informational);
        }
    }

    private static string FormatReleaseNotes(string rawNotes)
    {
        var normalized = rawNotes
            .Replace("\r\n", "\n", StringComparison.Ordinal)
            .Trim();
        if (normalized.Length == 0)
        {
            return "";
        }

        var lines = normalized
            .Split('\n')
            .Select(line => line.Trim())
            .Select(line => line.TrimStart('#').Trim())
                .Where(line => line.Length > 0)
            .Select(line => line.StartsWith("- [ ] ", StringComparison.Ordinal)
                ? "• " + line[6..]
                : line.StartsWith("- [x] ", StringComparison.OrdinalIgnoreCase)
                    ? "• " + line[6..]
                    : line.StartsWith("- ", StringComparison.Ordinal)
                        ? "• " + line[2..]
                        : line)
            .Take(8)
            .ToArray();
        var formatted = string.Join("\n", lines);
        return formatted.Length > 600
            ? formatted[..600] + "…"
            : formatted;
    }

    private async Task ShowUpdateMessageAsync(string title, string message)
    {
        var dialog = new ContentDialog
        {
            XamlRoot = RootGrid.XamlRoot,
            Title = title,
            Content = new TextBlock
            {
                Text = message,
                TextWrapping = TextWrapping.Wrap
            },
            CloseButtonText = "关闭"
        };
        await ShowDialogSerializedAsync(dialog, isUpdatePrompt: true);
    }
}
