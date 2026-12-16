using System.Text.RegularExpressions;

namespace Inkfinch.Core.Services;

public sealed record SavedImage(string Path, string RelativePath);

public static partial class ImageAssetService
{
    private static readonly HashSet<string> AllowedExtensions = new(
        [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".bmp", ".ico"],
        StringComparer.OrdinalIgnoreCase);

    private static readonly Regex SafeNamePattern = new(
        @"[^a-zA-Z0-9._-]+",
        RegexOptions.CultureInvariant);

    public static bool IsAllowedExtension(string extension)
    {
        var normalized = extension.StartsWith('.') ? extension : $".{extension}";
        return AllowedExtensions.Contains(normalized);
    }

    public static bool IsAllowedImage(string path) => IsAllowedExtension(Path.GetExtension(path));

    public static string MimeTypeFor(string path) =>
        Path.GetExtension(path).ToLowerInvariant() switch
        {
            ".svg" => "image/svg+xml",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".gif" => "image/gif",
            ".webp" => "image/webp",
            ".avif" => "image/avif",
            ".bmp" => "image/bmp",
            ".ico" => "image/x-icon",
            _ => "image/png"
        };

    public static async Task<SavedImage> SaveBase64Async(
        string? documentPath,
        string name,
        string extension,
        string base64,
        string unsavedAssetsDirectory,
        CancellationToken cancellationToken = default)
    {
        var normalizedExtension = extension.Trim().TrimStart('.').ToLowerInvariant();
        if (!IsAllowedExtension(normalizedExtension))
        {
            throw new ArgumentException($"Unsupported image extension: {extension}", nameof(extension));
        }

        var rawName = Path.GetFileNameWithoutExtension(name);
        var safeName = SafeNamePattern.Replace(rawName, "-").Trim('-', '.');
        if (safeName.Length == 0)
        {
            safeName = $"image-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
        }

        var hasDocumentPath = !string.IsNullOrWhiteSpace(documentPath);
        var targetDirectory = hasDocumentPath
            ? Path.Combine(Path.GetDirectoryName(documentPath!)!, "assets")
            : unsavedAssetsDirectory;
        Directory.CreateDirectory(targetDirectory);

        var fileName = await FindAvailableNameAsync(
            targetDirectory,
            safeName,
            normalizedExtension,
            cancellationToken).ConfigureAwait(false);
        var fullPath = Path.Combine(targetDirectory, fileName);
        var bytes = ConvertBase64(base64);
        var temporaryPath = $"{fullPath}.{Guid.NewGuid():N}.tmp";
        try
        {
            await File.WriteAllBytesAsync(temporaryPath, bytes, cancellationToken).ConfigureAwait(false);
            File.Move(temporaryPath, fullPath);
        }
        finally
        {
            if (File.Exists(temporaryPath))
            {
                File.Delete(temporaryPath);
            }
        }

        return new SavedImage(
            fullPath,
            hasDocumentPath ? $"assets/{fileName}" : fullPath);
    }

    public static async Task<string> ReadFileDataUrlAsync(
        string path,
        CancellationToken cancellationToken = default)
    {
        if (!IsAllowedImage(path))
        {
            throw new ArgumentException("The selected file is not a supported image.", nameof(path));
        }

        var bytes = await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false);
        return $"data:{MimeTypeFor(path)};base64,{Convert.ToBase64String(bytes)}";
    }

    private static byte[] ConvertBase64(string value)
    {
        var commaIndex = value.IndexOf(',');
        var payload = commaIndex >= 0 && value.StartsWith("data:", StringComparison.OrdinalIgnoreCase)
            ? value[(commaIndex + 1)..]
            : value;
        try
        {
            return Convert.FromBase64String(payload);
        }
        catch (FormatException exception)
        {
            throw new ArgumentException("Image data is not valid base64.", nameof(value), exception);
        }
    }

    private static async Task<string> FindAvailableNameAsync(
        string directory,
        string baseName,
        string extension,
        CancellationToken cancellationToken)
    {
        for (var suffix = 1; suffix < int.MaxValue; suffix++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var fileName = suffix == 1 ? $"{baseName}.{extension}" : $"{baseName}-{suffix}.{extension}";
            if (!File.Exists(Path.Combine(directory, fileName)))
            {
                return fileName;
            }

            await Task.Yield();
        }

        throw new IOException("Unable to allocate a unique image file name.");
    }
}
