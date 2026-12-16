using System.Text.Json;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;

namespace Inkfinch.Core.Tests;

internal sealed class CoreCases
{
    public List<OutlineCase> Outline { get; set; } = [];
    public List<SearchCase> Search { get; set; } = [];
    public List<WordCountCase> WordCount { get; set; } = [];
    public List<ThemeCase> Themes { get; set; } = [];
    public List<AssetCase> Assets { get; set; } = [];
}

internal sealed class OutlineCase
{
    public string Name { get; set; } = "";
    public string Markdown { get; set; } = "";
    public List<OutlineItem> Expected { get; set; } = [];
}

internal sealed class SearchCase
{
    public string Name { get; set; } = "";
    public string Source { get; set; } = "";
    public string Query { get; set; } = "";
    public List<SearchMatch> Expected { get; set; } = [];
}

internal sealed class WordCountCase
{
    public string Name { get; set; } = "";
    public string Markdown { get; set; } = "";
    public int Expected { get; set; }
}

internal sealed class ThemeCase
{
    public string Theme { get; set; } = "";
    public bool FollowSystem { get; set; }
    public bool SystemDark { get; set; }
    public string Expected { get; set; } = "";
}

internal sealed class AssetCase
{
    public string DocumentPath { get; set; } = "";
    public string Src { get; set; } = "";
    public string? Expected { get; set; }
}

internal static class FixtureLoader
{
    public static CoreCases Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "core-cases.json");
        var json = File.ReadAllText(path);
        return JsonSerializer.Deserialize<CoreCases>(json, JsonDefaults.Options)
            ?? throw new InvalidOperationException("Unable to read shared core fixtures.");
    }
}
