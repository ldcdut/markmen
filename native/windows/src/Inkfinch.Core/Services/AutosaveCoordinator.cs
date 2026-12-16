namespace Inkfinch.Core.Services;

public sealed class AutosaveCoordinator : IAsyncDisposable
{
    private readonly object _gate = new();
    private readonly Dictionary<string, Entry> _entries = new(StringComparer.Ordinal);
    private readonly Func<string, long, string, string, CancellationToken, Task> _writer;
    private readonly TimeSpan _delay;
    private readonly Action<string, long, string, string>? _saved;
    private readonly Action<string, Exception>? _failed;
    private bool _disposed;

    public AutosaveCoordinator(
        Func<string, long, string, string, CancellationToken, Task> writer,
        TimeSpan? delay = null,
        Action<string, long, string, string>? saved = null,
        Action<string, Exception>? failed = null)
    {
        _writer = writer ?? throw new ArgumentNullException(nameof(writer));
        _delay = delay ?? TimeSpan.FromMilliseconds(900);
        _saved = saved;
        _failed = failed;
    }

    public void Schedule(string tabId, long version, string path, string content)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(tabId);
        ArgumentException.ThrowIfNullOrWhiteSpace(path);

        Entry? previous;
        Entry current;
        lock (_gate)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            _entries.TryGetValue(tabId, out previous);
            previous?.Cancellation.Cancel();
            current = new Entry(version, path, content);
            _entries[tabId] = current;
        }

        current.Completion = RunAsync(tabId, current, previous?.Completion);
    }

    public async Task CancelAsync(string tabId)
    {
        Entry? entry;
        lock (_gate)
        {
            if (!_entries.Remove(tabId, out entry))
            {
                return;
            }

            entry.Cancellation.Cancel();
        }

        try
        {
            await entry.Completion.ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // Cancellation is the expected discard path.
        }
    }

    public async Task CancelAllAsync()
    {
        List<Entry> entries;
        lock (_gate)
        {
            entries = _entries.Values.ToList();
            _entries.Clear();
            foreach (var entry in entries)
            {
                entry.Cancellation.Cancel();
            }
        }

        foreach (var entry in entries)
        {
            try
            {
                await entry.Completion.ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                // Cancellation is the expected discard path.
            }
        }
    }

    public bool IsPending(string tabId)
    {
        lock (_gate)
        {
            return _entries.ContainsKey(tabId);
        }
    }

    public async ValueTask DisposeAsync()
    {
        List<Entry> entries;
        lock (_gate)
        {
            _disposed = true;
            entries = _entries.Values.ToList();
            _entries.Clear();
            foreach (var entry in entries)
            {
                entry.Cancellation.Cancel();
            }
        }

        foreach (var entry in entries)
        {
            try
            {
                await entry.Completion.ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                // Cancellation is the expected discard path.
            }
        }
    }

    private async Task RunAsync(string tabId, Entry entry, Task? previous)
    {
        try
        {
            if (previous is not null)
            {
                try
                {
                    await previous.ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    // The replaced save was canceled before reaching the disk.
                }
            }

            await Task.Delay(_delay, entry.Cancellation.Token).ConfigureAwait(false);
            await _writer(
                tabId,
                entry.Version,
                entry.Path,
                entry.Content,
                entry.Cancellation.Token).ConfigureAwait(false);
            entry.Cancellation.Token.ThrowIfCancellationRequested();

            bool isCurrent;
            lock (_gate)
            {
                isCurrent = _entries.TryGetValue(tabId, out var latest) &&
                    ReferenceEquals(latest, entry);
            }

            if (!isCurrent)
            {
                return;
            }

            _saved?.Invoke(tabId, entry.Version, entry.Path, entry.Content);
        }
        catch (OperationCanceledException)
        {
            // A newer edit, manual save, or close operation superseded this write.
        }
        catch (Exception exception)
        {
            bool isCurrent;
            lock (_gate)
            {
                isCurrent = _entries.TryGetValue(tabId, out var latest) &&
                    ReferenceEquals(latest, entry);
            }

            if (isCurrent)
            {
                _failed?.Invoke(tabId, exception);
            }
        }
        finally
        {
            lock (_gate)
            {
                if (_entries.TryGetValue(tabId, out var latest) &&
                    ReferenceEquals(latest, entry))
                {
                    _entries.Remove(tabId);
                }
            }

            entry.Cancellation.Dispose();
        }
    }

    private sealed class Entry(long version, string path, string content)
    {
        public CancellationTokenSource Cancellation { get; } = new();
        public long Version { get; } = version;
        public string Path { get; } = path;
        public string Content { get; } = content;
        public Task Completion { get; set; } = Task.CompletedTask;
    }
}
