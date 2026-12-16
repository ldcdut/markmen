using System.Text;

namespace Inkfinch.App.Services;

public static class CommandLinePaths
{
    public static IReadOnlyList<string> Build(
        IEnumerable<string> arguments,
        string? workingDirectory = null)
    {
        ArgumentNullException.ThrowIfNull(arguments);
        return Resolve(arguments.Skip(1), workingDirectory);
    }

    public static IReadOnlyList<string> Parse(
        string? arguments,
        string? workingDirectory = null)
    {
        return string.IsNullOrWhiteSpace(arguments)
            ? []
            : Resolve(SplitArguments(arguments), workingDirectory);
    }

    public static IReadOnlyList<string> FromFilePaths(
        IEnumerable<string?> filePaths,
        string? workingDirectory = null)
    {
        ArgumentNullException.ThrowIfNull(filePaths);
        return Resolve(filePaths, workingDirectory);
    }

    public static IReadOnlyList<string> Merge(
        params IEnumerable<string>[] groups)
    {
        ArgumentNullException.ThrowIfNull(groups);
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var group in groups)
        {
            if (group is null)
            {
                continue;
            }

            foreach (var path in group)
            {
                if (!string.IsNullOrWhiteSpace(path) && seen.Add(path))
                {
                    result.Add(path);
                }
            }
        }

        return result;
    }

    internal static IReadOnlyList<string> SplitArguments(string arguments)
    {
        var tokens = new List<string>();
        var current = new StringBuilder();
        var inQuotes = false;
        var hasToken = false;
        var index = 0;
        while (index < arguments.Length)
        {
            var character = arguments[index];
            if (char.IsWhiteSpace(character) && !inQuotes)
            {
                if (hasToken)
                {
                    tokens.Add(current.ToString());
                    current.Clear();
                    hasToken = false;
                }

                index++;
                continue;
            }

            if (character == '"')
            {
                inQuotes = !inQuotes;
                hasToken = true;
                index++;
                continue;
            }

            if (character == '\\')
            {
                var slashStart = index;
                while (index < arguments.Length && arguments[index] == '\\')
                {
                    index++;
                }

                var slashCount = index - slashStart;
                if (index < arguments.Length && arguments[index] == '"')
                {
                    current.Append('\\', slashCount / 2);
                    if (slashCount % 2 == 1)
                    {
                        current.Append('"');
                        index++;
                    }
                }
                else
                {
                    current.Append('\\', slashCount);
                }

                hasToken = true;
                continue;
            }

            current.Append(character);
            hasToken = true;
            index++;
        }

        if (hasToken)
        {
            tokens.Add(current.ToString());
        }

        return tokens;
    }

    private static List<string> Resolve(
        IEnumerable<string?> candidates,
        string? workingDirectory)
    {
        var baseDirectory = string.IsNullOrWhiteSpace(workingDirectory)
            ? null
            : workingDirectory.Trim();
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var candidate in candidates)
        {
            if (candidate is null)
            {
                continue;
            }

            var value = candidate.Trim().Trim('"');
            if (value.Length == 0 || value.StartsWith('-'))
            {
                continue;
            }

            try
            {
                if (baseDirectory is not null && !Path.IsPathFullyQualified(value))
                {
                    value = Path.Combine(baseDirectory, value);
                }

                var fullPath = Path.GetFullPath(value);
                if (File.Exists(fullPath) && seen.Add(fullPath))
                {
                    result.Add(fullPath);
                }
            }
            catch (Exception exception) when (
                exception is ArgumentException
                    or NotSupportedException
                    or PathTooLongException)
            {
                // Ignore malformed shell arguments.
            }
        }

        return result;
    }
}
