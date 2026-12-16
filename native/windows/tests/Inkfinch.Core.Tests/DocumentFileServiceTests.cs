using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class DocumentFileServiceTests : IDisposable
{
    private readonly string _temporaryDirectory = Path.Combine(
        Path.GetTempPath(),
        $"inkfinch-file-tests-{Guid.NewGuid():N}");

    public DocumentFileServiceTests()
    {
        Directory.CreateDirectory(_temporaryDirectory);
    }

    [Fact]
    public async Task CancellationBeforeWritePreservesExistingTarget()
    {
        var target = Path.Combine(_temporaryDirectory, "guide.md");
        await File.WriteAllTextAsync(target, "original");
        using var cancellation = new CancellationTokenSource();
        cancellation.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => DocumentFileService.WriteAsync(target, "replacement", cancellation.Token));

        Assert.Equal("original", await File.ReadAllTextAsync(target));
        Assert.Empty(Directory.GetFiles(_temporaryDirectory, "*.tmp"));
    }

    public void Dispose()
    {
        if (Directory.Exists(_temporaryDirectory))
        {
            Directory.Delete(_temporaryDirectory, recursive: true);
        }
    }
}
