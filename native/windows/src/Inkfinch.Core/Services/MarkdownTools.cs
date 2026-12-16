using System.Text;
using System.Text.RegularExpressions;
using Inkfinch.Core.Models;

namespace Inkfinch.Core.Services;

public static partial class MarkdownTools
{
    private static readonly Regex FenceOpeningPattern = new(
        @"^\s*(`{3,}|~{3,})",
        RegexOptions.CultureInvariant);

    private static readonly Regex FenceClosingPattern = new(
        @"^\s*(`{3,}|~{3,})\s*$",
        RegexOptions.CultureInvariant);

    private static readonly Regex HeadingPattern = new(
        @"^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$",
        RegexOptions.CultureInvariant);

    private static readonly Regex HeadingMarkupPattern = new(
        @"[*_~`\[\]]",
        RegexOptions.CultureInvariant);

    private static readonly Regex ChineseCharacterPattern = new(
        @"[\u3400-\u9fff]",
        RegexOptions.CultureInvariant);

    private static readonly Regex LatinWordPattern = new(
        @"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*",
        RegexOptions.CultureInvariant);

    public static string NormalizeLoadedMarkdown(string source) =>
        source.Replace("\r\n", "\n", StringComparison.Ordinal)
            .Replace('\r', '\n');

    public static IReadOnlyList<OutlineItem> ExtractOutline(string source)
    {
        var items = new List<OutlineItem>();
        var headingIndex = 0;
        var fenceCharacter = '\0';
        var fenceLength = 0;
        var lines = NormalizeLoadedMarkdown(source).Split('\n');

        for (var index = 0; index < lines.Length; index++)
        {
            var line = lines[index];
            if (fenceLength > 0)
            {
                var closing = FenceClosingPattern.Match(line);
                if (closing.Success)
                {
                    var marker = closing.Groups[1].Value;
                    if (marker[0] == fenceCharacter && marker.Length >= fenceLength)
                    {
                        fenceLength = 0;
                        fenceCharacter = '\0';
                    }
                }

                continue;
            }

            var opening = FenceOpeningPattern.Match(line);
            if (opening.Success)
            {
                var marker = opening.Groups[1].Value;
                fenceCharacter = marker[0];
                fenceLength = marker.Length;
                continue;
            }

            var heading = HeadingPattern.Match(line);
            if (!heading.Success)
            {
                continue;
            }

            var text = HeadingMarkupPattern.Replace(heading.Groups[2].Value.Trim(), "");
            if (text.Length == 0)
            {
                continue;
            }

            items.Add(new OutlineItem(index + 1, headingIndex, heading.Groups[1].Value.Length, text));
            headingIndex++;
        }

        return items;
    }

    public static IReadOnlyList<SearchMatch> FindSourceMatches(string source, string query)
    {
        if (query.Length == 0)
        {
            return [];
        }

        var matches = new List<SearchMatch>();
        var lines = source.Split('\n');
        var lineOffset = 0;

        for (var lineIndex = 0; lineIndex < lines.Length; lineIndex++)
        {
            var line = lines[lineIndex];
            var searchFrom = 0;
            while (searchFrom <= line.Length - query.Length)
            {
                var found = line.IndexOf(query, searchFrom, StringComparison.OrdinalIgnoreCase);
                if (found < 0)
                {
                    break;
                }

                matches.Add(new SearchMatch(
                    lineIndex + 1,
                    found + 1,
                    query.Length,
                    lineOffset + found));
                searchFrom = found + query.Length;
            }

            lineOffset += line.Length + 1;
        }

        return matches;
    }

    public static (string Next, bool Replaced) ReplaceSourceMatch(
        string source,
        string query,
        string replacement,
        int matchIndex)
    {
        var matches = FindSourceMatches(source, query);
        if (matchIndex < 0 || matchIndex >= matches.Count)
        {
            return (source, false);
        }

        var target = matches[matchIndex];
        var next = string.Concat(
            source.AsSpan(0, target.Offset),
            replacement,
            source.AsSpan(target.Offset + target.Length));
        return (next, true);
    }

    public static (string Next, int Count) ReplaceAllSourceMatches(
        string source,
        string query,
        string replacement)
    {
        if (query.Length == 0)
        {
            return (source, 0);
        }

        var result = new StringBuilder(source.Length);
        var current = 0;
        var count = 0;
        while (current <= source.Length - query.Length)
        {
            var found = source.IndexOf(query, current, StringComparison.OrdinalIgnoreCase);
            if (found < 0)
            {
                break;
            }

            result.Append(source.AsSpan(current, found - current));
            result.Append(replacement);
            current = found + query.Length;
            count++;
        }

        if (count == 0)
        {
            return (source, 0);
        }

        result.Append(source.AsSpan(current));
        return (result.ToString(), count);
    }

    public static int WordCount(string markdown)
    {
        var text = Regex.Replace(markdown, @"```[\s\S]*?```", " ", RegexOptions.CultureInvariant);
        text = Regex.Replace(text, @"`[^`]+`", " ", RegexOptions.CultureInvariant);
        text = Regex.Replace(text, @"!\[[^\]]*\]\([^)]*\)", " ", RegexOptions.CultureInvariant);
        text = Regex.Replace(text, @"\[([^\]]+)\]\([^)]*\)", "$1", RegexOptions.CultureInvariant);
        text = Regex.Replace(text, @"[#>*_~\-|]", " ", RegexOptions.CultureInvariant).Trim();

        var chinese = ChineseCharacterPattern.Count(text);
        var latinText = ChineseCharacterPattern.Replace(text, " ");
        var latin = LatinWordPattern.Count(latinText);
        return chinese + latin;
    }

    public static int ReadingMinutes(int words) => Math.Max(1, (int)Math.Ceiling(words / 250.0));
}
