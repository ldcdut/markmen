using System.Collections.ObjectModel;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.UI.Text;

namespace Inkfinch.App;

public sealed partial class MainWindow
{
    private readonly ObservableCollection<FileRow> _fileRows = [];
    private FolderNode? _folderRoot;
    private IReadOnlyList<SearchMatch> _searchMatches = [];
    private bool _suppressListSelection;

    private string? CurrentFolderPath => _folderRoot?.Entry.Path;

    private void OnToggleSidebarClick(object sender, RoutedEventArgs e) => ToggleSidebar();

    private void ToggleSidebar()
    {
        _sidebarVisible = !_sidebarVisible;
        _settings.Preferences.ShowSidebar = _sidebarVisible;
        ApplyPreferencesToUi();
        ScheduleSettingsSave();
    }

    private void OnShowOutlineClick(object sender, RoutedEventArgs e) => ShowSidebarMode(SidebarMode.Outline);

    private void OnShowFilesClick(object sender, RoutedEventArgs e) => ShowSidebarMode(SidebarMode.Files);

    private async void OnRefreshFolderClick(object sender, RoutedEventArgs e)
    {
        if (CurrentFolderPath is null)
        {
            return;
        }

        await LoadFolderAsync(CurrentFolderPath, switchToFiles: false);
    }

    private void OnShowSearchClick(object sender, RoutedEventArgs e) => ShowSidebarMode(SidebarMode.Search);

    private void ShowFindPanel()
    {
        ShowSidebarMode(SidebarMode.Search);
        SearchQueryBox.Focus(FocusState.Programmatic);
        SearchQueryBox.SelectAll();
    }

    private void OnFindClick(object sender, RoutedEventArgs e) => ShowFindPanel();

    private void ShowSidebarMode(SidebarMode mode)
    {
        _sidebarVisible = true;
        _sidebarMode = mode;
        _settings.Preferences.ShowSidebar = true;
        _settings.Preferences.SidebarView = mode switch
        {
            SidebarMode.Files => "files",
            SidebarMode.Search => "search",
            _ => "outline"
        };
        ApplyPreferencesToUi();
        if (mode == SidebarMode.Files)
        {
            RefreshFileRows();
        }
        else if (mode == SidebarMode.Search)
        {
            RefreshSearchResults();
        }

        ScheduleSettingsSave();
    }

    private void RefreshOutline()
    {
        _suppressListSelection = true;
        try
        {
            var active = _workspace.ActiveTab;
            OutlineList.ItemsSource = active is null
                ? Array.Empty<OutlineRow>()
                : MarkdownTools.ExtractOutline(active.Content)
                    .Select(item => new OutlineRow(item))
                    .ToArray();
            OutlineList.SelectedIndex = -1;
        }
        finally
        {
            _suppressListSelection = false;
        }
    }

