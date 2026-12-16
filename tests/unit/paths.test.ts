import { describe, expect, it } from "vitest";
import {
  dirnamePortable,
  fileUrlToPath,
  isRemoteOrSpecialUrl,
  parentDirectory,
  resolveAssetPath,
  resolvePortablePath,
  toAssetUrl
} from "../../src/lib/paths";

describe("portable paths", () => {
  it("resolves POSIX and Windows relative paths with parent segments", () => {
    expect(resolvePortablePath("/Users/demo/docs", "../img/a.png")).toBe("/Users/demo/img/a.png");
    expect(resolvePortablePath("C:\\Users\\demo\\docs", "..\\img\\a.png")).toBe("C:\\Users\\demo\\img\\a.png");
    expect(resolvePortablePath("C:\\Users\\demo\\docs", "./assets/a.png")).toBe("C:\\Users\\demo\\docs\\assets\\a.png");
  });

  it("keeps the separator style and resolves Windows drive paths", () => {
    expect(dirnamePortable("C:\\Users\\demo\\doc.md")).toBe("C:\\Users\\demo");
    expect(resolveAssetPath("C:\\Users\\demo\\doc.md", "./assets/a.png")).toBe(
      "C:\\Users\\demo\\assets\\a.png"
    );
    expect(isRemoteOrSpecialUrl("C:\\Users\\demo")).toBe(false);
  });

  it("decodes relative asset paths and ignores remote or special URLs", () => {
    expect(resolveAssetPath("/tmp/docs/doc.md", "./assets/my%20image.png")).toBe(
      "/tmp/docs/assets/my image.png"
    );
    expect(resolveAssetPath("/tmp/docs/doc.md", "https://example.com/a.png")).toBeNull();
    expect(resolveAssetPath("/tmp/docs/doc.md", "data:image/png;base64,abc")).toBeNull();
    expect(resolveAssetPath("/tmp/docs/doc.md", "inkfinch-asset://local/?path=x")).toBeNull();
    expect(resolveAssetPath("/tmp/docs/doc.md", "file:///tmp/a.png")).toBeNull();
  });

  it("formats asset URLs and file URLs", () => {
    expect(toAssetUrl("/tmp/a b#c.png")).toBe("inkfinch-asset://local/?path=%2Ftmp%2Fa%20b%23c.png");
    expect(fileUrlToPath("file:///tmp/a%20b.png")).toBe("/tmp/a b.png");
    expect(fileUrlToPath("file:///C:/Users/demo/a.png")).toBe("C:/Users/demo/a.png");
  });

  it("computes parent directories for root, Windows and relative files", () => {
    expect(parentDirectory("/a.md")).toBe("/");
    expect(parentDirectory("C:\\a.md")).toBe("C:\\");
    expect(parentDirectory("/tmp/docs/a.md")).toBe("/tmp/docs");
    expect(parentDirectory("a.md")).toBe(".");
  });
});
