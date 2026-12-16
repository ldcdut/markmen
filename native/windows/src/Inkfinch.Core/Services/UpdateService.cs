using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using Inkfinch.Core.Models;

namespace Inkfinch.Core.Services;

public sealed partial class UpdateService
{
    public static Uri ReleasesEndpoint { get; } = new(
        "https://api.github.com/repos/ldcdut/inkfinch/releases?per_page=30");

    public static Uri AtomReleasesEndpoint { get; } = new(
        "https://github.com/ldcdut/inkfinch/releases.atom");

    private const string AtomNamespace = "http://www.w3.org/2005/Atom";
    private const string WindowsAssetSuffix = "-native-win-x64.zip";
    private const string DownloadPathPrefix = "/ldcdut/inkfinch/releases/download/";
    private const string AtomReleasePathPrefix = "/ldcdut/inkfinch/releases/tag/";
    private const int MaxNotesLength = 4000;
    private static readonly HttpClient SharedClient = CreateSharedClient();
    private readonly HttpClient _client;

    public UpdateService(HttpClient? client = null)
    {
        _client = client ?? SharedClient;
    }

    public async Task<AvailableUpdate?> CheckAsync(
        ReleaseTag currentVersion,
        CancellationToken cancellationToken = default)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, ReleasesEndpoint);
            request.Headers.Accept.Add(
                new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
            request.Headers.TryAddWithoutValidation(
                "X-GitHub-Api-Version",
                "2022-11-28");
            using var response = await _client.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
            if (response.StatusCode is
                HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests)
            {
                response.Dispose();
                return await CheckAtomAsync(currentVersion, cancellationToken);
            }

            if (!response.IsSuccessStatusCode)
            {
                throw new UpdateCheckException(
                    $"GitHub 返回了 HTTP {(int)response.StatusCode}。");
            }

            await using var stream = await response.Content.ReadAsStreamAsync(
                cancellationToken);
            using var document = await JsonDocument.ParseAsync(
                stream,
                cancellationToken: cancellationToken);
            return SelectLatestUpdate(document.RootElement, currentVersion);
        }
        catch (UpdateCheckException)
        {
            throw;
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception) when (
            exception is HttpRequestException
                or TaskCanceledException
                or JsonException
                or IOException
                or InvalidOperationException)
        {
            throw new UpdateCheckException(
                "无法连接到 GitHub，请检查网络连接后重试。",
                exception);
        }
    }

    private async Task<AvailableUpdate?> CheckAtomAsync(
        ReleaseTag currentVersion,
        CancellationToken cancellationToken)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, AtomReleasesEndpoint);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/atom+xml"));
            using var response = await _client.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                throw new UpdateCheckException(
                    $"GitHub Releases Atom 备用更新源返回了 HTTP {(int)response.StatusCode}。");
            }

            await using var stream = await response.Content.ReadAsStreamAsync(
                cancellationToken);
            var settings = new XmlReaderSettings
            {
                Async = true,
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersInDocument = 2_000_000
            };
            using var reader = XmlReader.Create(stream, settings);
            var document = await XDocument.LoadAsync(
                reader,
                LoadOptions.None,
                cancellationToken);
            return SelectLatestAtomUpdate(document, currentVersion);
        }
        catch (UpdateCheckException)
        {
            throw;
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (XmlException exception)
        {
            throw new UpdateCheckException(
                "GitHub Releases Atom 备用更新源格式不正确。",
                exception);
        }
        catch (Exception exception) when (
            exception is HttpRequestException
                or TaskCanceledException
                or IOException
                or InvalidOperationException)
        {
            throw new UpdateCheckException(
                "GitHub Releases Atom 备用更新源暂时不可用，请稍后重试。",
                exception);
        }
    }

    private static AvailableUpdate? SelectLatestUpdate(
        JsonElement root,
        ReleaseTag currentVersion)
    {
        if (root.ValueKind != JsonValueKind.Array)
        {
            throw new UpdateCheckException("GitHub 返回的发布列表格式不正确。");
        }

        ReleaseTag? latestVersion = null;
        string? latestAssetName = null;
        string latestNotes = "";
        Uri? latestDownloadUri = null;
        foreach (var release in root.EnumerateArray())
        {
            if (release.ValueKind != JsonValueKind.Object ||
                !TryGetBoolean(release, "draft", out var draft) ||
                draft ||
                !TryGetString(release, "tag_name", out var tagName) ||
                !ReleaseTag.TryParse(tagName, out var releaseVersion))
            {
                continue;
            }

            if (!TryFindWindowsAsset(release, out var assetName, out var downloadUri))
            {
                continue;
            }

            if (latestVersion is null || releaseVersion.CompareTo(latestVersion.Value) > 0)
            {
                latestVersion = releaseVersion;
                latestAssetName = assetName;
                latestNotes = GetOptionalString(release, "body");
                latestDownloadUri = downloadUri;
            }
        }

        if (latestVersion is null ||
            latestAssetName is null ||
            latestDownloadUri is null ||
            latestVersion.Value.CompareTo(currentVersion) <= 0)
        {
            return null;
        }

        return new AvailableUpdate(
            currentVersion,
            latestVersion.Value,
            latestAssetName,
            latestNotes,
            latestDownloadUri);
    }

    private static AvailableUpdate? SelectLatestAtomUpdate(
        XDocument document,
        ReleaseTag currentVersion)
    {
        XNamespace atomNamespace = AtomNamespace;
        var root = document.Root;
        if (root is null || root.Name != atomNamespace + "feed")
        {
            throw new UpdateCheckException(
                "GitHub Releases Atom 备用更新源格式不正确。");
        }

        ReleaseTag? latestVersion = null;
        string? latestTag = null;
        string? latestAssetName = null;
        string latestNotes = "";
        Uri? latestDownloadUri = null;
        foreach (var entry in root.Elements(atomNamespace + "entry"))
        {
            if (!TryGetAtomReleaseTag(entry, atomNamespace, out var tagName) ||
                !ReleaseTag.TryParse(tagName, out var releaseVersion) ||
                !string.Equals(
                    tagName,
                    releaseVersion.ToString(),
                    StringComparison.Ordinal))
            {
                continue;
            }

            if (latestVersion is not null &&
                releaseVersion.CompareTo(latestVersion.Value) <= 0)
            {
                continue;
            }

            var assetName =
                $"Inkfinch-{releaseVersion.Major}.{releaseVersion.Minor}.{releaseVersion.Patch}"
                + WindowsAssetSuffix;
            var downloadUrl =
                $"https://github.com/ldcdut/inkfinch/releases/download/"
                + $"{tagName}/{assetName}";
            if (!TryCreateAllowedDownloadUri(downloadUrl, out var downloadUri) ||
                !string.Equals(
                    downloadUri.AbsolutePath,
                    $"{DownloadPathPrefix}{tagName}/{assetName}",
                    StringComparison.Ordinal) ||
                !IsWindowsAssetName(assetName))
            {
                continue;
            }

            latestVersion = releaseVersion;
            latestTag = tagName;
            latestAssetName = assetName;
            latestNotes = ExtractAtomNotes(entry, atomNamespace);
            latestDownloadUri = downloadUri;
        }

        if (latestVersion is null ||
            latestTag is null ||
            latestAssetName is null ||
            latestDownloadUri is null ||
            latestVersion.Value.CompareTo(currentVersion) <= 0)
        {
            return null;
        }

        return new AvailableUpdate(
            currentVersion,
            latestVersion.Value,
            latestAssetName,
            latestNotes,
            latestDownloadUri);
    }

    private static bool TryGetAtomReleaseTag(
        XElement entry,
        XNamespace atomNamespace,
        out string tagName)
    {
        foreach (var link in entry.Elements(atomNamespace + "link"))
        {
            if (!string.Equals(
                    (string?)link.Attribute("rel"),
                    "alternate",
                    StringComparison.OrdinalIgnoreCase) ||
                link.Attribute("href") is not { Value: { } href } ||
                !TryParseAtomReleaseLink(href, out tagName))
            {
                continue;
            }

            return true;
        }

        tagName = "";
        return false;
    }

    private static bool TryParseAtomReleaseLink(string value, out string tagName)
    {
        tagName = "";
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(uri.Host, "github.com", StringComparison.OrdinalIgnoreCase) ||
            !string.IsNullOrEmpty(uri.UserInfo) ||
            !uri.IsDefaultPort ||
            !string.IsNullOrEmpty(uri.Query) ||
            !string.IsNullOrEmpty(uri.Fragment) ||
            !uri.AbsolutePath.StartsWith(AtomReleasePathPrefix, StringComparison.Ordinal))
        {
            return false;
        }

        var remainder = uri.AbsolutePath[AtomReleasePathPrefix.Length..];
        if (remainder.Length == 0 || remainder.Contains('/'))
        {
            return false;
        }

        var decoded = Uri.UnescapeDataString(remainder);
        if (decoded.Length == 0 ||
            decoded.Contains('/') ||
            !string.Equals(
                Uri.EscapeDataString(decoded),
                remainder,
                StringComparison.Ordinal))
        {
            return false;
        }

        tagName = decoded;
        return true;
    }

    private static string ExtractAtomNotes(
        XElement entry,
        XNamespace atomNamespace)
    {
        var content = entry.Element(atomNamespace + "content");
        if (content is null)
        {
            return "";
        }

        var contentType = (string?)content.Attribute("type");
        if (string.Equals(contentType, "xhtml", StringComparison.OrdinalIgnoreCase))
        {
            var builder = new StringBuilder();
            foreach (var node in content.Nodes())
            {
                AppendHtmlNode(node, builder);
            }

            return LimitNotes(NormalizeRenderedLines(builder.ToString()));
        }

        return CleanHtmlFragment(content.Value);
    }

    private static string CleanHtmlFragment(string html)
    {
        if (string.IsNullOrWhiteSpace(html))
        {
            return "";
        }

        var normalized = HtmlNamedEntityPattern().Replace(
            html,
            static match =>
            {
                var decoded = WebUtility.HtmlDecode(match.Value);
                return string.Equals(decoded, match.Value, StringComparison.Ordinal)
                    ? $"&amp;{match.Value[1..]}"
                    : decoded;
            });
        normalized = HtmlVoidElementPattern().Replace(
            normalized,
            static match =>
            {
                var attributes = match.Groups["attributes"].Value.TrimEnd();
                if (attributes.EndsWith('/'))
                {
                    attributes = attributes[..^1].TrimEnd();
                }

                return $"<{match.Groups["name"].Value}{attributes} />";
            });

        try
        {
            var root = XDocument.Parse(
                $"<root>{normalized}</root>",
                LoadOptions.PreserveWhitespace).Root;
            if (root is null)
            {
                return "";
            }

            var builder = new StringBuilder();
            foreach (var node in root.Nodes())
            {
                AppendHtmlNode(node, builder);
            }

            return LimitNotes(NormalizeRenderedLines(builder.ToString()));
        }
        catch (XmlException)
        {
            return "";
        }
    }

    private static void AppendHtmlNode(XNode node, StringBuilder output)
    {
        if (node is XText text)
        {
            if (string.IsNullOrWhiteSpace(text.Value))
            {
                return;
            }

            foreach (var character in text.Value)
            {
                if (char.IsWhiteSpace(character))
                {
                    if (output.Length > 0 &&
                        output[^1] is not (' ' or '\n'))
                    {
                        output.Append(' ');
                    }
                }
                else
                {
                    output.Append(character);
                }
            }

            return;
        }

        if (node is not XElement element)
        {
            return;
        }

        var name = element.Name.LocalName.ToLowerInvariant();
        if (name is "script" or "style")
        {
            return;
        }

        if (name == "br")
        {
            EnsureNewLine(output);
            return;
        }

        if (name == "li")
        {
            EnsureNewLine(output);
            output.Append("• ");
            AppendHtmlChildren(element, output);
            EnsureNewLine(output);
            return;
        }

        var isBlock = name is
            "article" or "blockquote" or "details" or "div" or "dl" or "dt" or "dd"
            or "figcaption" or "figure" or "footer" or "h1" or "h2" or "h3" or "h4"
            or "h5" or "h6" or "header" or "main" or "nav" or "ol" or "p" or "pre"
            or "section" or "summary" or "table" or "tr" or "ul";
        if (isBlock)
        {
            EnsureNewLine(output);
        }

        AppendHtmlChildren(element, output);
        if (isBlock)
        {
            EnsureNewLine(output);
        }
    }

    private static void AppendHtmlChildren(XElement element, StringBuilder output)
    {
        foreach (var child in element.Nodes())
        {
            AppendHtmlNode(child, output);
        }
    }

    private static void EnsureNewLine(StringBuilder output)
    {
        if (output.Length > 0 && output[^1] != '\n')
        {
            output.Append('\n');
        }
    }

    private static string NormalizeRenderedLines(string value)
    {
        var lines = new List<string>();
        foreach (var rawLine in value.Split('\n'))
        {
            var builder = new StringBuilder();
            var pendingSpace = false;
            foreach (var character in rawLine)
            {
                if (char.IsWhiteSpace(character))
                {
                    pendingSpace = builder.Length > 0;
                    continue;
                }

                if (pendingSpace && builder.Length > 0)
                {
                    builder.Append(' ');
                }

                builder.Append(character);
                pendingSpace = false;
            }

            if (builder.Length > 0)
            {
                lines.Add(builder.ToString());
            }
        }

        return string.Join("\n", lines);
    }

    private static string LimitNotes(string value) =>
        value.Length > MaxNotesLength
            ? value[..MaxNotesLength].TrimEnd() + "…"
            : value;

    private static bool TryFindWindowsAsset(
        JsonElement release,
        out string assetName,
        out Uri downloadUri)
    {
        assetName = "";
        downloadUri = null!;
        if (!TryGetProperty(release, "assets", out var assets) ||
            assets.ValueKind != JsonValueKind.Array)
        {
            return false;
        }

        foreach (var asset in assets.EnumerateArray())
        {
            if (asset.ValueKind != JsonValueKind.Object ||
                !TryGetString(asset, "name", out var name) ||
                !IsWindowsAssetName(name) ||
                !TryGetString(asset, "browser_download_url", out var rawUrl) ||
                !TryCreateAllowedDownloadUri(rawUrl, out var uri))
            {
                continue;
            }

            assetName = name;
            downloadUri = uri;
            return true;
        }

        return false;
    }

    private static bool IsWindowsAssetName(string name) =>
        name.StartsWith("Inkfinch-", StringComparison.OrdinalIgnoreCase) &&
        name.EndsWith(WindowsAssetSuffix, StringComparison.OrdinalIgnoreCase) &&
        name.Length > "Inkfinch-".Length + WindowsAssetSuffix.Length;

    private static bool TryCreateAllowedDownloadUri(string value, out Uri uri)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var parsed) ||
            !string.Equals(parsed.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(parsed.Host, "github.com", StringComparison.OrdinalIgnoreCase) ||
            !string.IsNullOrEmpty(parsed.UserInfo) ||
            !parsed.IsDefaultPort ||
            !string.IsNullOrEmpty(parsed.Query) ||
            !string.IsNullOrEmpty(parsed.Fragment) ||
            !parsed.AbsolutePath.StartsWith(DownloadPathPrefix, StringComparison.Ordinal))
        {
            uri = null!;
            return false;
        }

        uri = parsed;
        return true;
    }

    private static bool TryGetString(JsonElement element, string name, out string value)
    {
        if (TryGetProperty(element, name, out var property) &&
            property.ValueKind == JsonValueKind.String &&
            property.GetString() is { Length: > 0 } parsed)
        {
            value = parsed;
            return true;
        }

        value = "";
        return false;
    }

    private static bool TryGetBoolean(JsonElement element, string name, out bool value)
    {
        if (TryGetProperty(element, name, out var property) &&
            property.ValueKind is JsonValueKind.True or JsonValueKind.False)
        {
            value = property.GetBoolean();
            return true;
        }

        value = false;
        return false;
    }

    private static string GetOptionalString(JsonElement element, string name) =>
        TryGetProperty(element, name, out var property) &&
        property.ValueKind == JsonValueKind.String
            ? property.GetString() ?? ""
            : "";

    private static bool TryGetProperty(
        JsonElement element,
        string name,
        out JsonElement property) =>
        element.TryGetProperty(name, out property);

    private static HttpClient CreateSharedClient()
    {
        var client = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(12)
        };
        client.DefaultRequestHeaders.UserAgent.ParseAdd(
            "Inkfinch/1.1.0 (+https://github.com/ldcdut/inkfinch)");
        return client;
    }

    [GeneratedRegex(
        @"&(?!(?:lt|gt|amp|quot|apos);)[A-Za-z][A-Za-z0-9]+;",
        RegexOptions.CultureInvariant)]
    private static partial Regex HtmlNamedEntityPattern();

    [GeneratedRegex(
        @"<(?<name>area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)(?<attributes>\s[^<>]*?)?\s*/?>",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex HtmlVoidElementPattern();
}

public sealed class UpdateCheckException : Exception
{
    public UpdateCheckException(string message)
        : base(message)
    {
    }

    public UpdateCheckException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
