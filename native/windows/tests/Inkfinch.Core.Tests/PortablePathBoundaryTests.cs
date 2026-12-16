using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class PortablePathBoundaryTests
{
    [Fact]
    public void WindowsDriveRootCannotBeEscaped()
    {
        Assert.Equal(
            @"C:\a.png",
            PathTools.ResolvePortablePath(
                @"C:\Users\demo\docs",
                @"..\..\..\..\..\a.png"));
        Assert.Equal(
            @"C:\x.png",
            PathTools.ResolvePortablePath(@"C:\", @"..\..\x.png"));
    }

    [Fact]
    public void UncShareRootCannotBeEscaped()
    {
        Assert.Equal(
            "//server/share/x.png",
            PathTools.ResolvePortablePath(
                "//server/share/docs",
                "../../../../x.png"));
        Assert.Equal(
            @"\\server\share\x.png",
            PathTools.ResolvePortablePath(
                @"\\server\share\docs",
                @"..\..\..\..\x.png"));
    }

    [Fact]
    public void PosixRootCannotBeEscaped()
    {
        Assert.Equal(
            "/x.png",
            PathTools.ResolvePortablePath("/a/b", "../../../../x.png"));
    }

    [Fact]
    public void RelativePathsKeepLeadingParents()
    {
        Assert.Equal(
            "../x.png",
            PathTools.ResolvePortablePath("docs/sub", "../../../x.png"));
    }
}
