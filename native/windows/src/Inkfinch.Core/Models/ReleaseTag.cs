using System.Globalization;
using System.Text.RegularExpressions;

namespace Inkfinch.Core.Models;

public readonly partial record struct ReleaseTag(
    int Major,
    int Minor,
    int Patch,
    int NativeBuild) : IComparable<ReleaseTag>
{
    public static bool TryParse(string? value, out ReleaseTag tag)
    {
        tag = default;
        if (string.IsNullOrWhiteSpace(value))
        {
            return false;
        }

        var match = TagPattern().Match(value.Trim());
        if (!match.Success ||
            !int.TryParse(
                match.Groups["major"].Value,
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var major) ||
            !int.TryParse(
                match.Groups["minor"].Value,
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var minor) ||
            !int.TryParse(
                match.Groups["patch"].Value,
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var patch) ||
            !int.TryParse(
                match.Groups["native"].Value,
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var nativeBuild))
        {
            return false;
        }

        tag = new ReleaseTag(major, minor, patch, nativeBuild);
        return true;
    }

    public int CompareTo(ReleaseTag other)
    {
        var core = Major.CompareTo(other.Major);
        if (core != 0)
        {
            return core;
        }

        core = Minor.CompareTo(other.Minor);
        if (core != 0)
        {
            return core;
        }

        core = Patch.CompareTo(other.Patch);
        return core != 0 ? core : NativeBuild.CompareTo(other.NativeBuild);
    }

    public override string ToString() =>
        $"v{Major}.{Minor}.{Patch}-native.{NativeBuild}";

    public static bool operator <(ReleaseTag left, ReleaseTag right) =>
        left.CompareTo(right) < 0;

    public static bool operator <=(ReleaseTag left, ReleaseTag right) =>
        left.CompareTo(right) <= 0;

    public static bool operator >(ReleaseTag left, ReleaseTag right) =>
        left.CompareTo(right) > 0;

    public static bool operator >=(ReleaseTag left, ReleaseTag right) =>
        left.CompareTo(right) >= 0;

    [GeneratedRegex(
        @"^v(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)-native\.(?<native>\d+)$",
        RegexOptions.CultureInvariant)]
    private static partial Regex TagPattern();
}
