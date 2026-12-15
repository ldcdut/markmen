import { describe, expect, it } from "vitest";
import { markdownToHtml } from "../../src/lib/markdown";

function normalizeSerializedMarkdown(markdown: string): string {
  return markdown
    .replace(/\u00a0/g, "")
    .replace(/(?:^|\n)&nbsp;(?=\n|$)/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd() + "\n";
}

describe("Markdown save normalization", () => {
  it("does not append non-breaking spaces", () => {
    expect(normalizeSerializedMarkdown("# Title\n\nText\n\n&nbsp;\n&nbsp;")).toBe("# Title\n\nText\n");
  });

  it("preserves paragraph boundaries while collapsing excess blank lines", () => {
    expect(normalizeSerializedMarkdown("First\n\n\n\nSecond")).toBe("First\n\nSecond\n");
  });

  it("still renders a normalized standard Markdown document", () => {
    const source = normalizeSerializedMarkdown("# Title\n\nA **bold** paragraph.\n\n\n");
    expect(markdownToHtml(source)).toContain("<strong>bold</strong>");
  });
});
