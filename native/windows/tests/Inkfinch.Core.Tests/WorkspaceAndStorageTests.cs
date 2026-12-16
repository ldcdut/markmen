using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class WorkspaceAndStorageTests : IDisposable
{
    private readonly string _temporaryDirectory = Path.Combine(
        Path.GetTempPath(),
        $"inkfinch-core-tests-{Guid.NewGuid():N}");

    public WorkspaceAndStorageTests()
    {
        Directory.CreateDirectory(_temporaryDirectory);
    }

    [Fact]
    public async Task SettingsRoundTripNormalizesThemeAndPreferences()
    {
        var store = new SettingsStore(Path.Combine(_temporaryDirectory, "settings.json"));
        var settings = new AppSettings
        {
            LastUpdateCheckAt = new DateTimeOffset(2026, 12, 16, 4, 30, 0, TimeSpan.Zero),
            Preferences = new Preferences
            {
                Theme = "bad",
                FontSize = 100,
                ContentWidth = 10,
                AutoCheckUpdates = false
            }
        };

        await store.SaveAsync(settings);
        var loaded = await store.LoadAsync();

        Assert.Equal(ThemeNames.Github, loaded.Preferences.Theme);
        Assert.Equal(28, loaded.Preferences.FontSize);
        Assert.Equal(520, loaded.Preferences.ContentWidth);
        Assert.False(loaded.Preferences.AutoCheckUpdates);
        Assert.Equal(settings.LastUpdateCheckAt, loaded.LastUpdateCheckAt);
    }

    [Fact]
    public async Task CorruptSettingsFallBackToDefaults()
    {
        var path = Path.Combine(_temporaryDirectory, "settings.json");
        await File.WriteAllTextAsync(path, "{not-json");
        var loaded = await new SettingsStore(path).LoadAsync();
        Assert.True(loaded.Preferences.AutoSave);
        Assert.True(loaded.Preferences.AutoCheckUpdates);
        Assert.Equal(ThemeNames.Github, loaded.Preferences.Theme);
    }

    [Fact]
    public async Task OlderSettingsEnableAutomaticUpdateChecksByDefault()
    {
        var path = Path.Combine(_temporaryDirectory, "settings.json");
        await File.WriteAllTextAsync(
            path,
            """
            {
              "preferences": {
                "theme": "Github",
                "fontSize": 16
              }
            }
            """);

        var loaded = await new SettingsStore(path).LoadAsync();

        Assert.True(loaded.Preferences.AutoCheckUpdates);
        Assert.Null(loaded.LastUpdateCheckAt);
    }

    [Fact]
    public async Task SessionRoundTripPreservesCleanActiveSelection()
    {
        var store = new SessionStore(Path.Combine(_temporaryDirectory, "session.json"));
        var workspace = new Workspace();
        var first = workspace.NewTab();
        workspace.UpdateContent(first.Id, "unsaved");
        var second = workspace.OpenTab(Path.Combine(_temporaryDirectory, "note.md"), "# Note\n");
        workspace.Activate(second.Id);

        await store.SaveAsync(
            workspace.ToSession(_temporaryDirectory, includeDirtyContent: false));
        var loaded = await store.LoadAsync();
        var restored = new Workspace();
        restored.RestoreSession(loaded);

        Assert.Equal(2, restored.Tabs.Count);
        Assert.Equal(second.Id, restored.ActiveTab?.Id);
        Assert.DoesNotContain(restored.Tabs, tab => tab.Id == first.Id);
        Assert.NotNull(restored.Tabs.FirstOrDefault(tab => tab.Id == second.Id));
    }

    [Fact]
    public async Task CorruptSessionFallsBackToAnEmptyState()
    {
        var path = Path.Combine(_temporaryDirectory, "session.json");
        await File.WriteAllTextAsync(path, "{not-json");

        var loaded = await new SessionStore(path).LoadAsync();

        Assert.Empty(loaded.Tabs);
        Assert.Null(loaded.ActiveId);
    }

    [Fact]
    public async Task SessionLoadNormalizesNullAndDuplicateEntries()
    {
        var path = Path.Combine(_temporaryDirectory, "session.json");
        await File.WriteAllTextAsync(
            path,
            """
            {
              "tabs": [
                null,
                {"id":"","path":"  ","name":null,"content":null,"savedContent":null},
                {"id":"duplicate","name":"one.md","content":"one","savedContent":"one"},
                {"id":"duplicate","name":"two.md","content":"two","savedContent":"two"}
              ],
              "activeId": "missing"
            }
            """);

        var loaded = await new SessionStore(path).LoadAsync();

        Assert.Equal(3, loaded.Tabs.Count);
        Assert.All(loaded.Tabs, tab =>
        {
            Assert.False(string.IsNullOrWhiteSpace(tab.Id));
            Assert.NotNull(tab.Name);
            Assert.NotNull(tab.Content);
            Assert.NotNull(tab.SavedContent);
        });
        Assert.Equal(3, loaded.Tabs.Select(tab => tab.Id).Distinct().Count());
        Assert.Null(loaded.Tabs[0].Path);
        Assert.Equal("未命名.md", loaded.Tabs[0].Name);
        Assert.Null(loaded.ActiveId);
    }

    [Fact]
    public void WorkspaceTracksDirtyStateAndReplacesLastClosedTab()
    {
        var workspace = new Workspace();
        var tab = workspace.ActiveTab!;
        workspace.UpdateContent(tab.Id, "# Changed");
        Assert.True(tab.IsDirty);

        workspace.MarkSaved(tab.Id, Path.Combine(_temporaryDirectory, "saved.md"), "# Changed");
        Assert.False(tab.IsDirty);
        Assert.Equal("saved.md", tab.Name);

        workspace.RemoveTab(tab.Id);
        Assert.Single(workspace.Tabs);
        Assert.Equal("welcome", workspace.ActiveTab?.Id);
    }

    [Fact]
    public async Task DocumentFilesAndImagesAreWrittenSafely()
    {
        var documentPath = Path.Combine(_temporaryDirectory, "docs", "guide.md");
        await DocumentFileService.WriteAsync(documentPath, "# Guide\r\n");
        var opened = await DocumentFileService.ReadAsync(documentPath);
        Assert.Equal("# Guide\n", opened.Content);

        var payload = Convert.ToBase64String([0x89, 0x50, 0x4E, 0x47]);
        var image = await ImageAssetService.SaveBase64Async(
            documentPath,
            "pasted image.png",
            "png",
            payload,
            Path.Combine(_temporaryDirectory, "unsaved"));
        var duplicate = await ImageAssetService.SaveBase64Async(
            documentPath,
            "pasted image.png",
            "png",
            payload,
            Path.Combine(_temporaryDirectory, "unsaved"));

        Assert.Equal("assets/pasted-image.png", image.RelativePath);
        Assert.Equal("assets/pasted-image-2.png", duplicate.RelativePath);
        Assert.True(File.Exists(image.Path));
        Assert.StartsWith("data:image/png;base64,", await ImageAssetService.ReadFileDataUrlAsync(image.Path));
    }

    [Fact]
    public void FileTreeSortsFoldersFirstAndFiltersHiddenEntries()
    {
        var folder = Path.Combine(_temporaryDirectory, "tree");
        Directory.CreateDirectory(Path.Combine(folder, "chapters"));
        Directory.CreateDirectory(Path.Combine(folder, ".git"));
        Directory.CreateDirectory(Path.Combine(folder, "node_modules"));
        File.WriteAllText(Path.Combine(folder, "guide.md"), "# Guide");
        File.WriteAllText(Path.Combine(folder, "binary.bin"), "x");

        var listing = FileTreeService.ReadDirectory(folder);

        Assert.Equal(["chapters", "binary.bin", "guide.md"], listing.Entries.Select(entry => entry.Name));
        Assert.Equal(FileEntryKind.Folder, listing.Entries[0].Kind);
        Assert.Equal(FileEntryKind.Other, listing.Entries[1].Kind);
        Assert.Equal(FileEntryKind.File, listing.Entries[2].Kind);
    }

    public void Dispose()
    {
        if (Directory.Exists(_temporaryDirectory))
        {
            Directory.Delete(_temporaryDirectory, recursive: true);
        }
    }
}
