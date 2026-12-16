using System.Collections.ObjectModel;
using Inkfinch.Core.Models;

namespace Inkfinch.Core.Services;

public sealed class Workspace
{
    public Workspace(bool includeWelcome = true)
    {
        Tabs.CollectionChanged += (_, _) => Notify(false);
        if (includeWelcome)
        {
            Tabs.Add(DocumentTab.Welcome());
            ActiveTab = Tabs[0];
        }
    }

    public ObservableCollection<DocumentTab> Tabs { get; } = [];

    public DocumentTab? ActiveTab { get; private set; }

    public IReadOnlyList<DocumentTab> DirtyTabs =>
        Tabs.Where(tab => tab.IsDirty).ToArray();

    public event EventHandler? Changed;

    public event EventHandler? ActiveTabChanged;

    public DocumentTab NewTab(string name = "未命名.md")
    {
        var tab = new DocumentTab { Name = name };
        Tabs.Add(tab);
        Activate(tab);
        return tab;
    }

    public DocumentTab OpenTab(string path, string content)
    {
        var normalizedPath = Path.GetFullPath(path);
        var existing = Tabs.FirstOrDefault(tab => PathsEqual(tab.Path, normalizedPath));
        if (existing is not null)
        {
            Activate(existing);
            return existing;
        }

        var normalizedContent = MarkdownTools.NormalizeLoadedMarkdown(content);
        var tab = new DocumentTab
        {
            Path = normalizedPath,
            Name = PathTools.Basename(normalizedPath),
            Content = normalizedContent,
            SavedContent = normalizedContent,
            IsNew = false
        };
        Tabs.Add(tab);
        Activate(tab);
        return tab;
    }

    public bool Activate(string? id)
    {
        var target = Tabs.FirstOrDefault(tab => string.Equals(tab.Id, id, StringComparison.Ordinal));
        if (target is null || ReferenceEquals(target, ActiveTab))
        {
            return target is not null;
        }

        ActiveTab = target;
        Notify(true);
        return true;
    }

    public void Activate(DocumentTab tab)
    {
        if (!Tabs.Contains(tab))
        {
            Tabs.Add(tab);
        }

        if (ReferenceEquals(ActiveTab, tab))
        {
            Notify(false);
            return;
        }

        ActiveTab = tab;
        Notify(true);
    }

    public void UpdateContent(string id, string markdown)
    {
        var tab = FindTab(id);
        if (tab is null)
        {
            return;
        }

        var normalized = MarkdownTools.NormalizeLoadedMarkdown(markdown);
        if (string.Equals(tab.Content, normalized, StringComparison.Ordinal))
        {
            return;
        }

        tab.Content = normalized;
        tab.Revision++;
        Notify(false);
    }

    public bool MarkSaved(
        string id,
        string path,
        string content,
        long? expectedRevision = null)
    {
        var tab = FindTab(id);
        if (tab is null)
        {
            return false;
        }

        if (expectedRevision.HasValue && tab.Revision != expectedRevision.Value)
        {
            return false;
        }

        tab.Path = Path.GetFullPath(path);
        tab.Name = PathTools.Basename(tab.Path);
        tab.SavedContent = content;
        tab.IsNew = false;
        Notify(false);
        return true;
    }

    public DocumentTab? RemoveTab(string id)
    {
        var tab = FindTab(id);
        if (tab is null)
        {
            return ActiveTab;
        }

        var index = Tabs.IndexOf(tab);
        var wasActive = ReferenceEquals(tab, ActiveTab);
        Tabs.Remove(tab);
        if (Tabs.Count == 0)
        {
            var welcome = DocumentTab.Welcome();
            Tabs.Add(welcome);
            ActiveTab = welcome;
            Notify(true);
            return ActiveTab;
        }

        if (!wasActive)
        {
            return ActiveTab;
        }

        ActiveTab = Tabs[Math.Clamp(index, 0, Tabs.Count - 1)];
        Notify(true);
        return ActiveTab;
    }

