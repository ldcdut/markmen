import { describe, expect, it } from "vitest";
import {
  findSourceMatches,
  replaceAllSourceMatches,
  replaceSourceMatch
} from "../../src/lib/search";

describe("source search", () => {
  it("finds every match on a line case-insensitively", () => {
    const matches = findSourceMatches("Alpha alpha\nalpha", "ALPHA");
    expect(matches).toHaveLength(3);
    expect(matches.map((match) => [match.line, match.column, match.offset])).toEqual([
      [1, 1, 0],
      [1, 7, 6],
      [2, 1, 12]
    ]);
  });

  it("treats regex metacharacters literally and supports Chinese queries", () => {
    const matches = findSourceMatches("a.b a*b 你好 你好", ".");
    expect(matches).toHaveLength(1);
    expect(matches[0].column).toBe(2);
    expect(findSourceMatches("a*b axb", "*")).toHaveLength(1);
    expect(findSourceMatches("你好，世界", "你好")).toHaveLength(1);
  });

  it("replaces only the selected match and preserves literal replacement text", () => {
    const source = "foo Foo foo";
    const result = replaceSourceMatch(source, "foo", "$&-$1", 1);
    expect(result).toEqual({ next: "foo $&-$1 foo", replaced: true });
    expect(replaceSourceMatch(source, "foo", "x", 9)).toEqual({ next: source, replaced: false });
  });

  it("replaces all matches with literal replacement text", () => {
    expect(replaceAllSourceMatches("a.b A.B", ".", "$$")).toEqual({ next: "a$$b A$$B", count: 2 });
    expect(replaceAllSourceMatches("abc", "", "x")).toEqual({ next: "abc", count: 0 });
  });
});
