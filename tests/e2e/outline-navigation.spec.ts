import { expect, test } from "@playwright/test";

test("scrolls the editor to the selected outline heading", async ({ page }) => {
  await page.addInitScript(() => {
    const longDocument = [
      "# 文档开头",
      ...Array.from({ length: 35 }, (_, index) => `第 ${index + 1} 段正文。`),
      "## 2. 抖音号数据",
      ...Array.from({ length: 35 }, (_, index) => `数据说明 ${index + 1}。`),
      "### 2.1 三类数据和计划",
      ...Array.from({ length: 20 }, (_, index) => `计划说明 ${index + 1}。`),
      "### 3.11 素材库三兄弟",
      ...Array.from({ length: 30 }, (_, index) => `素材说明 ${index + 1}。`),
      "",
      "| 项 | 图片 | 视频 |",
      "| --- | --- | --- |",
      "| 地址 | `…/qianchuan/image/get/` | `…/qianchuan/video/get/` |",
      "| 文档 | `https://open.oceanengine.com/labels/12/docs/1739304248623182` | `…` |",
      "",
      "",
      "",
      "## 4. 写接口逐个",
      ...Array.from({ length: 25 }, (_, index) => `写接口说明 ${index + 1}。`),
      "### 4.1 计划启停",
      ...Array.from({ length: 20 }, (_, index) => `启停说明 ${index + 1}。`)
    ].join("\n\n");

    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "darwin",
        getBootstrap: async () => ({
          settings: {
            lastFile: "/tmp/outline.md",
            recentFiles: ["/tmp/outline.md"],
            preferences: { autoSave: false, restoreSession: true, sidebarView: "outline" }
          },
          pendingPaths: [],
          platform: "darwin"
        }),
        saveSettings: async () => ({ ok: true }),
        readFile: async () => ({
          path: "/tmp/outline.md",
          name: "outline.md",
          content: longDocument
        }),
        resolveFilePath: async (path: string) => path,
        readFolder: async (path: string) => ({ path, name: "tmp", entries: [] }),
        setDocumentEdited: () => undefined,
        setWindowTitle: async () => ({ ok: true }),
        onMenuAction: () => () => undefined,
        onOpenPaths: () => () => undefined,
        onBeforeClose: () => () => undefined,
        confirmClose: () => undefined
      }
    });
  });

  await page.goto("/");
  const target = page.locator(".outline-row", { hasText: "4.1 计划启停" });
  await expect(target).toBeVisible();
  const scroller = page.locator(".editor-scroll");
  const before = await scroller.evaluate((element) => element.scrollTop);
  await target.click();
  await expect.poll(async () => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(before + 100);
  await expect(target).toHaveClass(/active/);
  const heading = page.locator(".markdown-prose h3", { hasText: "4.1 计划启停" });
  await expect(heading).toBeInViewport();
  const alignment = await page.evaluate(() => {
    const heading = Array.from(document.querySelectorAll(".markdown-prose h3"))
      .find((element) => element.textContent?.includes("4.1 计划启停"));
    const scroller = document.querySelector(".editor-scroll");
    if (!heading || !scroller) return null;
    return Math.abs(heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 40);
  });
  expect(alignment).not.toBeNull();
  expect(alignment!).toBeLessThan(4);
});
