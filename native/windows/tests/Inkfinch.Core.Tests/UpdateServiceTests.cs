using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class UpdateServiceTests
{
    [Fact]
    public void ReleaseTagsRequireNativeSuffixAndCompareNumerically()
    {
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var four));
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.10", out var ten));
        Assert.True(ReleaseTag.TryParse("v1.2.0-native.1", out var newerCore));

        Assert.True(ten.CompareTo(four) > 0);
        Assert.True(newerCore.CompareTo(ten) > 0);
        Assert.Equal("v1.0.1-native.10", ten.ToString());

        foreach (var invalid in new[]
        {
            "",
            "1.0.1-native.4",
            "v1.0-native.4",
            "v1.0.1",
            "v1.0.1-native",
            "v1.0.1-native.-1",
            "v99999999999999999999.0.1-native.4"
        })
        {
            Assert.False(ReleaseTag.TryParse(invalid, out _), invalid);
        }
    }

    [Fact]
    public async Task SelectsNewestCompatibleWindowsRelease()
    {
        var handler = new StubHandler(
            """
            [
              {
                "tag_name": "v1.0.1-native.12",
                "draft": false,
                "assets": [{
                  "name": "Inkfinch-1.0.1-native-win-x64.zip",
                  "browser_download_url": "http://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.12/Inkfinch-1.0.1-native-win-x64.zip"
                }]
              },
              {
                "tag_name": "v1.0.1-native.11",
                "draft": true,
                "assets": [{
                  "name": "Inkfinch-1.0.1-native-win-x64.zip",
                  "browser_download_url": "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.11/Inkfinch-1.0.1-native-win-x64.zip"
                }]
              },
              {
                "tag_name": "v1.0.1-native.10",
                "draft": false,
                "body": "## 更新内容\n- 支持更新提示",
                "assets": [
                  {
                    "name": "Inkfinch-1.0.1-native-macos-arm64.dmg",
                    "browser_download_url": "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.10/Inkfinch-1.0.1-native-macos-arm64.dmg"
                  },
                  {
                    "name": "Inkfinch-1.0.1-native-win-x64.zip",
                    "browser_download_url": "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.10/Inkfinch-1.0.1-native-win-x64.zip"
                  }
                ]
              },
              {
                "tag_name": "v1.0.1-native.9",
                "draft": false,
                "assets": [{
                  "name": "Inkfinch-1.0.1-native-win-x64.zip",
                  "browser_download_url": "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.9/Inkfinch-1.0.1-native-win-x64.zip"
                }]
              }
            ]
            """);
        using var client = new HttpClient(handler);
        var service = new UpdateService(client);
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));

        var update = await service.CheckAsync(current);

        Assert.NotNull(update);
        Assert.Equal("v1.0.1-native.10", update.LatestVersion.ToString());
        Assert.Equal("Inkfinch-1.0.1-native-win-x64.zip", update.AssetName);
        Assert.Contains("支持更新提示", update.Notes);
        Assert.Equal(
            "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.10/Inkfinch-1.0.1-native-win-x64.zip",
            update.DownloadUri.AbsoluteUri);
        Assert.Equal(UpdateService.ReleasesEndpoint, handler.RequestUri);
        Assert.Equal(HttpMethod.Get, handler.RequestMethod);
        Assert.Contains("application/vnd.github+json", handler.Accept);
        Assert.Equal("2022-11-28", handler.ApiVersion);
    }

    [Theory]
    [InlineData("http://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.5/Inkfinch-1.0.1-native-win-x64.zip")]
    [InlineData("https://example.com/ldcdut/inkfinch/releases/download/v1.0.1-native.5/Inkfinch-1.0.1-native-win-x64.zip")]
    [InlineData("https://github.com/other/releases/download/v1.0.1-native.5/Inkfinch-1.0.1-native-win-x64.zip")]
    [InlineData("https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.5/Inkfinch-1.0.1-native-win-x64.zip?download=1")]
    [InlineData("https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.5/Inkfinch-1.0.1-native-win-x64.zip#fragment")]
    [InlineData("https://user@github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.5/Inkfinch-1.0.1-native-win-x64.zip")]
    public async Task RejectsUnexpectedDownloadUrls(string downloadUrl)
    {
        var handler = new StubHandler(
            $$"""
            [{
              "tag_name": "v1.0.1-native.5",
              "draft": false,
              "assets": [{
                "name": "Inkfinch-1.0.1-native-win-x64.zip",
                "browser_download_url": "{{downloadUrl}}"
              }]
            }]
            """);
        using var client = new HttpClient(handler);
        var service = new UpdateService(client);
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));

        Assert.Null(await service.CheckAsync(current));
    }

    [Fact]
    public async Task ReturnsNullWhenNoNewerCompatibleReleaseExists()
    {
        var handler = new StubHandler(
            """
            [
              {
                "tag_name": "v1.0.1-native.4",
                "draft": false,
                "assets": [{
                  "name": "Inkfinch-1.0.1-native-win-x64.zip",
                  "browser_download_url": "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.4/Inkfinch-1.0.1-native-win-x64.zip"
                }]
              },
              {
                "tag_name": "v1.0.1-native.8",
                "draft": false,
                "assets": [{
                  "name": "Inkfinch-1.0.1-native-macos-arm64.dmg",
                  "browser_download_url": "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.8/Inkfinch-1.0.1-native-macos-arm64.dmg"
                }]
              }
            ]
            """);
        using var client = new HttpClient(handler);
        var service = new UpdateService(client);
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));

        Assert.Null(await service.CheckAsync(current));
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    public async Task FallsBackToAtomWhenApiIsRateLimited(HttpStatusCode apiStatus)
    {
        var handler = new SequenceHandler(
            new StubResponse(
                apiStatus,
                """{"message":"API rate limit exceeded"}""",
                "application/json"),
            new StubResponse(
                HttpStatusCode.OK,
                """
                <?xml version="1.0" encoding="UTF-8"?>
                <feed xmlns="http://www.w3.org/2005/Atom">
                  <entry>
                    <link
                      rel="alternate"
                      type="text/html"
                      href="https://github.com/ldcdut/inkfinch/releases/tag/v1.0.1-native.10" />
                    <content type="html">&lt;h2&gt;更新内容&lt;/h2&gt;
                &lt;ul&gt;
                &lt;li&gt;第一项 &amp;amp; 第二项&lt;/li&gt;
                &lt;li&gt;&lt;code&gt;Inkfinch.exe&lt;/code&gt;&amp;nbsp;可直接运行&lt;/li&gt;
                &lt;/ul&gt;</content>
                  </entry>
                  <entry>
                    <link
                      rel="alternate"
                      type="text/html"
                      href="https://github.com/ldcdut/inkfinch/releases/tag/v1.0.1-native.9" />
                    <content type="html">&lt;p&gt;旧版本&lt;/p&gt;</content>
                  </entry>
                </feed>
                """,
                "application/atom+xml"));
        using var client = new HttpClient(handler);
        var service = new UpdateService(client);
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));

        var update = await service.CheckAsync(current);

        Assert.NotNull(update);
        Assert.Equal("v1.0.1-native.10", update.LatestVersion.ToString());
        Assert.Equal("Inkfinch-1.0.1-native-win-x64.zip", update.AssetName);
        Assert.Equal(
            "https://github.com/ldcdut/inkfinch/releases/download/v1.0.1-native.10/Inkfinch-1.0.1-native-win-x64.zip",
            update.DownloadUri.AbsoluteUri);
        Assert.Contains("更新内容", update.Notes);
        Assert.Contains("• 第一项 & 第二项", update.Notes);
        Assert.Contains("• Inkfinch.exe 可直接运行", update.Notes);
        Assert.Equal(2, handler.Requests.Count);
        Assert.Equal(UpdateService.ReleasesEndpoint, handler.Requests[0].Uri);
        Assert.Equal(UpdateService.AtomReleasesEndpoint, handler.Requests[1].Uri);
        Assert.Contains("application/atom+xml", handler.Requests[1].Accept);
    }

    [Fact]
    public async Task ConstructsWindowsDownloadLinkFromAtomTag()
    {
        var handler = new SequenceHandler(
            new StubResponse(
                HttpStatusCode.Forbidden,
                """{"message":"API rate limit exceeded"}""",
                "application/json"),
            new StubResponse(
                HttpStatusCode.OK,
                """
                <?xml version="1.0" encoding="UTF-8"?>
                <feed xmlns="http://www.w3.org/2005/Atom">
                  <entry>
                    <link
                      rel="alternate"
                      href="https://example.com/ldcdut/inkfinch/releases/tag/v9.9.9-native.1" />
                  </entry>
                  <entry>
                    <link
                      rel="alternate"
                      href="https://github.com/ldcdut/inkfinch/releases/tag/v1.0.1" />
                  </entry>
                  <entry>
                    <link
                      rel="alternate"
                      href="https://github.com/ldcdut/inkfinch/releases/tag/v1.2.3-native.7" />
                    <content type="html">&lt;p&gt;新版本说明&lt;/p&gt;</content>
                  </entry>
                </feed>
                """,
                "application/atom+xml"));
        using var client = new HttpClient(handler);
        var service = new UpdateService(client);
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));

        var update = await service.CheckAsync(current);

        Assert.NotNull(update);
        Assert.Equal("Inkfinch-1.2.3-native-win-x64.zip", update.AssetName);
        Assert.Equal(
            "https://github.com/ldcdut/inkfinch/releases/download/v1.2.3-native.7/Inkfinch-1.2.3-native-win-x64.zip",
            update.DownloadUri.AbsoluteUri);
        Assert.Equal("新版本说明", update.Notes);
    }

    [Fact]
    public async Task ReportsMalformedAtomFeedAsControlledError()
    {
        var handler = new SequenceHandler(
            new StubResponse(
                HttpStatusCode.Forbidden,
                """{"message":"API rate limit exceeded"}""",
                "application/json"),
            new StubResponse(
                HttpStatusCode.OK,
                """
                <feed xmlns="http://www.w3.org/2005/Atom">
                  <entry>
                    <link href="https://github.com/ldcdut/inkfinch/releases/tag/v1.0.1-native.5" />
                </feed>
                """,
                "application/atom+xml"));
        using var client = new HttpClient(handler);
        var service = new UpdateService(client);
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));

        var exception = await Assert.ThrowsAsync<UpdateCheckException>(
            () => service.CheckAsync(current));

        Assert.Contains("Atom", exception.Message);
    }

    [Fact]
    public async Task ReportsAtomHttpFailureAfterApiRateLimit()
    {
        var handler = new SequenceHandler(
            new StubResponse(
                HttpStatusCode.TooManyRequests,
                """{"message":"API rate limit exceeded"}""",
                "application/json"),
            new StubResponse(
                HttpStatusCode.ServiceUnavailable,
                "unavailable",
                "text/plain"));
        using var client = new HttpClient(handler);
        var service = new UpdateService(client);
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));

        var exception = await Assert.ThrowsAsync<UpdateCheckException>(
            () => service.CheckAsync(current));

        Assert.Contains("Atom", exception.Message);
        Assert.Contains("HTTP 503", exception.Message);
    }

    [Fact]
    public async Task ReportsHttpAndPayloadFailuresAsControlledErrors()
    {
        Assert.True(ReleaseTag.TryParse("v1.0.1-native.4", out var current));
        using var failingClient = new HttpClient(
            new StubHandler("", HttpStatusCode.ServiceUnavailable));
        var failingService = new UpdateService(failingClient);
        var httpError = await Assert.ThrowsAsync<UpdateCheckException>(
            () => failingService.CheckAsync(current));
        Assert.Contains("HTTP 503", httpError.Message);

        using var invalidJsonClient = new HttpClient(new StubHandler("{not-json"));
        var invalidJsonService = new UpdateService(invalidJsonClient);
        await Assert.ThrowsAsync<UpdateCheckException>(
            () => invalidJsonService.CheckAsync(current));

        using var invalidRootClient = new HttpClient(new StubHandler("{}"));
        var invalidRootService = new UpdateService(invalidRootClient);
        await Assert.ThrowsAsync<UpdateCheckException>(
            () => invalidRootService.CheckAsync(current));

        using var offlineClient = new HttpClient(new ThrowingHandler());
        var offlineService = new UpdateService(offlineClient);
        var networkError = await Assert.ThrowsAsync<UpdateCheckException>(
            () => offlineService.CheckAsync(current));
        Assert.Contains("GitHub", networkError.Message);
    }

    private sealed class StubHandler(
        string responseBody,
        HttpStatusCode statusCode = HttpStatusCode.OK) : HttpMessageHandler
    {
        public Uri? RequestUri { get; private set; }
        public HttpMethod? RequestMethod { get; private set; }
        public string Accept { get; private set; } = "";
        public string ApiVersion { get; private set; } = "";

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            RequestUri = request.RequestUri;
            RequestMethod = request.Method;
            Accept = string.Join(",", request.Headers.Accept.Select(value => value.MediaType));
            ApiVersion = request.Headers.TryGetValues("X-GitHub-Api-Version", out var values)
                ? values.Single()
                : "";
            return Task.FromResult(
                new HttpResponseMessage(statusCode)
                {
                    Content = new StringContent(responseBody, Encoding.UTF8, "application/json")
                });
        }
    }

    private sealed class ThrowingHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) =>
            Task.FromException<HttpResponseMessage>(
                new HttpRequestException("offline", null, HttpStatusCode.ServiceUnavailable));
    }

    private sealed record StubResponse(
        HttpStatusCode StatusCode,
        string Body,
        string ContentType);

    private sealed record RecordedRequest(Uri? Uri, string Accept);

    private sealed class SequenceHandler(params StubResponse[] responses) : HttpMessageHandler
    {
        private readonly Queue<StubResponse> _responses = new(responses);
        public List<RecordedRequest> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            Requests.Add(
                new RecordedRequest(
                    request.RequestUri,
                    string.Join(
                        ",",
                        request.Headers.Accept.Select(value => value.MediaType))));
            if (!_responses.TryDequeue(out var response))
            {
                throw new InvalidOperationException("Unexpected extra HTTP request.");
            }

            return Task.FromResult(
                new HttpResponseMessage(response.StatusCode)
                {
                    Content = new StringContent(
                        response.Body,
                        Encoding.UTF8,
                        response.ContentType)
                });
        }
    }
}
