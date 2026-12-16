using System.Text;
using System.Text.Json;
using Inkfinch.Core.Models;

namespace Inkfinch.Core.Services;

public sealed class SessionStore
{
    public SessionStore(string? filePath = null)
    {
        FilePath = filePath ?? Path.Combine(AppDataPaths.Directory, "session.json");
    }

    public string FilePath { get; }

    public async Task<SessionState> LoadAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            if (!File.Exists(FilePath))
            {
                return new SessionState();
            }

            await using var stream = File.OpenRead(FilePath);
            var state = await JsonSerializer.DeserializeAsync<SessionState>(
                stream,
                JsonDefaults.Options,
                cancellationToken).ConfigureAwait(false);
            return (state ?? new SessionState()).Normalize();
        }
        catch (Exception exception) when (
            exception is IOException
                or UnauthorizedAccessException
                or JsonException
                or NotSupportedException)
        {
            return new SessionState();
        }
    }

    public async Task SaveAsync(SessionState state, CancellationToken cancellationToken = default)
    {
        var directory = Path.GetDirectoryName(FilePath);
        if (!string.IsNullOrEmpty(directory))
        {
            Directory.CreateDirectory(directory);
        }

        var json = JsonSerializer.Serialize(state.Normalize(), JsonDefaults.Options);
        var temporaryPath = $"{FilePath}.{Guid.NewGuid():N}.tmp";
        try
        {
            await File.WriteAllTextAsync(
                temporaryPath,
                json,
                new UTF8Encoding(encoderShouldEmitUTF8Identifier: false),
                cancellationToken).ConfigureAwait(false);
            cancellationToken.ThrowIfCancellationRequested();
            File.Move(temporaryPath, FilePath, overwrite: true);
        }
        finally
        {
            if (File.Exists(temporaryPath))
            {
                File.Delete(temporaryPath);
            }
        }
    }
}
