using Inkfinch.Core.Models;

namespace Inkfinch.Core.Services;

public static class WindowPlacement
{
    public const int MinimumWidth = 720;
    public const int MinimumHeight = 480;
    public const int DefaultWidth = 1180;
    public const int DefaultHeight = 800;
    private const int MinimumVisibleWidth = 80;
    private const int MinimumVisibleHeight = 48;

    public static WindowBounds Fit(
        WindowBounds? requested,
        IReadOnlyList<ScreenBounds> screens)
    {
        var validScreens = screens?
            .Where(screen => screen.Width > 0 && screen.Height > 0)
            .ToList() ?? [];
        if (validScreens.Count == 0)
        {
            return new WindowBounds
            {
                Width = DefaultWidth,
                Height = DefaultHeight
            };
        }

        var primary = validScreens[0];
        var selected = primary;
        var hasSavedBounds = requested is { Width: > 0, Height: > 0 };
        var intersectsScreen = false;

        if (hasSavedBounds)
        {
            long bestArea = 0;
            foreach (var screen in validScreens)
            {
                var intersectionWidth = Math.Min(
                    (long)requested!.X + requested.Width,
                    (long)screen.X + screen.Width) - Math.Max(requested.X, screen.X);
                var intersectionHeight = Math.Min(
                    (long)requested.Y + requested.Height,
                    (long)screen.Y + screen.Height) - Math.Max(requested.Y, screen.Y);
                if (intersectionWidth < MinimumVisibleWidth ||
                    intersectionHeight < MinimumVisibleHeight)
                {
                    continue;
                }

                var area = intersectionWidth * intersectionHeight;
                if (area > bestArea)
                {
                    bestArea = area;
                    selected = screen;
                    intersectsScreen = true;
                }
            }
        }

        var maximumWidth = Math.Max(1, selected.Width);
        var maximumHeight = Math.Max(1, selected.Height);
        var minimumWidth = Math.Min(MinimumWidth, maximumWidth);
        var minimumHeight = Math.Min(MinimumHeight, maximumHeight);
        var desiredWidth = hasSavedBounds ? requested!.Width : DefaultWidth;
        var desiredHeight = hasSavedBounds ? requested!.Height : DefaultHeight;
        var width = Math.Clamp(desiredWidth, minimumWidth, maximumWidth);
        var height = Math.Clamp(desiredHeight, minimumHeight, maximumHeight);

        var x = intersectsScreen
            ? Math.Clamp(
                requested!.X,
                selected.X,
                selected.X + selected.Width - width)
            : selected.X + (selected.Width - width) / 2;
        var y = intersectsScreen
            ? Math.Clamp(
                requested!.Y,
                selected.Y,
                selected.Y + selected.Height - height)
            : selected.Y + (selected.Height - height) / 2;

        return new WindowBounds
        {
            Width = width,
            Height = height,
            X = x,
            Y = y
        };
    }
}
