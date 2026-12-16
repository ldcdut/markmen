using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class PathAndThemeTests
{
    private readonly CoreCases _cases = FixtureLoader.Load();

    [Fact]
    public void ThemesMatchSharedFixtures()
    {
        foreach (var testCase in _cases.Themes)
        {
            Assert.Equal(
                testCase.Expected,
                ThemeNames.Resolve(testCase.Theme, testCase.FollowSystem, testCase.SystemDark));
        }
    }

    [Fact]
    public void AssetsMatchSharedFixtures()
    {
        foreach (var testCase in _cases.Assets)
        {
            Assert.Equal(
                testCase.Expected,
                PathTools.ResolveAssetPath(testCase.DocumentPath, testCase.Src));
        }
    }

    [Fact]
    public void PortablePathsPreserveSeparatorStyle()
    {
        Assert.Equal(
            "/Users/demo/img/a.png",
            PathTools.ResolvePortablePath("/Users/demo/docs", "../img/a.png"));
        Assert.Equal(
            @"C:\Users\demo\img\a.png",
            PathTools.ResolvePortablePath(@"C:\Users\demo\docs", @"..\img\a.png"));
        Assert.Equal("/", PathTools.ParentDirectory("/a.md"));
        Assert.Equal(@"C:\", PathTools.ParentDirectory(@"C:\a.md"));
        Assert.Equal(".", PathTools.ParentDirectory("a.md"));
    }

    [Fact]
    public void WindowsDrivePathsAreNotRemoteUrls()
    {
        Assert.False(PathTools.IsRemoteOrSpecialUrl(@"C:\Users\demo"));
        Assert.True(PathTools.IsRemoteOrSpecialUrl("https://example.com/a.png"));
        Assert.True(PathTools.IsRemoteOrSpecialUrl("data:image/png;base64,AA=="));
    }
}
