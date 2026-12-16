using System.Collections.ObjectModel;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;
using Windows.Storage.Pickers;
using Microsoft.UI;
using Windows.UI;
using Windows.UI.Text;
using WinRT.Interop;

namespace Inkfinch.App;

public sealed partial class MainWindow
{
    private async void OnNewClick(object sender, RoutedEventArgs e) => await NewTabAsync();

    private async void OnOpenFileClick(object sender, RoutedEventArgs e) => await OpenFileDialogAsync();

    private async void OnOpenFolderClick(object sender, RoutedEventArgs e) => await OpenFolderDialogAsync();

    private async void OnSaveClick(object sender, RoutedEventArgs e) => await SaveActiveAsync();

    private async void OnSaveAsClick(object sender, RoutedEventArgs e) => await SaveActiveAsAsync();

    private Task NewTabAsync()
    {
        _workspace.NewTab();
        return Task.CompletedTask;
    }

    private async Task OpenFileDialogAsync()
    {
        try
        {
            var picker = new FileOpenPicker
            {
                SuggestedStartLocation = PickerLocationId.DocumentsLibrary,
                ViewMode = PickerViewMode.List
            };
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
            foreach (var extension in DocumentExtensions)
            {
                picker.FileTypeFilter.Add(extension);
            }

            var file = await picker.PickSingleFileAsync();
            if (file is not null)
            {
                await OpenFileAsync(file.Path, addRecent: true);
            }
        }
        catch (Exception exception)
        {
            ShowMessage($"无法打开文件选择器：{exception.Message}");
        }
    }

    private async Task OpenFolderDialogAsync()
    {
        try
        {
            var picker = new FolderPicker
            {
                SuggestedStartLocation = PickerLocationId.DocumentsLibrary
            };
            picker.FileTypeFilter.Add("*");
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
            var folder = await picker.PickSingleFolderAsync();
            if (folder is not null)
            {
                await LoadFolderAsync(folder.Path, switchToFiles: true);
                _settings.LastFolder = folder.Path;
                _settings.RecentFolders = UpdateRecentList(_settings.RecentFolders, folder.Path, 8);
                ApplyPreferencesToUi();
                RefreshWorkspaceUi();
                ScheduleSettingsSave();
            }
        }
        catch (Exception exception)
        {
            ShowMessage($"无法打开文件夹：{exception.Message}");
        }
    }

    private async Task OpenFileAsync(string path, bool addRecent = true)
    {
        try
        {
            var opened = await DocumentFileService.ReadAsync(path);
            _workspace.OpenTab(opened.Path, opened.Content);
            _settings.LastFile = opened.Path;
            if (addRecent)
            {
                _settings.RecentFiles = UpdateRecentList(_settings.RecentFiles, opened.Path, 12);
            }

            await SyncFolderToDocumentAsync(opened.Path);
            ScheduleSettingsSave();
        }
        catch (Exception exception) when (
            exception is IOException
                or UnauthorizedAccessException
                or ArgumentException)
        {
            ShowMessage($"无法打开文件：{exception.Message}");
        }
    }

    private async Task<bool> SaveActiveAsync()
    {
        var active = _workspace.ActiveTab;
        if (active is null)
        {
            return false;
        }

        return string.IsNullOrWhiteSpace(active.Path)
            ? await SaveTabAsAsync(active)
            : await SaveTabAsync(active, active.Path);
    }

    private async Task<bool> SaveActiveAsAsync()
    {
        var active = _workspace.ActiveTab;
        return active is not null && await SaveTabAsAsync(active);
    }

    private async Task<bool> SaveTabAsAsync(DocumentTab tab)
    {
        await _autosave.CancelAsync(tab.Id);
        try
        {
            var picker = new FileSavePicker
            {
                SuggestedStartLocation = PickerLocationId.DocumentsLibrary,
                SuggestedFileName = Path.GetFileNameWithoutExtension(tab.Name)
            };
            picker.FileTypeChoices.Add(
                "Markdown",
                MarkdownSaveExtensions);
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
            var file = await picker.PickSaveFileAsync();
            if (file is null)
            {
                RescheduleAutoSave(tab);
                return false;
            }

            return await SaveTabAsync(tab, file.Path);
        }
        catch (Exception exception)
        {
            RescheduleAutoSave(tab);
            ShowMessage($"无法保存文件：{exception.Message}");
            return false;
        }
    }

