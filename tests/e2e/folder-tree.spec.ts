import { expect, test } from "@playwright/test";

const ROOT = "/tmp/inkfinch-folder-fixture/docs";
const FILE = `${ROOT}/手册/14-千川接口明细.md`;

test("follows the active document directory and reveals its full path", async ({ page }) => {
  await page.addInitScript(({ root, file }) => {
    const folders: Record<string, Array<{ name: string; path: string; type: string }>> = {
      [root]: [
        { name: "brand", path: `${root}/brand`, type: "folder" },
        { name: "手册", path: `${root}/手册`, type: "folder" }
      ],
      [`${root}/brand`]: [],
      [`${root}/手册`]: [
        { name: "01-登录权限与系统管理.md", path: `${root}/手册/01-登录权限与系统管理.md`, type: "file" },
        { name: "14-千川接口明细.md", path: file, type: "file" }
      ]
    };
    const originalReadFolder = (path: string) => ({
      path,
      name: path.split("/").at(-1),
      entries: folders[path] || []
    });
    const originalReadFile = (path: string) => ({
      path,
      name: path.split("/").at(-1),
      content: "# 14 · 千川接口明细\n\n正文"
    });
    const noopSubscription = () => () => undefined;
    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "darwin",
        getBootstrap: async () => ({
          settings: {
            recentFiles: [file],
            lastFile: file,
            lastFolder: root,
            preferences: { autoSave: false, restoreSession: true, sidebarView: "files" }
          },
          pendingPaths: [],
          platform: "darwin"
        }),
        saveSettings: async () => ({ ok: true }),
        readFile: async (path: string) => originalReadFile(path),
        resolveFilePath: async (path: string) => path,
        readFolder: async (path: string) => originalReadFolder(path),
        setDocumentEdited: () => undefined,
        setWindowTitle: async () => ({ ok: true }),
        onMenuAction: noopSubscription,
        onOpenPaths: noopSubscription,
        onBeforeClose: noopSubscription,
        confirmClose: () => undefined
      }
    });
  }, { root: ROOT, file: FILE });

  await page.goto("/");
  await expect(page.locator(".folder-row", { hasText: "手册" })).toBeVisible();
  await expect(page.locator(".markdown-row.active")).toContainText("14-千川接口明细.md");
  await expect(page.locator(".markdown-row", { hasText: "01-登录权限与系统管理.md" })).toBeVisible();
});

test("loads the folder tree from Windows-style paths", async ({ page }) => {
  const root = "C:\\Users\\inkfinch\\Documents\\docs";
  const file = `${root}\\手册\\14-千川接口明细.md`;
  await page.addInitScript(({ rootPath, filePath }) => {
    const folders: Record<string, Array<{ name: string; path: string; type: string }>> = {
      [rootPath]: [
        { name: "brand", path: `${rootPath}\\brand`, type: "folder" },
        { name: "手册", path: `${rootPath}\\手册`, type: "folder" }
      ],
      [`${rootPath}\\brand`]: [],
      [`${rootPath}\\手册`]: [
        { name: "01-登录权限与系统管理.md", path: `${rootPath}\\手册\\01-登录权限与系统管理.md`, type: "file" },
        { name: "14-千川接口明细.md", path: filePath, type: "file" }
      ]
    };
    const basename = (value: string) => value.split(/[\\/]/).filter(Boolean).at(-1) || value;
    const noopSubscription = () => () => undefined;
    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "win32",
        getBootstrap: async () => ({
          settings: {
            recentFiles: [filePath],
            lastFile: filePath,
            lastFolder: rootPath,
            preferences: {
              autoSave: false,
              restoreSession: true,
              sidebarView: "files",
              showSidebar: true
            }
          },
          pendingPaths: [],
          platform: "win32"
        }),
        saveSettings: async () => ({ ok: true }),
        readFile: async (path: string) => ({
          path,
          name: basename(path),
          content: "# 14 · 千川接口明细\n\n正文"
        }),
        resolveFilePath: async (path: string) => path,
        readFolder: async (path: string) => ({
          path,
          name: basename(path),
          entries: folders[path] || []
        }),
        setDocumentEdited: () => undefined,
        setWindowTitle: async () => ({ ok: true }),
        onMenuAction: noopSubscription,
        onOpenPaths: noopSubscription,
        onBeforeClose: noopSubscription,
        confirmClose: () => undefined,
        basename: async (path: string) => basename(path),
        dirname: async (path: string) => path.split(/[\\/]/).slice(0, -1).join("\\"),
        joinPath: async (...segments: string[]) => segments.join("\\")
      }
    });
  }, { rootPath: root, filePath: file });

  await page.goto("/");
  await expect(page.locator(".folder-row", { hasText: "手册" })).toBeVisible();
  await expect(page.locator(".markdown-row.active")).toContainText("14-千川接口明细.md");
});

test("derives the folder tree from a Windows document when no folder was saved", async ({ page }) => {
  const root = "C:\\Users\\inkfinch\\Documents\\docs";
  const file = `${root}\\手册\\01-登录权限与系统管理.md`;
  await page.addInitScript(({ rootPath, filePath }) => {
    const basename = (value: string) => value.split(/[\\/]/).filter(Boolean).at(-1) || value;
    const folders: Record<string, Array<{ name: string; path: string; type: string }>> = {
      [rootPath]: [{ name: "手册", path: `${rootPath}\\手册`, type: "folder" }],
      [`${rootPath}\\手册`]: [
        { name: "01-登录权限与系统管理.md", path: filePath, type: "file" },
        { name: "14-千川接口明细.md", path: `${rootPath}\\手册\\14-千川接口明细.md`, type: "file" }
      ]
    };
    const noopSubscription = () => () => undefined;
    Object.defineProperty(window, "inkfinch", {
      configurable: true,
      value: {
        platform: "win32",
        getBootstrap: async () => ({
          settings: {
            lastFile: filePath,
            preferences: {
              autoSave: false,
              restoreSession: true,
              sidebarView: "files",
              showSidebar: true
            }
          },
          pendingPaths: [filePath],
          platform: "win32"
        }),
        saveSettings: async () => ({ ok: true }),
        readFile: async (path: string) => ({
          path,
          name: basename(path),
          content: "# 01 · 登录、权限与系统管理\n\n正文"
        }),
        resolveFilePath: async (path: string) => path,
        readFolder: async (path: string) => ({
          path,
          name: basename(path),
          entries: folders[path] || []
        }),
        basename: async (path: string) => basename(path),
        dirname: async (path: string) => path.split(/[\\/]/).slice(0, -1).join("\\"),
        joinPath: async (...segments: string[]) => segments.join("\\"),
        setDocumentEdited: () => undefined,
        setWindowTitle: async () => ({ ok: true }),
        onMenuAction: noopSubscription,
        onOpenPaths: noopSubscription,
        onBeforeClose: noopSubscription,
        confirmClose: () => undefined
      }
    });
  }, { rootPath: root, filePath: file });

  await page.goto("/");
  await expect(page.locator(".folder-row", { hasText: "手册" })).toBeVisible();
  await expect(page.locator(".markdown-row.active")).toContainText("01-登录权限与系统管理.md");
});
