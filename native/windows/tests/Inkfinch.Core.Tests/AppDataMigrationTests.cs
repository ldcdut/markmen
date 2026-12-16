using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class AppDataMigrationTests : IDisposable
{
    private readonly string _temporaryDirectory = Path.Combine(
        Path.GetTempPath(),
        $"inkfinch-migration-tests-{Guid.NewGuid():N}");

    public AppDataMigrationTests()
    {
        Directory.CreateDirectory(_temporaryDirectory);
    }

    [Fact]
    public void CopiesLegacyDataWithoutDeletingTheOriginal()
    {
        var legacy = Path.Combine(_temporaryDirectory, AppDataPaths.LegacyDirectoryName);
        var legacyAssets = Path.Combine(legacy, "Unsaved Assets");
        Directory.CreateDirectory(legacyAssets);
        File.WriteAllText(Path.Combine(legacy, "settings.json"), """{"theme":"night"}""");
        File.WriteAllText(Path.Combine(legacy, "session.json"), """{"tabs":[]}""");
        File.WriteAllText(Path.Combine(legacyAssets, "clip.png"), "image-data");

        var migrated = AppDataPaths.MigrateLegacyData(_temporaryDirectory);

        var current = Path.Combine(_temporaryDirectory, AppDataPaths.CurrentDirectoryName);
        Assert.True(migrated);
        Assert.Equal(
            """{"theme":"night"}""",
            File.ReadAllText(Path.Combine(current, "settings.json")));
        Assert.Equal(
            """{"tabs":[]}""",
            File.ReadAllText(Path.Combine(current, "session.json")));
        Assert.Equal(
            "image-data",
            File.ReadAllText(Path.Combine(current, "Unsaved Assets", "clip.png")));
        Assert.True(File.Exists(Path.Combine(legacy, "settings.json")));
        Assert.True(File.Exists(Path.Combine(legacyAssets, "clip.png")));
    }

    [Fact]
    public void DoesNotOverwriteAnExistingInkfinchDirectory()
    {
        var legacy = Path.Combine(_temporaryDirectory, AppDataPaths.LegacyDirectoryName);
        var current = Path.Combine(_temporaryDirectory, AppDataPaths.CurrentDirectoryName);
        Directory.CreateDirectory(legacy);
        Directory.CreateDirectory(current);
        File.WriteAllText(Path.Combine(legacy, "settings.json"), "legacy");
        File.WriteAllText(Path.Combine(current, "settings.json"), "current");

        var migrated = AppDataPaths.MigrateLegacyData(_temporaryDirectory);

        Assert.False(migrated);
        Assert.Equal(
            "current",
            File.ReadAllText(Path.Combine(current, "settings.json")));
    }

    [Fact]
    public void DoesNothingWhenLegacyDataIsMissing()
    {
        Assert.False(AppDataPaths.MigrateLegacyData(_temporaryDirectory));
        Assert.False(
            Directory.Exists(
                Path.Combine(_temporaryDirectory, AppDataPaths.CurrentDirectoryName)));
    }

    public void Dispose()
    {
        if (Directory.Exists(_temporaryDirectory))
        {
            Directory.Delete(_temporaryDirectory, recursive: true);
        }
    }
}