    private async Task<bool> SaveTabAsync(DocumentTab tab, string path)
    {
        await _autosave.CancelAsync(tab.Id);
        await _documentSaveGate.WaitAsync();
        try
        {
            var current = _workspace.TryGetTab(tab.Id);
            if (current is null)
            {
                return false;
            }

            var previousPath = current.Path;
            var contentSnapshot = current.Content;
            var revisionSnapshot = current.Revision;
            try
            {
                await DocumentFileService.WriteAsync(path, contentSnapshot);
            }
            catch (Exception exception)
            {
                ShowMessage($"保存失败：{exception.Message}");
                return false;
            }

            if (!_workspace.MarkSaved(tab.Id, path, contentSnapshot))
            {
                return false;
            }

            RecordAppliedRevision(tab.Id, revisionSnapshot);
            _settings.LastFile = _workspace.ActiveTab?.Path;
            _settings.RecentFiles = UpdateRecentList(_settings.RecentFiles, current.Path!, 12);
            ScheduleSettingsSave();
            if (!PathsEqual(previousPath, current.Path) &&
                ReferenceEquals(_workspace.ActiveTab, current))
            {
                await SendActiveDocumentAsync();
            }

            return true;
        }
        finally
        {
            _documentSaveGate.Release();
        }
    }

    private async Task CloseTabAsync(DocumentTab tab)
    {
        var current = _workspace.TryGetTab(tab.Id);
        if (current is null)
        {
            return;
        }

        await _autosave.CancelAsync(current.Id);
        if (current.IsDirty)
        {
            if (_closePromptOpen)
            {
                RescheduleAutoSave(current);
                return;
            }

            ClosePromptResult decision;
            _closePromptOpen = true;
            try
            {
                decision = await ConfirmDiscardOrSaveAsync(current);
            }
            finally
            {
                _closePromptOpen = false;
            }

            if (decision == ClosePromptResult.Cancel ||
                (decision == ClosePromptResult.Saved && current.IsDirty))
            {
                RescheduleAutoSave(current);
                return;
            }
        }

        await _autosave.CancelAsync(current.Id);
        if (_workspace.TryGetTab(current.Id) is not null)
        {
            _appliedSaveRevisions.Remove(current.Id);
            _workspace.RemoveTab(current.Id);
            _settings.LastFile = _workspace.ActiveTab?.Path;
            ScheduleSettingsSave();
        }
    }

    private async Task<ClosePromptResult> ConfirmDiscardOrSaveAsync(DocumentTab tab)
    {
        var dialog = new ContentDialog
        {
            XamlRoot = RootGrid.XamlRoot,
            Title = "保存更改",
            Content = $"“{tab.Name}”包含尚未保存的更改。",
            PrimaryButtonText = "保存",
            SecondaryButtonText = "不保存",
            CloseButtonText = "取消",
            DefaultButton = ContentDialogButton.Primary
        };
        var result = await ShowDialogSerializedAsync(dialog);
        return result switch
        {
            ContentDialogResult.Primary => string.IsNullOrWhiteSpace(tab.Path)
                ? await SaveTabAsAsync(tab)
                    ? ClosePromptResult.Saved
                    : ClosePromptResult.Cancel
                : await SaveTabAsync(tab, tab.Path)
                    ? ClosePromptResult.Saved
                    : ClosePromptResult.Cancel,
            ContentDialogResult.Secondary => ClosePromptResult.Discard,
            _ => ClosePromptResult.Cancel
        };
    }

    private async void OnWindowClosing(AppWindow sender, AppWindowClosingEventArgs args)
    {
        if (_allowClose)
        {
            return;
        }

        if (_closePromptOpen)
        {
            args.Cancel = true;
            return;
        }

        _closePromptOpen = true;
        args.Cancel = true;
        try
        {
            if (!await ResolveWindowCloseAsync())
            {
                return;
            }

            await SaveFinalStateAsync();
            _allowClose = true;
            Close();
        }
        finally
        {
            _closePromptOpen = false;
        }
    }

