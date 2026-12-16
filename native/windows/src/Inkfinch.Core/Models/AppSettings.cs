namespace Inkfinch.Core.Models;

public sealed class WindowBounds
{
    public int Width { get; set; }
    public int Height { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
}

public sealed class AppSettings
{
    public List<string> RecentFiles { get; set; } = [];
    public List<string> RecentFolders { get; set; } = [];
    public string? LastFolder { get; set; }
    public string? LastFile { get; set; }
    public DateTimeOffset? LastUpdateCheckAt { get; set; }
    public Preferences Preferences { get; set; } = new();
    public WindowBounds Window { get; set; } = new();

    public AppSettings Normalize()
    {
        RecentFiles ??= [];
        RecentFolders ??= [];
        Preferences = (Preferences ?? new Preferences()).Normalize();
        Window ??= new WindowBounds();
        return this;
    }
}
