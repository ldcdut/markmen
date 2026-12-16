using System.Text.RegularExpressions;

namespace Inkfinch.Core.Services;

public static partial class PathTools
{
    private static readonly Regex RemoteOrSpecialPattern = new(
        @"^(?:[a-z][a-z0-9+.-]*:|\/\/)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static readonly Regex WindowsDrivePattern = new(
        @"^[A-Za-z]:",
        RegexOptions.CultureInvariant);

    public static bool IsRemoteOrSpecialUrl(string value)
    {
        var trimmed = value.Trim();
        if (WindowsDrivePattern.IsMatch(trimmed))
        {
            return false;
        }

        return RemoteOrSpecialPattern.IsMatch(trimmed);
    }

    public static bool IsAbsolutePath(string value) =>
        value.StartsWith('/')
        || Regex.IsMatch(value, @"^[A-Za-z]:[\\/]", RegexOptions.CultureInvariant)
        || value.StartsWith(@"\\", StringComparison.Ordinal);

    public static string NormalizeSlashes(string value) =>
        value.Replace('\\', '/');

    public static string ParentDirectory(string filePath)
    {
        if (string.IsNullOrEmpty(filePath))
        {
            return "";
        }

        var separator = filePath.Contains('\\') ? '\\' : '/';
        var parts = filePath.Split(['\\', '/']);
        var trimmedLength = parts.Length - 1;
        if (trimmedLength <= 0)
        {
            return ".";
        }

        if (trimmedLength == 1 && parts[0].Length == 0)
        {
            return separator.ToString();
        }

        if (trimmedLength == 1 && Regex.IsMatch(parts[0], @"^[A-Za-z]:$", RegexOptions.CultureInvariant))
        {
            return $"{parts[0]}{separator}";
        }

        var joined = string.Join(separator, parts, 0, trimmedLength);
        return joined.Length == 0 ? separator.ToString() : joined;
    }

    public static string Basename(string filePath)
    {
        var parts = filePath.Split(['\\', '/'], StringSplitOptions.RemoveEmptyEntries);
        return parts.Length > 0 ? parts[^1] : filePath;
    }

    public static string ResolvePortablePath(string baseDirectory, string relativePath)
    {
        var usesBackslash = baseDirectory.Contains('\\');
        var normalizedBase = NormalizeSlashes(baseDirectory);
        var isUnc = normalizedBase.StartsWith("//", StringComparison.Ordinal);
        var isPosixAbsolute = normalizedBase.StartsWith('/') && !isUnc;
        var isDrive = WindowsDrivePattern.IsMatch(normalizedBase);
        var combined = $"{normalizedBase.TrimEnd('/')}/{NormalizeSlashes(relativePath)}";
        var parts = combined.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var resolved = new List<string>();
        var protectedRootCount = isUnc
            ? Math.Min(2, parts.Length)
            : isDrive ? 1 : 0;

        foreach (var part in parts)
        {
            if (part == ".")
            {
                continue;
            }

            if (part == "..")
            {
                if (resolved.Count > protectedRootCount)
                {
                    resolved.RemoveAt(resolved.Count - 1);
                }
                else if (!isPosixAbsolute && !isDrive && !isUnc)
                {
                    resolved.Add("..");
                }

                continue;
            }

            resolved.Add(part);
        }

        var joined = string.Join('/', resolved);
        if (isPosixAbsolute)
        {
            joined = $"/{joined}";
        }
        else if (isUnc)
        {
            joined = $"//{joined}";
        }
        else if (isDrive && resolved.Count == 1)
        {
            joined += "/";
        }

        return usesBackslash ? joined.Replace('/', '\\') : joined;
    }

    public static string? ResolveAssetPath(string? documentPath, string source)
    {
        var trimmed = source.Trim();
        if (trimmed.StartsWith('<') && trimmed.EndsWith('>') && trimmed.Length >= 2)
        {
            trimmed = trimmed[1..^1];
        }

        if (trimmed.Length == 0 || IsRemoteOrSpecialUrl(trimmed))
        {
            return null;
        }

        try
        {
            trimmed = Uri.UnescapeDataString(trimmed);
        }
        catch (UriFormatException)
        {
            // Keep the original value when percent-decoding fails.
        }

        if (IsAbsolutePath(trimmed))
        {
            return trimmed;
        }

        if (string.IsNullOrWhiteSpace(documentPath))
        {
            return null;
        }

        var directory = ParentDirectory(documentPath);
        return directory.Length == 0 ? null : ResolvePortablePath(directory, trimmed);
    }
}