    private async Task<bool> ResolveWindowCloseAsync()
    {
        await _autosave.CancelAllAsync();
        var dirty = _workspace.DirtyTabs;
        if (dirty.Count == 0)
        {
            return true;
        }

        var dialog = new ContentDialog
        {
            XamlRoot = RootGrid.XamlRoot,
            Title = "保存更改",
            Content = $"有 {dirty.Count} 个文档包含尚未保存的更改。",
            PrimaryButtonText = "全部保存",
            SecondaryButtonText = "不保存",
            CloseButtonText = "取消",
            DefaultButton = ContentDialogButton.Primary
        };
        var result = await ShowDialogSerializedAsync(dialog);
        if (result == ContentDialogResult.None)
        {
            RescheduleAutoSaves();
            return false;
        }

        if (result == ContentDialogResult.Primary)
        {
            foreach (var tab in dirty.ToArray())
            {
                var saved = string.IsNullOrWhiteSpace(tab.Path)
                    ? await SaveTabAsAsync(tab)
                    : await SaveTabAsync(tab, tab.Path);
                if (!saved)
                {
                    RescheduleAutoSaves();
                    return false;
                }
            }

            if (_workspace.DirtyTabs.Count > 0)
            {
                RescheduleAutoSaves();
                ShowMessage(
                    "保存期间文档又出现了新的更改，请保存后再关闭窗口。",
                    InfoBarSeverity.Warning);
                return false;
            }
        }

        return true;
    }

    private async Task SaveFinalStateAsync()
    {
        _shutdownInProgress = true;
        _sessionSaveCancellation?.Cancel();
        _settingsSaveCancellation?.Cancel();
        await _autosave.CancelAllAsync();
        try
        {
            await _sessionSaveTask;
        }
        catch (Exception exception) when (
            exception is IOException
                or UnauthorizedAccessException
                or OperationCanceledException)
        {
            // A debounced session write was superseded by the final snapshot.
        }

        if (_appWindow is not null)
        {
            _settings.Window = new WindowBounds
            {
                Width = Math.Max(720, _appWindow.Size.Width),
                Height = Math.Max(480, _appWindow.Size.Height),
                X = _appWindow.Position.X,
                Y = _appWindow.Position.Y
            };
        }

        var session = _workspace.ToSession(CurrentFolderPath, includeDirtyContent: false);
        try
        {
            await SaveSettingsSerializedAsync(CancellationToken.None);
            await _sessionSaveGate.WaitAsync();
            try
            {
                await _sessionStore.SaveAsync(session);
            }
            finally
            {
                _sessionSaveGate.Release();
            }
        }
        catch (Exception exception) when (
            exception is IOException or UnauthorizedAccessException)
        {
            ShowMessage($"保存会话失败：{exception.Message}");
        }
    }

    private void ScheduleSessionSave()
    {
        if (!_initialized || _shutdownInProgress)
        {
            return;
        }

        _sessionSaveCancellation?.Cancel();
        _sessionSaveCancellation = new CancellationTokenSource();
        var cancellationToken = _sessionSaveCancellation.Token;
        var session = _workspace.ToSession(CurrentFolderPath, includeDirtyContent: false);
        _sessionSaveTask = SaveSessionAfterDelayAsync(session, cancellationToken);
    }

