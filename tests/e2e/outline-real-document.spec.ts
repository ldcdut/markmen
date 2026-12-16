import { expect, test } from "@playwright/test";

const DOCUMENT_PATH = "/tmp/inkfinch-outline-fixture.md";

test("navigates to 4.1 in a large API document fixture", async ({ page }) => {
  const content = [
    "# 14 · 千川接口明细",
    ...Array.from({ length: 40 }, (_, index) => `第 ${index + 1} 段接口说明。`),
    "## 3. 查询接口",
    ...Array.from({ length: 35 }, (_, index) => `查询说明 ${index + 1}。`),
    "### 3.11 素材库三兄弟",
    ...Array.from({ length: 40 }, (_, index) => `素材说明 ${index + 1}。`),
    "```python",
    "# 4.1 代码块里的注释不是标题",
    "print('4.1')",
    "```",
    "",
    "## 4. 写接口逐个",
    ...Array.from({ length: 25 }, (_, index) => `写接口说明 ${index + 1}。`),
    "### 4.1 qianchuanUniPromotionAdStatusUpdateV1 — 计划启停",
    ...Array.from({ length: 30 }, (_, index) => `启停说明 ${index + 1}。`),
    "### 4.10 qianchuanOverallVideoCreateV1 — 新建计划",
    ...Array.from({ length: 30 }, (_, index) => `新建说明 ${index + 1}。`),
    "### 4.11 qianchuanUniPromotionAdControlTaskBudgetUpdateV1 — 修改预算",
    ...Array.from({ length: 30 }, (_, index) => `预算说明 ${index + 1}。`)
  ].join("\n\n");

  await page.addInitScript(({ markdown }) => {
    const noopSubscription = () => () => undefined;
    const documentPath = "/tmp/inkfinch-outline-fixture.md";
    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "darwin",
        getBootstrap: async () => ({
          settings: {
            recentFiles: [documentPath],
            lastFile: documentPath,
            preferences: {
              autoSave: false,
              restoreSession: true,
              sidebarView: "outline",
              showSidebar: true
            }
          },
          pendingPaths: [],
          platform: "darwin"
        }),
        saveSettings: async () => ({ ok: true }),
        readFile: async () => ({
          path: documentPath,
          name: "14-千川接口明细.md",
          content: markdown
        }),
        resolveFilePath: async (value: string) => value,
        readFolder: async (value: string) => ({ path: value, name: "手册", entries: [] }),
        setDocumentEdited: () => undefined,
        setWindowTitle: async () => ({ ok: true }),
        onMenuAction: noopSubscription,
        onOpenPaths: noopSubscription,
        onBeforeClose: noopSubscription,
        confirmClose: () => undefined
      }
    });
  }, { markdown: content });

  await page.goto("/");
  await expect(page.locator(".outline-row", { hasText: "代码块里的注释" })).toHaveCount(0);
  const target = page.locator(".outline-row").filter({ hasText: /^4\.1\s/ });
  await expect(target).toBeVisible();
  await target.click();

  const heading = page.locator(".markdown-prose h3").filter({ hasText: /^4\.1\s/ });
  await expect(heading).toBeInViewport();
  await expect(page.locator(".outline-row.active")).toHaveText(/^4\.1\s/);

  const positions = await page.evaluate(() => {
    const heading = Array.from(document.querySelectorAll(".markdown-prose h3"))
      .find((element) => /^4\.1\s/.test(element.textContent || ""));
    const previous = Array.from(document.querySelectorAll(".markdown-prose h3"))
      .find((element) => element.textContent?.includes("3.11"));
    const scroller = document.querySelector(".editor-scroll");
    if (!heading || !previous || !scroller) return null;
    return {
      heading: heading.getBoundingClientRect().top,
      previous: previous.getBoundingClientRect().top,
      root: scroller.getBoundingClientRect().top
    };
  });

  expect(positions).not.toBeNull();
  expect(positions!.heading - positions!.root).toBeLessThan(60);
  expect(positions!.previous).toBeLessThan(positions!.root);
});
