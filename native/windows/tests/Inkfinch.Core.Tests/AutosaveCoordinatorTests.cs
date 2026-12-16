using System.Collections.Concurrent;
using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class AutosaveCoordinatorTests
{
    [Fact]
    public async Task RapidSchedulesCoalesceToLatestContent()
    {
        var writes = new ConcurrentQueue<long>();
        var saved = new TaskCompletionSource<(long Version, string Content)>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        await using var coordinator = new AutosaveCoordinator(
            (_, version, _, _, _) =>
            {
                writes.Enqueue(version);
                return Task.CompletedTask;
            },
            TimeSpan.FromMilliseconds(100),
            (_, version, _, content) => saved.TrySetResult((version, content)));

        coordinator.Schedule("tab", 1, "note.md", "one");
        coordinator.Schedule("tab", 2, "note.md", "two");
        coordinator.Schedule("tab", 3, "note.md", "three");

        var result = await saved.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Equal(3, result.Version);
        Assert.Equal("three", result.Content);
        Assert.Equal([3L], writes.ToArray());
    }

    [Fact]
    public async Task CancelStopsPendingSave()
    {
        var writeCount = 0;
        await using var coordinator = new AutosaveCoordinator(
            (_, _, _, _, _) =>
            {
                Interlocked.Increment(ref writeCount);
                return Task.CompletedTask;
            },
            TimeSpan.FromSeconds(10));
        coordinator.Schedule("tab", 1, "note.md", "draft");

        await coordinator.CancelAsync("tab");

        Assert.Equal(0, Volatile.Read(ref writeCount));
        Assert.False(coordinator.IsPending("tab"));
    }

    [Fact]
    public async Task CancelAwaitsInFlightWriterBeforeCompleting()
    {
        var started = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var writerFinished = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        await using var coordinator = new AutosaveCoordinator(
            async (_, _, _, _, token) =>
            {
                started.TrySetResult(true);
                await release.Task.ConfigureAwait(false);
                writerFinished.TrySetResult(true);
                token.ThrowIfCancellationRequested();
            },
            TimeSpan.Zero);
        coordinator.Schedule("tab", 1, "note.md", "draft");
        await started.Task.WaitAsync(TimeSpan.FromSeconds(5));

        var cancellation = coordinator.CancelAsync("tab");
        await Task.Delay(25);

        Assert.False(cancellation.IsCompleted);
        Assert.False(writerFinished.Task.IsCompleted);

        release.TrySetResult(true);
        await cancellation.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.True(await writerFinished.Task.WaitAsync(TimeSpan.FromSeconds(5)));
    }

    [Fact]
    public async Task NewerScheduleWaitsForInFlightWriteAndIgnoresStaleResult()
    {
        var firstStarted = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseFirst = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var secondSaved = new TaskCompletionSource<bool>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var failureObserved = new TaskCompletionSource<string>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var writes = new ConcurrentQueue<long>();
        var saved = new ConcurrentQueue<long>();
        await using var coordinator = new AutosaveCoordinator(
            async (_, version, _, _, _) =>
            {
                writes.Enqueue(version);
                if (version == 1)
                {
                    firstStarted.TrySetResult(true);
                    await releaseFirst.Task.ConfigureAwait(false);
                    throw new IOException("stale");
                }

                if (version == 3)
                {
                    throw new IOException("current");
                }
            },
            TimeSpan.Zero,
            (_, version, _, _) =>
            {
                saved.Enqueue(version);
                if (version == 2)
                {
                    secondSaved.TrySetResult(true);
                }
            },
            (_, exception) => failureObserved.TrySetResult(exception.Message));
        coordinator.Schedule("tab", 1, "note.md", "one");
        await firstStarted.Task.WaitAsync(TimeSpan.FromSeconds(5));

        coordinator.Schedule("tab", 2, "note.md", "two");
        Assert.Equal([1L], writes.ToArray());

        releaseFirst.TrySetResult(true);
        await secondSaved.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Equal([1L, 2L], writes.ToArray());
        Assert.Equal([2L], saved.ToArray());
        Assert.False(failureObserved.Task.IsCompleted);

        coordinator.Schedule("tab", 3, "note.md", "three");
        var failure = await failureObserved.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Equal("current", failure);
        Assert.Equal([1L, 2L, 3L], writes.ToArray());
        Assert.Equal([2L], saved.ToArray());
    }

    [Fact]
    public async Task DisposeCancelsAllPendingTabs()
    {
        var writeCount = 0;
        var coordinator = new AutosaveCoordinator(
            (_, _, _, _, _) =>
            {
                Interlocked.Increment(ref writeCount);
                return Task.CompletedTask;
            },
            TimeSpan.FromSeconds(10));
        coordinator.Schedule("first", 1, "first.md", "one");
        coordinator.Schedule("second", 1, "second.md", "two");

        await coordinator.DisposeAsync();

        Assert.Equal(0, Volatile.Read(ref writeCount));
        Assert.False(coordinator.IsPending("first"));
        Assert.False(coordinator.IsPending("second"));
    }
}
