import { describe, expect, it } from "vitest";
import { resolveTheme } from "../../src/lib/theme";

describe("theme resolution", () => {
  it("uses Night only when following a dark system", () => {
    expect(resolveTheme("Github", true, true)).toBe("Night");
    expect(resolveTheme("Github", true, false)).toBe("Github");
    expect(resolveTheme("Newsprint", false, true)).toBe("Newsprint");
  });
});
