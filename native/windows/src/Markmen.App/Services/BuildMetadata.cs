using System.Reflection;
using Markmen.Core.Models;

namespace Markmen.App.Services;

internal static class BuildMetadata
{
    private const string DefaultReleaseTag = "v1.0.1-native.5";

    public static string CurrentReleaseTag { get; } = ResolveReleaseTag();

    private static string ResolveReleaseTag()
    {
        var metadata = typeof(BuildMetadata).Assembly
            .GetCustomAttributes<AssemblyMetadataAttribute>()
            .FirstOrDefault(
                attribute => string.Equals(
                    attribute.Key,
                    "MarkmenReleaseTag",
                    StringComparison.Ordinal));
        return metadata?.Value is { } value &&
               ReleaseTag.TryParse(value, out _)
            ? value
            : DefaultReleaseTag;
    }
}
