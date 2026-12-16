using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class WindowPlacementTests
{
    private static readonly ScreenBounds Primary = new(0, 0, 1920, 1080);

    [Fact]
    public void MissingBoundsUseCenteredDefaultSize()
    {
        var placement = WindowPlacement.Fit(null, [Primary]);

        Assert.Equal(1180, placement.Width);
        Assert.Equal(800, placement.Height);
        Assert.Equal(370, placement.X);
        Assert.Equal(140, placement.Y);
    }

    [Fact]
    public void OffscreenBoundsRecenterOnPrimaryDisplay()
    {
        var placement = WindowPlacement.Fit(
            new WindowBounds { X = 5000, Y = 5000, Width = 800, Height = 600 },
            [Primary]);

        Assert.Equal(800, placement.Width);
        Assert.Equal(600, placement.Height);
        Assert.Equal(560, placement.X);
        Assert.Equal(240, placement.Y);
    }

    [Fact]
    public void OversizedBoundsClampToDisplay()
    {
        var placement = WindowPlacement.Fit(
            new WindowBounds { X = -100, Y = -100, Width = 2500, Height = 1500 },
            [Primary]);

        Assert.Equal(1920, placement.Width);
        Assert.Equal(1080, placement.Height);
        Assert.Equal(0, placement.X);
        Assert.Equal(0, placement.Y);
    }

    [Fact]
    public void NegativeSecondaryDisplayBoundsArePreserved()
    {
        var secondary = new ScreenBounds(-1280, 0, 1280, 1024);
        var placement = WindowPlacement.Fit(
            new WindowBounds { X = -1000, Y = 100, Width = 800, Height = 600 },
            [Primary, secondary]);

        Assert.Equal(-1000, placement.X);
        Assert.Equal(100, placement.Y);
        Assert.Equal(800, placement.Width);
        Assert.Equal(600, placement.Height);
    }

    [Fact]
    public void SmallBoundsClampToMinimumSize()
    {
        var placement = WindowPlacement.Fit(
            new WindowBounds { X = 200, Y = 150, Width = 300, Height = 200 },
            [Primary]);

        Assert.Equal(720, placement.Width);
        Assert.Equal(480, placement.Height);
        Assert.Equal(200, placement.X);
        Assert.Equal(150, placement.Y);
    }

    [Fact]
    public void NoDisplaysReturnSafeDefaultBounds()
    {
        var placement = WindowPlacement.Fit(
            new WindowBounds { X = 100, Y = 100, Width = 900, Height = 700 },
            []);

        Assert.Equal(1180, placement.Width);
        Assert.Equal(800, placement.Height);
        Assert.Equal(0, placement.X);
        Assert.Equal(0, placement.Y);
    }
}