    private void OnOutlineSelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressListSelection || OutlineList.SelectedItem is not OutlineRow row)
        {
            return;
        }

        _ = SendBridgeAsync(new { type = "scrollToHeading", headingIndex = row.HeadingIndex });
        _suppressListSelection = true;
        OutlineList.SelectedIndex = -1;
        _suppressListSelection = false;
    }

    private async Task LoadFolderAsync(string path, bool switchToFiles)
    {
        try
        {
            var listing = FileTreeService.ReadDirectory(path);
            _folderRoot = new FolderNode(
                new FileEntry(listing.Name, listing.Path, FileEntryKind.Folder))
            {
                Loaded = true,
                Expanded = true
            };
            _folderRoot.Children.AddRange(
                listing.Entries.Select(entry => new FolderNode(entry)));
            if (switchToFiles)
            {
                ShowSidebarMode(SidebarMode.Files);
            }

            RefreshFileRows();
        }
        catch (Exception exception) when (
            exception is IOException
                or UnauthorizedAccessException
                or DirectoryNotFoundException)
        {
            ShowMessage($"无法读取文件夹：{exception.Message}");
        }

        await Task.CompletedTask;
    }

    private async Task SyncFolderToDocumentAsync(string filePath)
    {
        var directory = PathTools.ParentDirectory(filePath);
        if (string.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory))
        {
            return;
        }

        if (_folderRoot is null || !IsSameOrChildPath(directory, _folderRoot.Entry.Path))
        {
            await LoadFolderAsync(directory, switchToFiles: false);
            return;
        }

        var relative = Path.GetRelativePath(_folderRoot.Entry.Path, directory);
        if (relative == ".")
        {
            return;
        }

        var node = _folderRoot;
        foreach (var segment in relative.Split(
            [Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar],
            StringSplitOptions.RemoveEmptyEntries))
        {
            var next = node.Children.FirstOrDefault(child =>
                child.Entry.Kind == FileEntryKind.Folder &&
                string.Equals(child.Entry.Name, segment, StringComparison.OrdinalIgnoreCase));
            if (next is null)
            {
                return;
            }

            EnsureChildrenLoaded(next);
            next.Expanded = true;
            node = next;
        }

        RefreshFileRows();
    }

    private void RefreshFileRows()
    {
        _fileRows.Clear();
        if (_folderRoot is not null)
        {
            AddFileRows(_folderRoot, 0);
        }
    }

    private void AddFileRows(FolderNode node, int depth)
    {
        var prefix = node.Entry.Kind == FileEntryKind.Folder
            ? node.Expanded ? "▾ " : "▸ "
            : "  ";
        _fileRows.Add(new FileRow(
            $"{new string(' ', depth * 2)}{prefix}{node.Entry.Name}",
            node.Entry.Path,
            node.Entry.Kind,
            node));
        if (node.Entry.Kind != FileEntryKind.Folder || !node.Expanded)
        {
            return;
        }

        foreach (var child in node.Children)
        {
            AddFileRows(child, depth + 1);
        }
    }

    private async void OnFileSelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressListSelection || FileList.SelectedItem is not FileRow row)
        {
            return;
        }

        _suppressListSelection = true;
        FileList.SelectedIndex = -1;
        _suppressListSelection = false;

        if (row.EntryKind == FileEntryKind.Folder)
        {
            try
            {
                EnsureChildrenLoaded(row.Node);
            }
            catch (Exception exception) when (
                exception is IOException
                    or UnauthorizedAccessException
                    or DirectoryNotFoundException)
            {
                ShowMessage($"无法读取文件夹：{exception.Message}");
                return;
            }

            row.Node.Expanded = !row.Node.Expanded;
            RefreshFileRows();
            return;
        }

        if (row.EntryKind == FileEntryKind.File)
        {
            await OpenFileAsync(row.Path, addRecent: true);
        }
    }

    private static void EnsureChildrenLoaded(FolderNode node)
    {
        if (node.Loaded || node.Entry.Kind != FileEntryKind.Folder)
        {
            return;
        }

        var listing = FileTreeService.ReadDirectory(node.Entry.Path);
        node.Children.Clear();
        node.Children.AddRange(listing.Entries.Select(entry => new FolderNode(entry)));
        node.Loaded = true;
    }

    private void OnSearchQueryChanged(object sender, TextChangedEventArgs e)
    {
        _activeFindQuery = SearchQueryBox.Text;
        _findOccurrence = -1;
        RefreshSearchResults();
    }

    private void RefreshSearchResults()
    {
        var source = _workspace.ActiveTab?.Content ?? "";
        _searchMatches = _activeFindQuery.Length == 0
            ? []
            : MarkdownTools.FindSourceMatches(source, _activeFindQuery);
        var lines = source.Split('\n');
        _searchRows.Clear();
        for (var index = 0; index < _searchMatches.Count; index++)
        {
            var match = _searchMatches[index];
            var line = match.Line >= 1 && match.Line <= lines.Length
                ? lines[match.Line - 1]
                : "";
            _searchRows.Add(new SearchRow(
                index,
                $"第 {match.Line} 行，第 {match.Column} 列",
                line.Trim()));
        }
    }

    private void OnSearchSelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressListSelection || SearchList.SelectedItem is not SearchRow row)
        {
            return;
        }

        _findOccurrence = row.Index;
        _ = SendBridgeAsync(new
        {
            type = "find",
            query = _activeFindQuery,
            occurrenceIndex = row.Index
        });
        _suppressListSelection = true;
        SearchList.SelectedIndex = -1;
        _suppressListSelection = false;
    }

    private void OnSearchNextClicked(object sender, RoutedEventArgs e)
    {
        if (_activeFindQuery.Length == 0 || _searchMatches.Count == 0)
        {
            return;
        }

        _findOccurrence = (_findOccurrence + 1) % _searchMatches.Count;
        _ = SendBridgeAsync(new
        {
            type = "find",
            query = _activeFindQuery,
            occurrenceIndex = _findOccurrence
        });
    }

    private void OnReplaceClicked(object sender, RoutedEventArgs e)
    {
        if (_activeFindQuery.Length == 0)
        {
            return;
        }

        _ = SendBridgeAsync(new
        {
            type = "replace",
            query = _activeFindQuery,
            replacement = ReplaceQueryBox.Text,
            occurrenceIndex = Math.Max(0, _findOccurrence),
            all = false
        });
    }

    private void OnReplaceAllClicked(object sender, RoutedEventArgs e)
    {
        if (_activeFindQuery.Length == 0)
        {
            return;
        }

        _ = SendBridgeAsync(new
        {
            type = "replace",
            query = _activeFindQuery,
            replacement = ReplaceQueryBox.Text,
            occurrenceIndex = 0,
            all = true
        });
    }

    private static bool IsSameOrChildPath(string candidate, string root)
    {
        var comparison = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;
        var normalizedCandidate = Path.GetFullPath(candidate).TrimEnd(
            Path.DirectorySeparatorChar,
            Path.AltDirectorySeparatorChar);
        var normalizedRoot = Path.GetFullPath(root).TrimEnd(
            Path.DirectorySeparatorChar,
            Path.AltDirectorySeparatorChar);
        return string.Equals(normalizedCandidate, normalizedRoot, comparison)
            || normalizedCandidate.StartsWith(
                normalizedRoot + Path.DirectorySeparatorChar,
                comparison);
    }

    public sealed class FolderNode(FileEntry entry)
    {
        public FileEntry Entry { get; } = entry;
        public List<FolderNode> Children { get; } = [];
        public bool Loaded { get; set; }
        public bool Expanded { get; set; }
    }

    public sealed record FileRow(
        string DisplayName,
        string Path,
        FileEntryKind EntryKind,
        FolderNode Node);

    public sealed record SearchRow(int Index, string LineLabel, string Preview);

    public sealed class OutlineRow
    {
        public OutlineRow(OutlineItem item)
        {
            HeadingIndex = item.HeadingIndex;
            Text = item.Text;
            Padding = new Thickness(Math.Max(0, item.Level - 1) * 13 + 6, 4, 8, 4);
            FontWeight = item.Level == 1
                ? Microsoft.UI.Text.FontWeights.SemiBold
                : Microsoft.UI.Text.FontWeights.Normal;
            Opacity = item.Level == 1 ? 1.0 : 0.62;
        }

        public int HeadingIndex { get; }

        public string Text { get; }

        public Thickness Padding { get; }

        public FontWeight FontWeight { get; }

        public double Opacity { get; }
    }
}
