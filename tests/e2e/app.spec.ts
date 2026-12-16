import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "darwin",
        getBootstrap: async () => ({
          settings: { preferences: { autoSave: false, restoreSession: false } },
          pendingPaths: [],
          platform: "darwin"
        }),
        saveSettings: async () => ({ ok: true }),
        setDocumentEdited: () => undefined,
        setWindowTitle: async () => ({ ok: true }),
        onMenuAction: () => () => undefined,
        onOpenPaths: () => () => undefined,
        onBeforeClose: () => () => undefined,
        confirmClose: () => undefined,
        showSaveDialog: async () => "/tmp/inkfinch-web-test.md",
        createFile: async () => ({ ok: true, path: "/tmp/inkfinch-web-test.md" }),
        writeFile: async () => ({ ok: true, path: "/tmp/inkfinch-web-test.md" }),
        exportDocument: async () => ({ ok: true, path: "/tmp/export.pdf" })
      }
    });
  });
});

test("renders the editor shell and welcome document", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".app")).toBeVisible();
  await expect(page.locator(".document-tab")).toHaveCount(1);
  await expect(page.locator(".markdown-prose h1").first()).toHaveText("欢迎使用 Inkfinch");
  await expect(page.locator(".outline-row")).toHaveCount(3);
  await expect(page.locator(".status-bar")).toContainText("字");
  await expect(page.locator(".format-toolbar")).toBeVisible();
});

test("creates, edits and switches between documents", async ({ page }) => {
  await page.goto("/");
  await page.getByTitle("新建 Markdown 文件 (⌘N)").click();
  await expect(page.locator(".document-tab")).toHaveCount(2);
  const editor = page.locator(".markdown-prose");
  await editor.click();
  await page.keyboard.type("# 新的文档\n");
  await page.keyboard.type("这是一段编辑内容。");
  await expect(editor.locator("h1")).toHaveText("新的文档");
  await expect(page.locator(".unsaved-dot")).toHaveCount(1);
  await page.locator(".document-tab").first().click();
  await expect(page.locator(".markdown-prose h1").first()).toHaveText("欢迎使用 Inkfinch");
  await page.locator(".document-tab").nth(1).click();
  await expect(page.locator(".markdown-prose h1").first()).toHaveText("新的文档");
});

test("applies underline formatting from the toolbar", async ({ page }) => {
  await page.goto("/");
  await page.locator(".markdown-prose p").first().dblclick();
  await page.getByTitle("下划线").click();
  await expect(page.locator(".markdown-prose u").first()).toBeVisible();
});

test("opens preferences and changes visual theme", async ({ page }) => {
  await page.goto("/");
  const titleBarThemes: boolean[] = [];
  await page.exposeFunction("recordTitleBarTheme", (dark: boolean) => {
    titleBarThemes.push(dark);
  });
  await page.addInitScript(() => {
    const api = window.inkfinch;
    if (!api) return;
    api.setTitleBarTheme = async ({ dark }: { dark: boolean }) => {
        await (window as unknown as { recordTitleBarTheme: (value: boolean) => Promise<void> })
          .recordTitleBarTheme(dark);
        return { ok: true };
    };
  });
  await page.reload();
  await page.locator(".title-action").last().click();
  await expect(page.getByRole("heading", { name: "偏好设置" })).toBeVisible();
  await page.getByRole("button", { name: "外观" }).click();
  await page.locator(".theme-preview.theme-night").click();
  await page.getByRole("button", { name: "完成" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
  await expect(page.locator("html")).toHaveAttribute("data-dark", "true");
  await expect.poll(() => titleBarThemes.at(-1)).toBe(true);
});

test("shows document search results", async ({ page }) => {
  await page.goto("/");
  await page.getByTitle("搜索").last().click();
  await page.locator(".sidebar-search input").fill("Markdown");
  await expect(page.locator(".search-result")).not.toHaveCount(0);
  await page.locator(".sidebar-search input").press("Escape");
});

test("keeps layout dimensions within the viewport", async ({ page }) => {
  await page.goto("/");
  await page.setViewportSize({ width: 720, height: 560 });
  const overflow = await page.evaluate(() => {
    const body = document.body;
    return {
      width: body.scrollWidth - body.clientWidth,
      app: document.querySelector(".app")?.getBoundingClientRect().toJSON()
    };
  });
  expect(overflow.width).toBeLessThanOrEqual(1);
  expect(overflow.app?.width).toBe(720);
});

test("keeps titlebar blank space draggable", async ({ page }) => {
  await page.goto("/");
  const regions = await page.evaluate(() => {
    const strip = document.querySelector(".tab-strip");
    const tab = document.querySelector(".document-tab");
    return {
      strip: strip ? getComputedStyle(strip).getPropertyValue("-webkit-app-region") : "",
      tab: tab ? getComputedStyle(tab).getPropertyValue("-webkit-app-region") : ""
    };
  });
  expect(regions.strip).toBe("drag");
  expect(regions.tab).toBe("no-drag");
});

test("keeps Windows titlebar controls and tabs separated", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "win32",
        getBootstrap: async () => ({
          settings: { preferences: { autoSave: false, restoreSession: false, showSidebar: true } },
          pendingPaths: [],
          platform: "win32"
        }),
        saveSettings: async () => ({ ok: true }),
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
  const layout = await page.evaluate(() => {
    const title = document.querySelector(".title-bar")?.getBoundingClientRect();
    const actions = document.querySelector(".window-actions")?.getBoundingClientRect();
    const tab = document.querySelector(".document-tab")?.getBoundingClientRect();
    const tools = document.querySelector(".title-actions")?.getBoundingClientRect();
    const lastTool = document.querySelector(".title-actions .title-action:last-of-type")?.getBoundingClientRect();
    return {
      titleRight: title?.right || 0,
      actionsRight: actions?.right || 0,
      tabLeft: tab?.left || 0,
      tabRight: tab?.right || 0,
      toolsLeft: tools?.left || 0,
      lastToolRight: lastTool?.right || 0
    };
  });
  expect(layout.actionsRight).toBeLessThanOrEqual(layout.tabLeft);
  expect(layout.tabRight).toBeLessThan(layout.toolsLeft);
  expect(layout.titleRight - layout.lastToolRight).toBeGreaterThanOrEqual(130);
  await expect(page.getByTitle("应用菜单")).toBeVisible();
});
