namespace Inkfinch.Core.Models;

public sealed class DocumentTab
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N");
    public string? Path { get; set; }
    public string Name { get; set; } = "未命名.md";
    public string Content { get; set; } = "";
    public string SavedContent { get; set; } = "";
    public bool IsNew { get; set; } = true;
    public long Revision { get; set; }

    public bool IsDirty => !string.Equals(Content, SavedContent, StringComparison.Ordinal);

    public static DocumentTab Welcome() => new()
    {
        Id = "welcome",
        Name = "欢迎使用.md",
        Content = WelcomeDocument.Markdown,
        SavedContent = WelcomeDocument.Markdown,
        IsNew = false
    };
}
