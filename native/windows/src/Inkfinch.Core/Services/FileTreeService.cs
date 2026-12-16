using System.Globalization;
using Inkfinch.Core.Models;

namespace Inkfinch.Core.Services;

public static class FileTreeService
{
    private static readonly HashSet<string> SupportedExtensions = new(
        [
            ".md", ".markdown", ".mmd", ".mdown", ".mkd", ".mdwn", ".mdtxt",
            ".mdtext", ".rmarkdown", ".rmd", ".apib", ".qmd", ".mdx", ".txt", ".text"
        ],
        StringComparer.OrdinalIgnoreCase);

    public static bool IsSupportedDocument(string path) =>
        SupportedExtensions.Contains(Path.GetExtension(path));

    public static FolderListing ReadDirectory(string path)
    {
        var directory = new DirectoryInfo(Path.GetFullPath(path));
        var entries = directory.EnumerateFileSystemInfos()
            .Where(entry => !entry.Name.StartsWith('.') &&
                !string.Equals(entry.Name, "node_modules", StringComparison.OrdinalIgnoreCase))
            .Select(entry => new FileEntry(
                entry.Name,
                entry.FullName,
                entry is DirectoryInfo
                    ? FileEntryKind.Folder
                    : IsSupportedDocument(entry.Name)
                        ? FileEntryKind.File
                        : FileEntryKind.Other))
            .OrderBy(entry => entry.Kind == FileEntryKind.Folder ? 0 : 1)
            .ThenBy(entry => entry.Name, NaturalNameComparer.Instance)
            .ToArray();

        return new FolderListing(
            directory.FullName,
            directory.Name.Length > 0 ? directory.Name : directory.FullName,
            entries);
    }

    private sealed class NaturalNameComparer : IComparer<string>
    {
        public static NaturalNameComparer Instance { get; } = new();

        private static readonly CompareInfo Comparison =
            CultureInfo.GetCultureInfo("zh-CN").CompareInfo;

        public int Compare(string? x, string? y) =>
            Comparison.Compare(
                x ?? "",
                y ?? "",
                CompareOptions.IgnoreCase | CompareOptions.NumericOrdering);
    }
}