    public SessionState ToSession(string? folderPath = null, bool includeDirtyContent = false)
    {
        var tabs = new List<SessionTab>();
        foreach (var tab in Tabs)
        {
            if (!includeDirtyContent && tab.IsDirty)
            {
                if (string.IsNullOrWhiteSpace(tab.Path))
                {
                    continue;
                }

                tabs.Add(new SessionTab
                {
                    Id = tab.Id,
                    Path = tab.Path,
                    Name = tab.Name,
                    Content = tab.SavedContent,
                    SavedContent = tab.SavedContent,
                    IsNew = false
                });
                continue;
            }

            tabs.Add(new SessionTab
            {
                Id = tab.Id,
                Path = tab.Path,
                Name = tab.Name,
                Content = tab.Content,
                SavedContent = tab.SavedContent,
                IsNew = tab.IsNew
            });
        }

        var activeId = ActiveTab is not null &&
            tabs.Any(tab => string.Equals(tab.Id, ActiveTab.Id, StringComparison.Ordinal))
                ? ActiveTab.Id
                : tabs.FirstOrDefault()?.Id;
        return new SessionState
        {
            ActiveId = activeId,
            FolderPath = folderPath,
            Tabs = tabs
        };
    }

    public void RestoreSession(SessionState? session)
    {
        Tabs.Clear();
        var sources = session?.Tabs?.OfType<SessionTab>().ToList() ?? [];
        if (sources.Count > 0)
        {
            var usedIds = new HashSet<string>(StringComparer.Ordinal);
            foreach (var source in sources)
            {
                var id = string.IsNullOrWhiteSpace(source.Id) || !usedIds.Add(source.Id)
                    ? Guid.NewGuid().ToString("N")
                    : source.Id;
                usedIds.Add(id);
                var path = string.IsNullOrWhiteSpace(source.Path) ? null : source.Path.Trim();
                var content = MarkdownTools.NormalizeLoadedMarkdown(
                    source.Content is null ? "" : source.Content);
                var savedContent = MarkdownTools.NormalizeLoadedMarkdown(
                    source.SavedContent is null ? "" : source.SavedContent);
                var hadUnsavedChanges = !string.Equals(
                    content,
                    savedContent,
                    StringComparison.Ordinal);
                if (hadUnsavedChanges)
                {
                    if (path is null)
                    {
                        continue;
                    }

                    content = savedContent;
                }

                Tabs.Add(new DocumentTab
                {
                    Id = id,
                    Path = path,
                    Name = string.IsNullOrWhiteSpace(source.Name) ? "未命名.md" : source.Name,
                    Content = content,
                    SavedContent = savedContent,
                    IsNew = path is null && source.IsNew
                });
            }

            if (Tabs.Count == 0)
            {
                var welcome = DocumentTab.Welcome();
                Tabs.Add(welcome);
                ActiveTab = welcome;
            }
            else
            {
                ActiveTab = Tabs.FirstOrDefault(tab =>
                    string.Equals(tab.Id, session?.ActiveId, StringComparison.Ordinal)) ?? Tabs[0];
            }
        }
        else
        {
            var welcome = DocumentTab.Welcome();
            Tabs.Add(welcome);
            ActiveTab = welcome;
        }

        Notify(true);
    }

    public DocumentTab? TryGetTab(string id) => FindTab(id);

    private DocumentTab? FindTab(string id) =>
        Tabs.FirstOrDefault(tab => string.Equals(tab.Id, id, StringComparison.Ordinal));

    private static bool PathsEqual(string? left, string right)
    {
        if (string.IsNullOrWhiteSpace(left))
        {
            return false;
        }

        var comparison = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;
        return string.Equals(Path.GetFullPath(left), right, comparison);
    }

    private void Notify(bool activeChanged)
    {
        Changed?.Invoke(this, EventArgs.Empty);
        if (activeChanged)
        {
            ActiveTabChanged?.Invoke(this, EventArgs.Empty);
        }
    }
}
