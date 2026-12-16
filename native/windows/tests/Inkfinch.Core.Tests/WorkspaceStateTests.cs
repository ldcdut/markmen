using Inkfinch.Core.Models;
using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class WorkspaceStateTests
{
    [Fact]
    public void MarkSavedUsesRevisionToAvoidOverwritingNewerEdits()
    {
        var workspace = new Workspace();
        var tab = workspace.NewTab("draft.md");
        workspace.UpdateContent(tab.Id, "first");
        var firstRevision = tab.Revision;
        workspace.UpdateContent(tab.Id, "second");
        var targetPath = Path.Combine(Path.GetTempPath(), "saved.md");

        var staleSave = workspace.MarkSaved(
            tab.Id,
            targetPath,
            "first",
            firstRevision);

        Assert.False(staleSave);
        Assert.Equal("second", tab.Content);
        Assert.Equal("", tab.SavedContent);
        Assert.True(tab.IsDirty);

        var currentSave = workspace.MarkSaved(
            tab.Id,
            targetPath,
            "second",
            tab.Revision);

        Assert.True(currentSave);
        Assert.Equal("second", tab.Content);
        Assert.Equal("second", tab.SavedContent);
        Assert.False(tab.IsDirty);
    }

    [Fact]
    public void RemovingBackgroundTabKeepsActiveDocument()
    {
        var workspace = new Workspace();
        var first = workspace.NewTab("first.md");
        var active = workspace.NewTab("active.md");
        var last = workspace.NewTab("last.md");
        workspace.Activate(active.Id);

        workspace.RemoveTab(first.Id);
        Assert.Same(active, workspace.ActiveTab);

        workspace.RemoveTab(last.Id);
        Assert.Same(active, workspace.ActiveTab);

        workspace.RemoveTab(active.Id);
        Assert.NotSame(active, workspace.ActiveTab);
        Assert.Contains(workspace.ActiveTab, workspace.Tabs);
    }

    [Fact]
    public void RemovingActiveTabFallsBackToItsNeighbor()
    {
        var workspace = new Workspace();
        workspace.NewTab("first.md");
        var active = workspace.NewTab("active.md");
        var next = workspace.NewTab("next.md");
        workspace.Activate(active.Id);

        workspace.RemoveTab(active.Id);

        Assert.Same(next, workspace.ActiveTab);
    }

    [Fact]
    public void SessionWithoutDirtyContentDropsUntitledDraftsAndRestoresSavedText()
    {
        var workspace = new Workspace();
        var untitled = workspace.NewTab("draft.md");
        workspace.UpdateContent(untitled.Id, "unsaved draft");
        var savedTab = workspace.OpenTab(
            Path.Combine(Path.GetTempPath(), "note.md"),
            "saved");
        workspace.UpdateContent(savedTab.Id, "unsaved edit");

        var session = workspace.ToSession(
            Path.GetTempPath(),
            includeDirtyContent: false);

        Assert.DoesNotContain(session.Tabs, tab => tab.Id == untitled.Id);
        var preserved = Assert.Single(session.Tabs, tab => tab.Id == savedTab.Id);
        Assert.Equal("saved", preserved.Content);
        Assert.Equal("saved", preserved.SavedContent);
        Assert.False(preserved.IsNew);
        Assert.Equal(savedTab.Id, session.ActiveId);
    }

    [Fact]
    public void RestoreSessionDiscardsDirtyContentFromLegacySession()
    {
        var dirtyPath = Path.Combine(Path.GetTempPath(), "dirty.md");
        var cleanPath = Path.Combine(Path.GetTempPath(), "clean.md");
        var session = new SessionState
        {
            Tabs =
            [
                new SessionTab
                {
                    Id = "dirty",
                    Path = dirtyPath,
                    Name = "dirty.md",
                    Content = "unsaved edit",
                    SavedContent = "saved",
                    IsNew = false
                },
                new SessionTab
                {
                    Id = "untitled",
                    Path = null,
                    Name = "draft.md",
                    Content = "unsaved draft",
                    SavedContent = "",
                    IsNew = true
                },
                new SessionTab
                {
                    Id = "clean",
                    Path = cleanPath,
                    Name = "clean.md",
                    Content = "clean",
                    SavedContent = "clean",
                    IsNew = false
                }
            ],
            ActiveId = "dirty"
        };
        var workspace = new Workspace();

        workspace.RestoreSession(session);

        Assert.All(workspace.Tabs, tab => Assert.False(tab.IsDirty));
        Assert.DoesNotContain(
            workspace.Tabs,
            tab => tab.Content is "unsaved edit" or "unsaved draft");
        var restoredDirty = workspace.TryGetTab("dirty");
        Assert.NotNull(restoredDirty);
        Assert.Equal("saved", restoredDirty.Content);
        Assert.Null(workspace.TryGetTab("untitled"));
        Assert.NotNull(workspace.TryGetTab("clean"));
        Assert.NotNull(workspace.ActiveTab);
        Assert.Contains(workspace.ActiveTab, workspace.Tabs);
    }

    [Fact]
    public void RestoreSessionToleratesDamagedTabsAndIds()
    {
        var session = new SessionState
        {
            Tabs =
            [
                null!,
                new SessionTab
                {
                    Id = "",
                    Path = "  ",
                    Name = "",
                    Content = null!,
                    SavedContent = null!
                },
                new SessionTab
                {
                    Id = "duplicate",
                    Name = "one.md",
                    Content = "",
                    SavedContent = ""
                },
                new SessionTab
                {
                    Id = "duplicate",
                    Name = "two.md",
                    Content = "",
                    SavedContent = ""
                }
            ],
            ActiveId = "missing"
        };
        var workspace = new Workspace();

        workspace.RestoreSession(session);

        Assert.Equal(3, workspace.Tabs.Count);
        Assert.Equal(3, workspace.Tabs.Select(tab => tab.Id).Distinct().Count());
        Assert.All(workspace.Tabs, tab =>
        {
            Assert.False(string.IsNullOrWhiteSpace(tab.Id));
            Assert.False(string.IsNullOrWhiteSpace(tab.Name));
            Assert.NotNull(tab.Content);
            Assert.NotNull(tab.SavedContent);
        });
        var normalized = workspace.Tabs[0];
        Assert.Null(normalized.Path);
        Assert.Equal("未命名.md", normalized.Name);
        Assert.Equal("", normalized.Content);
        Assert.Equal("", normalized.SavedContent);
        Assert.NotNull(workspace.ActiveTab);
        Assert.Contains(workspace.ActiveTab, workspace.Tabs);
    }

    [Fact]
    public void RestoreSessionFallsBackWhenOnlyDirtyUntitledTabsRemain()
    {
        var session = new SessionState
        {
            Tabs =
            [
                new SessionTab
                {
                    Id = "draft",
                    Path = null,
                    Name = "draft.md",
                    Content = "unsaved draft",
                    SavedContent = "",
                    IsNew = true
                }
            ],
            ActiveId = "draft"
        };
        var workspace = new Workspace();

        workspace.RestoreSession(session);

        var welcome = Assert.Single(workspace.Tabs);
        Assert.Equal("welcome", welcome.Id);
        Assert.Same(welcome, workspace.ActiveTab);
    }
}
