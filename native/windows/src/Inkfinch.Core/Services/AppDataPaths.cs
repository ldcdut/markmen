namespace Inkfinch.Core.Services;

public static class AppDataPaths
{
    public const string CurrentDirectoryName = "Inkfinch";
    public const string LegacyDirectoryName = "Markmen";

    public static string Directory { get; } = ResolveDirectory();

    public static string UnsavedAssetsDirectory { get; } =
        Path.Combine(Directory, "Unsaved Assets");

    public static bool MigrateLegacyData(string baseDirectory)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(baseDirectory);

        var currentDirectory = Path.Combine(baseDirectory, CurrentDirectoryName);
        var legacyDirectory = Path.Combine(baseDirectory, LegacyDirectoryName);
        if (System.IO.Directory.Exists(currentDirectory) ||
            !System.IO.Directory.Exists(legacyDirectory))
        {
            return false;
        }

        var stagingDirectory =
            $"{currentDirectory}.migration-{Guid.NewGuid():N}";
        try
        {
            CopyDirectory(legacyDirectory, stagingDirectory);
            System.IO.Directory.Move(stagingDirectory, currentDirectory);
            return true;
        }
        catch (Exception exception) when (
            exception is IOException or UnauthorizedAccessException)
        {
            TryDeleteDirectory(stagingDirectory);
            return false;
        }
    }

    private static string ResolveDirectory()
    {
        var baseDirectory = Environment.GetFolderPath(
            Environment.SpecialFolder.LocalApplicationData);
        MigrateLegacyData(baseDirectory);
        return Path.Combine(baseDirectory, CurrentDirectoryName);
    }

    private static void CopyDirectory(string source, string destination)
    {
        System.IO.Directory.CreateDirectory(destination);
        foreach (var file in System.IO.Directory.EnumerateFiles(source))
        {
            File.Copy(
                file,
                Path.Combine(destination, Path.GetFileName(file)),
                overwrite: false);
        }

        foreach (var directory in System.IO.Directory.EnumerateDirectories(source))
        {
            CopyDirectory(
                directory,
                Path.Combine(destination, Path.GetFileName(directory)));
        }
    }

    private static void TryDeleteDirectory(string directory)
    {
        try
        {
            if (System.IO.Directory.Exists(directory))
            {
                System.IO.Directory.Delete(directory, recursive: true);
            }
        }
        catch (Exception exception) when (
            exception is IOException or UnauthorizedAccessException)
        {
            // A failed cleanup must not prevent Inkfinch from starting.
        }
    }
}
