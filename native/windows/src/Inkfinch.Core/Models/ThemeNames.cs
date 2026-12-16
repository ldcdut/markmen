namespace Inkfinch.Core.Models;

public static class ThemeNames
{
    public const string Github = "Github";
    public const string Gothic = "Gothic";
    public const string Newsprint = "Newsprint";
    public const string Night = "Night";
    public const string Pixyll = "Pixyll";
    public const string Whitey = "Whitey";

    public static readonly IReadOnlyList<string> All =
    [
        Github,
        Gothic,
        Newsprint,
        Night,
        Pixyll,
        Whitey
    ];

    public static string Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return Github;
        }

        return All.FirstOrDefault(theme =>
            string.Equals(theme, value.Trim(), StringComparison.OrdinalIgnoreCase)) ?? Github;
    }

    public static string Resolve(string? theme, bool followSystem, bool systemDark)
    {
        var normalized = Normalize(theme);
        return followSystem && systemDark ? Night : normalized;
    }

    public static bool IsDark(string? theme, bool followSystem, bool systemDark) =>
        string.Equals(Resolve(theme, followSystem, systemDark), Night, StringComparison.Ordinal);
}
