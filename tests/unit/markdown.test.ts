import { describe, expect, it } from "vitest";
import {
  documentHtml,
  markdownToHtml,
  renderMarkdownDocument,
  renderMarkdownDocumentAsync,
  renderMermaidMarkdown,
  wordCount
} from "../../src/lib/markdown";

describe("markdown rendering", () => {
  it("renders GitHub-flavored tables", () => {
    const html = markdownToHtml("| Name | State |\n| --- | --- |\n| Inkfinch | local |");
    expect(html).toContain("<table>");
    expect(html).toContain("<th>Name</th>");
    expect(html).toContain("<td>local</td>");
  });

  it("renders task list checkboxes", () => {
    const html = markdownToHtml("- [x] Complete\n- [ ] Pending");
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('data-checked="false"');
    expect(html).toContain("Complete");
    expect(html).toContain("Pending");
  });

  it("keeps fenced code exact", () => {
    const html = markdownToHtml("```ts\nconst html = \"<p>\";\n```");
    expect(html).toContain('data-language="ts"');
    expect(html).toContain("&lt;p&gt;");
  });

  it("counts Chinese characters and Latin words", () => {
    expect(wordCount("你好 world, Markdown")).toBe(4);
  });

  it("converts block and inline math for HTML export", () => {
    const html = renderMarkdownDocument("Equation $E=mc^2$\n\n$$\nx^2+y^2\n$$");
    expect(html).toContain('class="inline-math"');
    expect(html).toContain('class="display-math"');
    expect(html).toContain("x^2+y^2");
    expect(html).toContain("katex");
  });

  it("renders single-line display math and preserves math syntax in code", () => {
    const html = renderMarkdownDocument("$$ x^2 $$\n\n```tex\n$x^2 + y^2$\n```\n\nInline `$notMath$` and $a*b*c$");
    expect(html).toContain('class="display-math"');
    expect(html).toContain('class="inline-math"');
    expect(html).toContain("$notMath$");
    expect(html).toContain("$x^2 + y^2$");
    expect(html).not.toContain("notMath</span>");
    expect(html).not.toContain("y^2</span>");
  });

  it("does not treat currency dollar pairs as math", () => {
    const html = renderMarkdownDocument("It costs $5 and $10 today.");
    expect(html).not.toContain('class="inline-math"');
    expect(html).toContain("$5 and $10");
  });

  it("renders inline math inside headings, tables and task items", () => {
    const html = renderMarkdownDocument(
      "# Formula $a^2$\n\n| Formula |\n| --- |\n| $b^2$ |\n\n- [x] $c^2$"
    );
    expect(html.match(/class="inline-math"/g)?.length).toBe(3);
  });

  it("removes dangerous HTML and event handlers from exports", () => {
    const html = renderMarkdownDocument(
      '<script>alert("x")</script>\n\n<img src="x" onerror="alert(1)">\n\n<a href="javascript:alert(1)">bad</a>'
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain('href="javascript');
  });

  it("renders Mermaid asynchronously only when a DOM is available", async () => {
    const source = "Before\n\n```mermaid\ngraph TD\nA-->B\n```\n\nAfter";
    expect(await renderMermaidMarkdown(source, false)).toBe(source);
    expect(await renderMarkdownDocumentAsync(source, false)).toContain('class="language-mermaid"');
  });

  it("builds standalone HTML with theme and KaTeX styles", () => {
    const html = documentHtml("Title", '<div class="display-math">formula</div>', "night", 860, 16);
    expect(html).toContain('data-theme="night"');
    expect(html).toContain('data-dark="true"');
    expect(html).toContain("--bg: #363b40");
    expect(html).toContain("katex");
    expect(html).toContain('class="markdown-prose"');
  });
});
