import { expect, test, type Page } from "@playwright/test";

type MockOptions = {
  files: Record<string, string>;
  pendingPaths?: string[];
  lastFile?: string;
};

async function installMock(page: Page, options: MockOptions) {
  await page.addInitScript(({ files, pendingPaths, lastFile }) => {
    const state: Record<string, any> = {
      written: [],
      exported: [],
      confirmClose: [],
      saveDialogs: [],
      nextSavePath: null,
      menu: null,
      openPaths: null,
      beforeClose: null
    };
    (window as unknown as { __inkfinchState: typeof state }).__inkfinchState = state;
    const noopSubscription = () => () => undefined;
    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "darwin",
        getBootstrap: async () => ({
          settings: {
            lastFile: lastFile || null,
            recentFiles: lastFile ? [lastFile] : [],
            preferences: {
              autoSave: false,
              restoreSession: true,
              sidebarView: "outline",
              showSidebar: true
            }
          },
          pendingPaths: pendingPaths || [],
          platform: "darwin"
        }),
        saveSettings: async () => ({ ok: true }),
        openFileDialog: async () => null,
        openImageDialog: async () => null,
        openFolderDialog: async () => null,
        readFile: async (path: string) => {
          if (!(path in files)) throw new Error(`ENOENT: ${path}`);
          return { path, name: path.split("/").at(-1) || path, content: files[path] };
        },
        resolveFilePath: async (path: string) => path,
        readFolder: async (path: string) => ({
          path,
          name: path.split("/").at(-1) || path,
          entries: []
        }),
        basename: async (path: string) => path.split("/").at(-1) || path,
        joinPath: async (...segments: string[]) => segments.join("/"),
        writeFile: async (path: string, content: string) => {
          state.written.push({ path, content });
          return { ok: true, path };
        },
        createFile: async (path: string, content: string) => {
          state.written.push({ path, content });
          return { ok: true, path };
        },
        renamePath: async (_oldPath: string, nextPath: string) => ({ ok: true, path: nextPath }),
        trashPath: async () => ({ ok: true }),
        revealPath: async () => ({ ok: true }),
        showSaveDialog: async (dialogOptions: { defaultPath?: string }) => {
          state.saveDialogs.push(dialogOptions);
          return state.nextSavePath || dialogOptions.defaultPath || "/tmp/inkfinch-export.md";
        },
        exportDocument: async (payload: unknown) => {
          state.exported.push(payload);
          return { ok: true, path: (payload as { filePath: string }).filePath };
        },
        savePastedImage: async (payload: { name: string; extension: string }) => ({
          path: `/tmp/assets/${payload.name}.${payload.extension}`,
          relativePath: `assets/${payload.name}.${payload.extension}`
        }),
        readImage: async () => ({ dataUrl: "data:image/png;base64,AAAA" }),
        openExternal: async () => ({ ok: true }),
        openInNewWindow: async () => ({ ok: true }),
        showWindowMenu: async () => ({ ok: true }),
        showContextMenu: async () => ({ ok: true }),
        setWindowTitle: async () => ({ ok: true }),
        setTitleBarTheme: async () => ({ ok: true }),
        setDocumentEdited: () => undefined,
        onMenuAction: (callback: unknown) => {
          state.menu = callback;
          return noopSubscription();
        },
        onOpenPaths: (callback: unknown) => {
          state.openPaths = callback;
          return noopSubscription();
        },
        onBeforeClose: (callback: unknown) => {
          state.beforeClose = callback;
          return noopSubscription();
        },
        confirmClose: (allow: boolean) => {
          state.confirmClose.push(allow);
        }
      }
    });
  }, options);
}

test("keeps source mode content raw and does not mark table documents dirty on open", async ({ page }) => {
  const source = [
    "---",
    "title: Demo",
    "---",
    "",
    "line one  ",
    "line two",
    "",
    "<!-- keep this comment -->",
    "",
    "| Name | Value |",
    "| --- | --- |",
    "| A | 1 |",
    "",
    "$$",
    "x^2",
    "$$",
    ""
  ].join("\n");
  await installMock(page, {
    files: { "/tmp/demo.md": source },
    pendingPaths: ["/tmp/demo.md"]
  });

  await page.goto("/");
  await expect(page.locator(".save-state")).toHaveText("已保存");
  await expect(page.locator(".unsaved-dot")).toHaveCount(0);

  await page.locator(".status-button").click();
  const textarea = page.getByLabel("Markdown 源代码");
  await expect(textarea).toHaveValue(source);
  await textarea.fill(`${source}# raw edit\n`);
  await page.keyboard.press("Control+s");

  await expect.poll(async () => page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { written: Array<{ path: string; content: string }> } }).__inkfinchState;
    return state.written.length;
  })).toBe(1);
  const written = await page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { written: Array<{ path: string; content: string }> } }).__inkfinchState;
    return state.written[0];
  });
  expect(written.path).toBe("/tmp/demo.md");
  expect(written.content).toContain("line one  \nline two");
  expect(written.content).toContain("<!-- keep this comment -->");
  expect(written.content).toContain("$$\nx^2\n$$");
  expect(written.content).toContain("# raw edit");
});

