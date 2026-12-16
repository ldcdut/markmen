namespace Inkfinch.Core.Models;

public sealed record AvailableUpdate(
    ReleaseTag CurrentVersion,
    ReleaseTag LatestVersion,
    string AssetName,
    string Notes,
    Uri DownloadUri);
