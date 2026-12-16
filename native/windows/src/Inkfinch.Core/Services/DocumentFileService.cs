using System.Text;

namespace Inkfinch.Core.Services;

public sealed record OpenedDocument(string Path, string Name, string Content);

public static class DocumentFileService
{
    public static async Task<OpenedDocument> ReadAsync(
        string path,
        CancellationToken cancellationToken = default)
    {
        var content = await File.ReadAllTextAsync(path, Encoding.UTF8, cancellationToken)
            .ConfigureAwait(false);
        return new OpenedDocument(
            Path.GetFullPath(path),
            PathTools.Basename(path),
            MarkdownTools.NormalizeLoadedMarkdown(content));
    }

    public static async Task WriteAsync(
        string path,
        string content,
        CancellationToken cancellationToken = default)
    {
        var fullPath = Path.GetFullPath(path);
        var directory = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrEmpty(directory))
        {
            Directory.CreateDirectory(directory);
        }

        var temporaryPath = $"{fullPath}.inkfinch-{Guid.NewGuid():N}.tmp";
        try
        {
            await File.WriteAllTextAsync(
                temporaryPath,
                content,
                new UTF8Encoding(encoderShouldEmitUTF8Identifier: false),
                cancellationToken).ConfigureAwait(false);
            cancellationToken.ThrowIfCancellationRequested();
            File.Move(temporaryPath, fullPath, overwrite: true);
        }
        finally
        {
            if (File.Exists(temporaryPath))
            {
                File.Delete(temporaryPath);
            }
        }
    }
}