test("closes a background dirty tab by saving its own content and respects cancel", async ({ page }) => {
  await installMock(page, {
    files: {
      "/tmp/a.md": "# A",
      "/tmp/b.md": "# B"
    },
    pendingPaths: ["/tmp/a.md", "/tmp/b.md"]
  });
  await page.goto("/");
  await expect(page.locator(".document-tab", { hasText: "a.md" })).toBeVisible();

  await page.locator(".document-tab", { hasText: "a.md" }).click();
  await page.locator(".markdown-prose").click();
  await page.keyboard.type(" edited-a");
  await page.locator(".document-tab", { hasText: "b.md" }).click();
  await page.locator(".markdown-prose").click();
  await page.keyboard.type(" edited-b");

  const tabA = page.locator(".document-tab", { hasText: "a.md" });
  await tabA.locator(".tab-close").click();
  await expect(page.getByRole("dialog", { name: "保存更改" })).toContainText("a.md");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(tabA).toBeVisible();

  await tabA.locator(".tab-close").click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect.poll(async () => page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { written: unknown[] } }).__inkfinchState;
    return state.written.length;
  })).toBe(1);
  const written = await page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { written: Array<{ path: string; content: string }> } }).__inkfinchState;
    return state.written[0];
  });
  expect(written.path).toBe("/tmp/a.md");
  expect(written.content).toContain("edited-a");
  expect(written.content).not.toContain("edited-b");
  await expect(tabA).toHaveCount(0);
});

test("close all resets tabs without closing the window or discarding untitled tabs silently", async ({ page }) => {
  await installMock(page, { files: {} });
  await page.goto("/");
  await page.getByTitle("新建 Markdown 文件 (⌘N)").click();
  await page.locator(".markdown-prose").click();
  await page.keyboard.type("unsaved text");
  await page.keyboard.press("Control+Shift+W");

  await expect(page.getByRole("dialog", { name: "保存更改" })).toContainText("全部文档");
  await page.getByRole("button", { name: "不保存", exact: true }).click();
  await expect(page.locator(".document-tab")).toHaveCount(1);
  const confirmCalls = await page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { confirmClose: boolean[] } }).__inkfinchState;
    return state.confirmClose;
  });
  expect(confirmCalls).toEqual([]);
});

test("finds every occurrence case-insensitively and replaces the active match literally", async ({ page }) => {
  await installMock(page, {
    files: { "/tmp/search.md": "alpha alpha\nALPHA" },
    pendingPaths: ["/tmp/search.md"]
  });
  await page.goto("/");
  await page.locator('.title-action[title="搜索"]').click();
  const findInput = page.getByPlaceholder("查找");
  await findInput.fill("alpha");
  await expect(page.locator(".find-count")).toHaveText("1/3");
  await page.getByTitle("下一个").click();
  await expect(page.locator(".find-count")).toHaveText("2/3");

  await page.getByTitle("替换").click();
  await page.getByPlaceholder("替换为").fill("beta");
  await page.locator(".replace-row .text-button").first().click();
  await expect(page.locator(".find-count")).toHaveText(/^[12]\/2$/);
  await expect(page.locator(".markdown-prose")).toContainText("alpha beta");
  await expect(page.locator(".markdown-prose")).toContainText("ALPHA");
});

test("renders math, Mermaid and local images and exports self-contained themed HTML", async ({ page }) => {
  const source = [
    "# Formula",
    "",
    "Inline $E=mc^2$.",
    "",
    "$$",
    "x^2 + y^2",
    "$$",
    "",
    "```mermaid",
    "graph TD",
    "A-->B",
    "```",
    "",
    "![diagram](./assets/a.png)",
    ""
  ].join("\n");
  await installMock(page, {
    files: { "/tmp/doc.md": source },
    pendingPaths: ["/tmp/doc.md"]
  });

  await page.goto("/");
  await expect(page.locator(".markdown-prose .katex").first()).toBeVisible();
  await expect(page.locator(".mermaid-diagram svg")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("img.document-image")).toHaveAttribute(
    "src",
    /^inkfinch-asset:\/\/local\/\?path=/
  );

  await page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { nextSavePath: string | null } }).__inkfinchState;
    state.nextSavePath = "/tmp/export.html";
    const menu = (window as unknown as { __inkfinchState: { menu: ((payload: { action: string }) => void) | null } }).__inkfinchState.menu;
    menu?.({ action: "export" });
  });
  await page.getByRole("button", { name: /HTML/ }).click();
  await page.getByRole("button", { name: "导出", exact: true }).click();

  await expect.poll(async () => page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { exported: unknown[] } }).__inkfinchState;
    return state.exported.length;
  })).toBe(1);
  const exported = await page.evaluate(() => {
    const state = (window as unknown as { __inkfinchState: { exported: Array<{ content: string }> } }).__inkfinchState;
    return state.exported[0].content;
  });
  expect(exported).toContain('class="katex"');
  expect(exported).toContain("data-theme=\"github\"");
  expect(exported).toContain("mermaid-rendered");
  expect(exported).toContain("data:image/png;base64,AAAA");
});
