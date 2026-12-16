namespace Inkfinch.Core.Models;

public sealed record FolderListing(string Path, string Name, IReadOnlyList<FileEntry> Entries);