    private async Task SaveSessionAfterDelayAsync(
        SessionState session,
        CancellationToken cancellationToken)
    {
        try
        {
            await Task.Delay(500, cancellationToken).ConfigureAwait(false);
            await _sessionSaveGate.WaitAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                await _sessionStore.SaveAsync(session, cancellationToken).ConfigureAwait(false);
            }
            finally
            {
                _sessionSaveGate.Release();
            }
        }
        catch (OperationCanceledException)
        {
            // A newer change or final save superseded this write.
        }
        catch (Exception exception) when (
            exception is IOException or UnauthorizedAccessException)
        {
            DispatcherQueue.TryEnqueue(() => ShowMessage($"保存会话失败：{exception.Message}"));
        }
    }

    private void ScheduleAutoSave(DocumentTab tab)
    {
        if (_shutdownInProgress ||
            !_settings.Preferences.AutoSave ||
            string.IsNullOrWhiteSpace(tab.Path) ||
            !tab.IsDirty)
        {
            if (_autosave.IsPending(tab.Id))
            {
                _ = _autosave.CancelAsync(tab.Id);
            }

            return;
        }

        _autosave.Schedule(tab.Id, tab.Revision, tab.Path, tab.Content);
    }

    private void RescheduleAutoSave(DocumentTab tab)
    {
        if (_workspace.TryGetTab(tab.Id) is not null)
        {
            ScheduleAutoSave(tab);
        }
    }

    private void RescheduleAutoSaves()
    {
        if (_shutdownInProgress)
        {
            return;
        }

        foreach (var tab in _workspace.Tabs)
        {
            ScheduleAutoSave(tab);
        }
    }

    private void OnAutoSaved(string tabId, long version, string path, string content)
    {
        DispatcherQueue.TryEnqueue(() =>
        {
            if (_shutdownInProgress)
            {
                return;
            }

            var tab = _workspace.TryGetTab(tabId);
            if (tab is null ||
                !PathsEqual(tab.Path, path) ||
                version <= AppliedRevision(tabId))
            {
                return;
            }

            if (!_workspace.MarkSaved(tabId, path, content))
            {
                return;
            }

            _appliedSaveRevisions[tabId] = version;
            _settings.RecentFiles = UpdateRecentList(_settings.RecentFiles, tab.Path!, 12);
            ScheduleSettingsSave();
        });
    }

    private void OnAutoSaveFailed(string tabId, Exception exception)
    {
        DispatcherQueue.TryEnqueue(() =>
        {
            if (!_shutdownInProgress && !_allowClose)
            {
                ShowMessage($"自动保存失败：{exception.Message}");
            }
        });
    }

    private void RecordAppliedRevision(string tabId, long revision)
    {
        _appliedSaveRevisions[tabId] = Math.Max(revision, AppliedRevision(tabId));
    }

    private long AppliedRevision(string tabId) =>
        _appliedSaveRevisions.TryGetValue(tabId, out var revision) ? revision : -1;

    private static bool PathsEqual(string? left, string? right)
    {
        if (left is null || right is null)
        {
            return string.Equals(left, right, StringComparison.Ordinal);
        }

        var comparison = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;
        return string.Equals(left, right, comparison);
    }

    private void RefreshTabStrip()
    {
        TabStrip.Children.Clear();
        foreach (var tab in _workspace.Tabs)
        {
            var active = ReferenceEquals(tab, _workspace.ActiveTab);
            var container = new Border
            {
                CornerRadius = new CornerRadius(5),
                Background = active
                    ? new SolidColorBrush(Color.FromArgb(34, 50, 121, 215))
                    : new SolidColorBrush(Colors.Transparent),
                BorderBrush = active
                    ? new SolidColorBrush(Color.FromArgb(255, 50, 121, 215))
                    : new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0, 0, 0, 2),
                Padding = new Thickness(4, 1, 2, 1)
            };
            var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 2 };
            var titleButton = new Button
            {
                Content = $"{(tab.IsDirty ? "● " : "")}{tab.Name}",
                Background = new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(6, 3, 6, 3),
                FontSize = 12,
                Tag = tab.Id
            };
            titleButton.Click += OnTabButtonClick;
            var closeButton = new Button
            {
                Content = "×",
                Background = new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(5, 1, 5, 2),
                FontSize = 12,
                Tag = tab
            };
            closeButton.Click += OnTabCloseButtonClick;
            row.Children.Add(titleButton);
            row.Children.Add(closeButton);
            container.Child = row;
            TabStrip.Children.Add(container);
        }
    }

    private void OnTabButtonClick(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string id })
        {
            _workspace.Activate(id);
        }
    }

    private async void OnTabCloseButtonClick(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: DocumentTab tab })
        {
            await CloseTabAsync(tab);
        }
    }

    private void OnRootDragOver(object sender, DragEventArgs e)
    {
        if (e.DataView.Contains(StandardDataFormats.StorageItems))
        {
            e.AcceptedOperation = DataPackageOperation.Copy;
            e.DragUIOverride.Caption = "在 Inkfinch 中打开";
            e.DragUIOverride.IsCaptionVisible = true;
        }
    }

    private async void OnRootDrop(object sender, DragEventArgs e)
    {
        if (!e.DataView.Contains(StandardDataFormats.StorageItems))
        {
            return;
        }

        var items = await e.DataView.GetStorageItemsAsync();
        foreach (var item in items)
        {
            if (item is StorageFile file)
            {
                await OpenFileAsync(file.Path, addRecent: true);
            }
            else if (item is StorageFolder folder)
            {
                await LoadFolderAsync(folder.Path, switchToFiles: true);
            }
        }
    }

    private static List<string> UpdateRecentList(
        IEnumerable<string>? current,
        string path,
        int limit)
    {
        var comparison = OperatingSystem.IsWindows()
            ? StringComparer.OrdinalIgnoreCase
            : StringComparer.Ordinal;
        return (current ?? [])
            .Where(item => !comparison.Equals(item, path))
            .Prepend(path)
            .Distinct(comparison)
            .Take(limit)
            .ToList();
    }

    private static readonly string[] DocumentExtensions =
    [
        ".md", ".markdown", ".mmd", ".mdown", ".mkd", ".mdwn", ".mdtxt",
        ".mdtext", ".rmarkdown", ".rmd", ".apib", ".qmd", ".mdx", ".txt", ".text"
    ];

    private enum ClosePromptResult
    {
        Cancel,
        Discard,
        Saved
    }
}
