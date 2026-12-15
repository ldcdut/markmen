namespace Markmen.Core.Services;

public static class AppDataPaths
{
    public static string Directory { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Markmen");

    public static string UnsavedAssetsDirectory { get; } = Path.Combine(Directory, "Unsaved Assets");
}
