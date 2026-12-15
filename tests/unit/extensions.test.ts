import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createEditorExtensions } from "../../src/editor/extensions";

function roundtrip(markdown: string) {
  const editor = new Editor({
    extensions: createEditorExtensions(),
    content: markdown,
    contentType: "markdown"
  });
  const result = {
    markdown: editor.getMarkdown(),
    json: editor.getJSON()
  };
  editor.destroy();
  return result;
}

describe("editor markdown extensions", () => {
  it("parses and serializes inline and block math", () => {
    const inline = roundtrip("Inline $E=mc^2$ and $x$.");
    expect(inline.markdown).toBe("Inline $E=mc^2$ and $x$.");
    expect(inline.json.content?.[0]?.content?.filter((node) => node.type === "inlineMath")).toHaveLength(2);

    const block = roundtrip("$$\n\\int_0^1 x^2 dx\n$$");
    expect(block.markdown).toBe("$$\n\\int_0^1 x^2 dx\n$$");
    expect(block.json.content?.[0]?.type).toBe("mathBlock");
  });

  it("does not parse dollar signs in code blocks or currency as math", () => {
    const code = roundtrip("```\n$$\nx^2\n$$\n```");
    expect(code.json.content?.[0]?.type).toBe("codeBlock");
    const codeContent = code.json.content?.[0]?.content as Array<{ text?: string }> | undefined;
    expect(codeContent?.[0]?.text).toContain("$$");
    expect(code.markdown).toContain("$$\nx^2\n$$");

    const currency = roundtrip("$5 and $10");
    const currencyContent = currency.json.content?.[0]?.content as Array<{ text?: string }> | undefined;
    expect(currencyContent?.[0]?.text).toBe("$5 and $10");
  });

  it("does not parse escaped dollar signs as inline math", () => {
    const escaped = roundtrip(String.raw`price \$5 and \$10`);
    expect(JSON.stringify(escaped.json)).not.toContain("inlineMath");
    expect(escaped.markdown).toContain("$5 and $10");
  });

  it("keeps relative image paths when serializing", () => {
    const result = roundtrip("![diagram](./assets/diagram.png)");
    expect(result.json.content?.[0]?.type).toBe("image");
    expect(result.markdown).toBe("![diagram](./assets/diagram.png)");
  });

  it("inserts an editable math block through the command", () => {
    const editor = new Editor({
      extensions: createEditorExtensions(),
      content: "before",
      contentType: "markdown"
    });
    editor.commands.insertMathBlock();
    expect(editor.getJSON().content?.some((node) => node.type === "mathBlock")).toBe(true);
    editor.destroy();
  });

  it("preserves hard line breaks and intentional blank lines", () => {
    const result = roundtrip("line one  \nline two\n\n\n\nafter");
    expect(result.markdown).toBe("line one  \nline two\n\n\n\nafter");
  });
});
