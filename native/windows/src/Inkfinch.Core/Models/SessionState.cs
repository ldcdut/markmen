namespace Inkfinch.Core.Models;

public sealed class SessionTab
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string? Path { get; set; }
    public string Name { get; set; } = "未命名.md";
    public string Content { get; set; } = "";
    public string SavedContent { get; set; } = "";
    public bool IsNew { get; set; } = true;
}

public sealed class SessionState
{
    public List<SessionTab> Tabs { get; set; } = [];
    public string? ActiveId { get; set; }
    public string? FolderPath { get; set; }

    public SessionState Normalize()
    {
        Tabs = Tabs?.Where(tab => tab is not null).ToList() ?? [];
        var seenIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var tab in Tabs)
        {
            if (string.IsNullOrWhiteSpace(tab.Id) || !seenIds.Add(tab.Id))
            {
                tab.Id = Guid.NewGuid().ToString("N");
                seenIds.Add(tab.Id);
            }

            tab.Path = string.IsNullOrWhiteSpace(tab.Path) ? null : tab.Path.Trim();
            tab.Name = string.IsNullOrWhiteSpace(tab.Name) ? "未命名.md" : tab.Name;
            tab.Content = tab.Content ?? "";
            tab.SavedContent = tab.SavedContent ?? "";
        }

        ActiveId = string.IsNullOrWhiteSpace(ActiveId) ? null : ActiveId;
        if (ActiveId is not null && Tabs.All(tab => !string.Equals(tab.Id, ActiveId, StringComparison.Ordinal)))
        {
            ActiveId = null;
        }

        return this;
    }
}
