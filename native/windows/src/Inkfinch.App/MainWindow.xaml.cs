using System.Collections.ObjectModel;
using System.Diagnostics.CodeAnalysis;
using System.Runtime.InteropServices;
using Inkfinch.App.Services;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Microsoft.UI;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using WinRT.Interop;
using Windows.Graphics;
using Windows.System;
using Windows.UI;

namespace Inkfinch.App;

[SuppressMessage(
    "Design",
    "CA1001",
    Justification = "Disposable resources are released when the window closes.")]
public sealed partial class MainWindow : Window
{
    private static readonly string[] MarkdownSaveExtensions = [".md", ".markdown", ".txt"];
    private static readonly string[] HtmlSaveExtensions = [".html", ".htm"];
    private static readonly string[] PdfSaveExtensions = [".pdf"];

    private readonly SettingsStore _settingsStore = new();
    private readonly SessionStore _sessionStore = new();
    private readonly Workspace _workspace = new();
    private readonly AutosaveCoordinator _autosave;
    private readonly SemaphoreSlim _documentSaveGate = new(1, 1);
    private readonly SemaphoreSlim _sessionSaveGate = new(1, 1);
    private readonly SemaphoreSlim _dialogGate = new(1, 1);
    private readonly Dictionary<string, long> _appliedSaveRevisions = new(StringComparer.Ordinal);
    private readonly List<string> _pendingStartupPaths = [];
    private readonly ObservableCollection<SearchRow> _searchRows = [];
    private readonly Dictionary<string, PendingExport> _pendingExports =
        new(StringComparer.Ordinal);
    private readonly Dictionary<string, TaskCompletionSource<PrintReadyPayload>> _pendingPrints =
        new(StringComparer.Ordinal);
    private AppWindow? _appWindow;
    private AppSettings _settings = new();
    private Task _sessionSaveTask = Task.CompletedTask;
    private bool _initialized;
    private bool _rendererReady;
    private bool _sourceMode;
    private bool _sidebarVisible = true;
    private bool _allowClose;
    private bool _closePromptOpen;
    private bool _shutdownInProgress;
    private SidebarMode _sidebarMode = SidebarMode.Outline;
    private string _activeFindQuery = "";
    private int _findOccurrence = -1;
    private CancellationTokenSource? _sessionSaveCancellation;

