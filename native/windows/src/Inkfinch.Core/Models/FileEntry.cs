namespace Inkfinch.Core.Models;

public enum FileEntryKind
{
    File,
    Folder,
    Other
}

public sealed record FileEntry(string Name, string Path, FileEntryKind Kind);
