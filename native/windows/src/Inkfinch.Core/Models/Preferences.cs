namespace Inkfinch.Core.Models;

public sealed class Preferences
{
    public bool AutoSave { get; set; } = true;
    public bool AutoPair { get; set; } = true;
    public bool SmartQuotes { get; set; }
    public bool SpellCheck { get; set; } = true;
    public bool RestoreSession { get; set; } = true;
    public bool AutoCheckUpdates { get; set; } = true;
    public double FontSize { get; set; } = 16;
    public double ContentWidth { get; set; } = 860;
    public string Theme { get; set; } = ThemeNames.Github;
    public bool FollowSystem { get; set; }
    public string SidebarView { get; set; } = "outline";
    public bool ShowSidebar { get; set; } = true;

    public Preferences Clone() => new()
    {
        AutoSave = AutoSave,
        AutoPair = AutoPair,
        SmartQuotes = SmartQuotes,
        SpellCheck = SpellCheck,
        RestoreSession = RestoreSession,
        AutoCheckUpdates = AutoCheckUpdates,
        FontSize = FontSize,
        ContentWidth = ContentWidth,
        Theme = Theme,
        FollowSystem = FollowSystem,
        SidebarView = SidebarView,
        ShowSidebar = ShowSidebar
    };

    public Preferences Normalize()
    {
        Theme = ThemeNames.Normalize(Theme);
        FontSize = Math.Clamp(FontSize, 12, 28);
        ContentWidth = Math.Clamp(ContentWidth, 520, 1200);
        SidebarView = SidebarView is "outline" or "files" or "search" ? SidebarView : "outline";
        return this;
    }
}