    public MainWindow(IReadOnlyList<string> initialPaths)
    {
        _pendingStartupPaths.AddRange(initialPaths);
        InitializeComponent();
        _autosave = new AutosaveCoordinator(
            (_, _, path, content, cancellationToken) =>
                DocumentFileService.WriteAsync(path, content, cancellationToken),
            TimeSpan.FromMilliseconds(900),
            OnAutoSaved,
            OnAutoSaveFailed);

        Title = "Inkfinch";
        var windowHandle = WindowNative.GetWindowHandle(this);
        var windowId = Microsoft.UI.Win32Interop.GetWindowIdFromWindow(windowHandle);
        _appWindow = AppWindow.GetFromWindowId(windowId);
        _appWindow.Title = "Inkfinch";
        _appWindow.Resize(new SizeInt32(1180, 800));
        try
        {
            _appWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "icon.ico"));
        }
        catch (Exception exception) when (exception is ArgumentException or FileNotFoundException)
        {
            // A custom icon is optional during development.
        }

        FileList.ItemsSource = _fileRows;
        SearchList.ItemsSource = _searchRows;
        SetupKeyboardAccelerators();

        _workspace.Changed += OnWorkspaceChanged;
        _workspace.ActiveTabChanged += OnActiveTabChanged;
        _appWindow.Closing += OnWindowClosing;
        Closed += OnWindowClosed;
    }

    private async void OnRootLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            await InitializeAsync();
        }
        catch (Exception exception)
        {
            LoadingOverlay.Visibility = Visibility.Collapsed;
            ShowMessage($"启动 Inkfinch 失败：{exception.Message}");
        }
    }

    private async Task InitializeAsync()
    {
        _settings = await _settingsStore.LoadAsync();
        ApplyWindowPlacement();
        var session = await _sessionStore.LoadAsync();
        var preferences = _settings.Preferences;

        if (preferences.RestoreSession)
        {
            _workspace.RestoreSession(session);
            foreach (var tab in _workspace.Tabs)
            {
                if (tab.IsDirty ||
                    string.IsNullOrWhiteSpace(tab.Path) ||
                    !File.Exists(tab.Path))
                {
                    continue;
                }

                try
                {
                    var refreshed = await DocumentFileService.ReadAsync(tab.Path);
                    tab.Content = refreshed.Content;
                    tab.SavedContent = refreshed.Content;
                    tab.Name = refreshed.Name;
                }
                catch (Exception exception) when (
                    exception is IOException
                        or UnauthorizedAccessException
                        or ArgumentException)
                {
                    // Keep the cached session content when the file is temporarily unavailable.
                }
            }
        }
        else
        {
            _workspace.RestoreSession(null);
        }

        _sidebarVisible = preferences.ShowSidebar;
        _sidebarMode = preferences.SidebarView switch
        {
            "files" => SidebarMode.Files,
            "search" => SidebarMode.Search,
            _ => SidebarMode.Outline
        };
        ApplyPreferencesToUi();
        RefreshWorkspaceUi();

        if (preferences.RestoreSession && !string.IsNullOrWhiteSpace(session.FolderPath) &&
            Directory.Exists(session.FolderPath))
        {
            await LoadFolderAsync(session.FolderPath, switchToFiles: false);
        }

        if (preferences.RestoreSession && _workspace.Tabs.Count == 1 &&
            _workspace.ActiveTab?.Id == "welcome" &&
            session.Tabs.Count == 0 &&
            !string.IsNullOrWhiteSpace(_settings.LastFile) &&
            File.Exists(_settings.LastFile))
        {
            await OpenFileAsync(_settings.LastFile, addRecent: false);
        }

        while (_pendingStartupPaths.Count > 0)
        {
            var pending = _pendingStartupPaths
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();
            _pendingStartupPaths.Clear();
            foreach (var path in pending)
            {
                await OpenFileAsync(path, addRecent: true);
            }
        }

        _initialized = true;
        _settings.LastFile = _workspace.ActiveTab?.Path;
        ApplyTheme();
        RefreshWorkspaceUi();
        await InitializeWebViewAsync();
        await CheckForUpdatesAsync(manual: false);
    }

    private void SetupKeyboardAccelerators()
    {
        AddAccelerator(VirtualKey.N, VirtualKeyModifiers.Control, () => _ = NewTabAsync());
        AddAccelerator(VirtualKey.O, VirtualKeyModifiers.Control, () => _ = OpenFileDialogAsync());
        AddAccelerator(
            VirtualKey.O,
            VirtualKeyModifiers.Control | VirtualKeyModifiers.Shift,
            () => _ = OpenFolderDialogAsync());
        AddAccelerator(VirtualKey.S, VirtualKeyModifiers.Control, () => _ = SaveActiveAsync());
        AddAccelerator(
            VirtualKey.S,
            VirtualKeyModifiers.Control | VirtualKeyModifiers.Shift,
            () => _ = SaveActiveAsAsync());
        AddAccelerator(VirtualKey.P, VirtualKeyModifiers.Control, () => PrintDocument());
        AddAccelerator(VirtualKey.F, VirtualKeyModifiers.Control, ShowFindPanel);
        AddAccelerator(
            VirtualKey.B,
            VirtualKeyModifiers.Control,
            () => _ = SendBridgeAsync(new { type = "format", command = "bold" }));
        AddAccelerator(
            VirtualKey.I,
            VirtualKeyModifiers.Control,
            () => _ = SendBridgeAsync(new { type = "format", command = "italic" }));
        AddAccelerator(
            VirtualKey.U,
            VirtualKeyModifiers.Control,
            () => _ = SendBridgeAsync(new { type = "format", command = "underline" }));
        AddAccelerator(
            VirtualKey.K,
            VirtualKeyModifiers.Control,
            () => _ = SendBridgeAsync(new { type = "format", command = "link" }));
        AddAccelerator(
            VirtualKey.L,
            VirtualKeyModifiers.Control | VirtualKeyModifiers.Shift,
            ToggleSidebar);
        AddAccelerator((VirtualKey)0xBF, VirtualKeyModifiers.Control, ToggleSourceMode);
        AddAccelerator((VirtualKey)0xBC, VirtualKeyModifiers.Control, () => _ = ShowSettingsAsync());
    }

    private void AddAccelerator(
        VirtualKey key,
        VirtualKeyModifiers modifiers,
        Action action)
    {
        var accelerator = new KeyboardAccelerator { Key = key, Modifiers = modifiers };
        accelerator.Invoked += (_, args) =>
        {
            args.Handled = true;
            action();
        };
        RootGrid.KeyboardAccelerators.Add(accelerator);
    }

    private void OnRootActualThemeChanged(FrameworkElement sender, object args)
    {
        if (!_initialized || !_settings.Preferences.FollowSystem)
        {
            return;
        }

        ApplyTheme();
        ApplyPreferencesToUi();
        _ = SendPreferencesAsync();
    }

    private void ApplyPreferencesToUi()
    {
        _settings.Preferences.Normalize();
        SidebarBorder.Visibility = _sidebarVisible ? Visibility.Visible : Visibility.Collapsed;
        ApplySidebarTabAppearance(FilesModeButton, _sidebarMode == SidebarMode.Files);
        ApplySidebarTabAppearance(OutlineModeButton, _sidebarMode == SidebarMode.Outline);
        ApplySidebarTabAppearance(SearchModeButton, _sidebarMode == SidebarMode.Search);
        OutlineList.Visibility = _sidebarMode == SidebarMode.Outline
            ? Visibility.Visible
            : Visibility.Collapsed;
        FileList.Visibility = _sidebarMode == SidebarMode.Files
            ? Visibility.Visible
            : Visibility.Collapsed;
        SearchPanel.Visibility = _sidebarMode == SidebarMode.Search
            ? Visibility.Visible
            : Visibility.Collapsed;
    }

    private void ApplySidebarTabAppearance(Button button, bool active)
    {
        var preferences = _settings.Preferences;
        var systemDark = preferences.FollowSystem
            ? RootGrid.ActualTheme == ElementTheme.Dark
            : Application.Current.RequestedTheme == ApplicationTheme.Dark;
        var dark = ThemeNames.IsDark(preferences.Theme, preferences.FollowSystem, systemDark);

        button.FontWeight = active
            ? Microsoft.UI.Text.FontWeights.SemiBold
            : Microsoft.UI.Text.FontWeights.Normal;
        button.Foreground = new SolidColorBrush(
            active
                ? dark ? Color.FromArgb(255, 242, 242, 247) : Color.FromArgb(255, 51, 51, 51)
                : dark ? Color.FromArgb(255, 152, 152, 157) : Color.FromArgb(255, 138, 138, 142));
        button.Background = new SolidColorBrush(
            active
                ? dark ? Color.FromArgb(255, 58, 58, 60) : Color.FromArgb(255, 228, 228, 228)
                : Colors.Transparent);
    }

    private void ApplyTheme()
    {
        var preferences = _settings.Preferences;
        var systemDark = preferences.FollowSystem
            ? RootGrid.ActualTheme == ElementTheme.Dark
            : Application.Current.RequestedTheme == ApplicationTheme.Dark;
        var dark = ThemeNames.IsDark(preferences.Theme, preferences.FollowSystem, systemDark);

        RootGrid.RequestedTheme = preferences.FollowSystem
            ? ElementTheme.Default
            : dark ? ElementTheme.Dark : ElementTheme.Light;
    }

    private void OnWorkspaceChanged(object? sender, EventArgs e)
    {
        if (_initialized)
        {
            RefreshWorkspaceUi();
            ScheduleSessionSave();
        }
    }

    private void OnWindowClosed(object sender, WindowEventArgs args)
    {
        _ = _autosave.DisposeAsync().AsTask();
        _sessionSaveCancellation?.Cancel();
        _sessionSaveCancellation?.Dispose();
        _settingsSaveCancellation?.Cancel();
        _settingsSaveCancellation?.Dispose();
    }

    internal async Task OpenPathsAsync(
        IEnumerable<string> paths,
        bool addRecent = true)
    {
        if (_shutdownInProgress || _allowClose)
        {
            return;
        }

        var normalized = paths
            .Where(path => !string.IsNullOrWhiteSpace(path))
            .Select(TryNormalizeExistingPath)
            .OfType<string>()
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        if (normalized.Length == 0)
        {
            return;
        }

        if (!_initialized)
        {
            foreach (var path in normalized)
            {
                if (!_pendingStartupPaths.Contains(path, StringComparer.OrdinalIgnoreCase))
                {
                    _pendingStartupPaths.Add(path);
                }
            }

            return;
        }

        foreach (var path in normalized)
        {
            await OpenFileAsync(path, addRecent);
        }
    }

    private static string? TryNormalizeExistingPath(string path)
    {
        try
        {
            var fullPath = Path.GetFullPath(path);
            return File.Exists(fullPath) ? fullPath : null;
        }
        catch (Exception exception) when (
            exception is ArgumentException
                or NotSupportedException
                or PathTooLongException)
        {
            return null;
        }
    }

    private void ApplyWindowPlacement()
    {
        if (_appWindow is null)
        {
            return;
        }

        try
        {
            var displayAreas = DisplayArea.FindAll()
                .Where(area => area is not null)
                .OrderByDescending(area => area.IsPrimary)
                .ToArray();
            if (displayAreas.Length == 0)
            {
                return;
            }

            var screens = displayAreas
                .Select(area => area.WorkArea)
                .Select(rect => new ScreenBounds(rect.X, rect.Y, rect.Width, rect.Height))
                .ToArray();
            var placement = WindowPlacement.Fit(_settings.Window, screens);
            _appWindow.MoveAndResize(new RectInt32(
                placement.X,
                placement.Y,
                placement.Width,
                placement.Height));
        }
        catch (Exception exception) when (
            exception is COMException
                or InvalidOperationException
                or ArgumentException)
        {
            // Keep the constructor's default window size if placement querying fails.
        }
    }

    private void OnActiveTabChanged(object? sender, EventArgs e)
    {
        if (!_initialized || _rendererOperationDepth > 0)
        {
            if (_initialized)
            {
                _resyncRendererAfterOperation = true;
            }

            return;
        }

        _settings.LastFile = _workspace.ActiveTab?.Path;
        _ = SendActiveDocumentAsync();
    }

    private void RefreshWorkspaceUi()
    {
        RefreshTabStrip();
        RefreshOutline();
        RefreshSearchResults();
        UpdateDocumentStatus();
        UpdateWindowTitle();
    }

    private void UpdateWindowTitle()
    {
        var active = _workspace.ActiveTab;
        var title = active is null
            ? "Inkfinch"
            : $"{active.Name}{(active.IsDirty ? " — 已编辑" : "")} · Inkfinch";
        Title = title;
        if (_appWindow is not null)
        {
            _appWindow.Title = title;
        }
    }

    private void UpdateDocumentStatus()
    {
        var active = _workspace.ActiveTab;
        if (active is null)
        {
            SaveStateText.Text = "没有文档";
            WordCountStatusText.Text = "0 字";
            ReadingTimeStatusText.Text = "预计阅读 1 分钟";
            return;
        }

        var words = MarkdownTools.WordCount(active.Content);
        SaveStateText.Text = active.IsDirty ? "已编辑" : "已保存";
        WordCountStatusText.Text = $"{words} 字";
        ReadingTimeStatusText.Text = $"预计阅读 {MarkdownTools.ReadingMinutes(words)} 分钟";
    }

    private void ShowMessage(
        string message,
        InfoBarSeverity severity = InfoBarSeverity.Error)
    {
        AppInfoBar.Title = severity == InfoBarSeverity.Error ? "操作失败" : "Inkfinch";
        AppInfoBar.Message = message;
        AppInfoBar.Severity = severity;
        AppInfoBar.IsOpen = true;
    }

    private void OnMinimizeClick(object sender, RoutedEventArgs e)
    {
        if (_appWindow?.Presenter is OverlappedPresenter presenter)
        {
            presenter.Minimize();
        }
    }

    private void OnToggleMaximizeClick(object sender, RoutedEventArgs e)
    {
        if (_appWindow?.Presenter is OverlappedPresenter presenter)
        {
            if (presenter.State == OverlappedPresenterState.Maximized)
            {
                presenter.Restore();
            }
            else
            {
                presenter.Maximize();
            }
        }
    }

    private async void OnAboutClick(object sender, RoutedEventArgs e)
    {
        var dialog = new ContentDialog
        {
            XamlRoot = RootGrid.XamlRoot,
            Title = "关于 Inkfinch",
            Content = $"Inkfinch {BuildMetadata.CurrentReleaseTag}\n\n原生 Windows 客户端：WinUI 3 + WebView2\n本地优先、无需账户与订阅的 Markdown 阅读器。",
            CloseButtonText = "关闭"
        };
        await ShowDialogSerializedAsync(dialog);
    }

    private async Task<ContentDialogResult> ShowDialogSerializedAsync(
        ContentDialog dialog,
        bool isUpdatePrompt = false,
        Func<bool>? canShow = null)
    {
        await _dialogGate.WaitAsync();
        try
        {
            if (RootGrid.XamlRoot is null ||
                (isUpdatePrompt && (_closePromptOpen || _shutdownInProgress)) ||
                (canShow is not null && !canShow()))
            {
                return ContentDialogResult.None;
            }

            return await dialog.ShowAsync();
        }
        finally
        {
            _dialogGate.Release();
        }
    }

    private void OnExitClick(object sender, RoutedEventArgs e) => Close();

    private enum SidebarMode
    {
        Outline,
        Files,
        Search
    }
}
