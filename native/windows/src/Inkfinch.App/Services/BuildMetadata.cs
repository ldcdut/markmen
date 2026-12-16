using System.Reflection;
using Inkfinch.Core.Models;

namespace Inkfinch.App.Services;

internal static class BuildMetadata
{
    private const string DefaultReleaseTag = "v1.1.0-native.1";

    public static string CurrentReleaseTag { get; } = ResolveReleaseTag();

    private static string ResolveReleaseTag()
    {
        var metadata = typeof(BuildMetadata).Assembly
            .GetCustomAttributes<AssemblyMetadataAttribute>()
            .FirstOrDefault(
                attribute => string.Equals(
                    attribute.Key,
                    "InkfinchReleaseTag",
                    StringComparison.Ordinal));
        return metadata?.Value is { } value &&
               ReleaseTag.TryParse(value, out _)
            ? value
            : DefaultReleaseTag;
    }
}
