using Inkfinch.Core.Services;
using Xunit;

namespace Inkfinch.Core.Tests;

public sealed class MarkdownToolsTests
{
    private readonly CoreCases _cases = FixtureLoader.Load();

    [Fact]
    public void ExtractOutlineMatchesSharedFixtures()
    {
        foreach (var testCase in _cases.Outline)
        {
            var actual = MarkdownTools.ExtractOutline(testCase.Markdown);
            Assert.Equal(testCase.Expected, actual);
        }
    }

    [Fact]
    public void FindSourceMatchesMatchesSharedFixtures()
    {
        foreach (var testCase in _cases.Search)
        {
            var actual = MarkdownTools.FindSourceMatches(testCase.Source, testCase.Query);
            Assert.Equal(testCase.Expected, actual);
        }
    }

    [Fact]
    public void WordCountMatchesSharedFixtures()
    {
        foreach (var testCase in _cases.WordCount)
        {
            Assert.Equal(testCase.Expected, MarkdownTools.WordCount(testCase.Markdown));
        }
    }

    [Fact]
    public void ReplacementPreservesLiteralReplacementText()
    {
        var single = MarkdownTools.ReplaceSourceMatch("foo Foo foo", "foo", "$&-$1", 1);
        Assert.True(single.Replaced);
        Assert.Equal("foo $&-$1 foo", single.Next);

        var all = MarkdownTools.ReplaceAllSourceMatches("a.b A.B", ".", "$$");
        Assert.Equal(2, all.Count);
        Assert.Equal("a$$b A$$B", all.Next);
    }

    [Fact]
    public void ReadingTimeUsesAtLeastOneMinute()
    {
        Assert.Equal(1, MarkdownTools.ReadingMinutes(0));
        Assert.Equal(1, MarkdownTools.ReadingMinutes(250));
        Assert.Equal(2, MarkdownTools.ReadingMinutes(251));
    }
}
