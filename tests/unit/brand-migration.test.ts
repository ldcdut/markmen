import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

type MigrationResult =
  | "unchanged"
  | "migrated"
  | { status: "failed"; error: unknown };

const require = createRequire(import.meta.url);
const { migrateLegacyDirectory } = require("../../electron/brand-migration.cjs") as {
  migrateLegacyDirectory: (currentPath: string, legacyPath: string) => MigrationResult;
};

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("Electron user data migration", () => {
  it("copies Markmen data into Inkfinch without deleting the legacy directory", () => {
    const root = mkdtempSync(join(tmpdir(), "inkfinch-migration-"));
    temporaryDirectories.push(root);
    const legacy = join(root, "Markmen");
    const current = join(root, "Inkfinch");
    mkdirSync(join(legacy, "Unsaved Assets"), { recursive: true });
    writeFileSync(join(legacy, "settings.json"), '{"theme":"night"}');
    writeFileSync(join(legacy, "Unsaved Assets", "image.png"), "legacy-image");

    expect(migrateLegacyDirectory(current, legacy)).toBe("migrated");
    expect(readFileSync(join(current, "settings.json"), "utf8")).toBe('{"theme":"night"}');
    expect(readFileSync(join(current, "Unsaved Assets", "image.png"), "utf8")).toBe("legacy-image");
    expect(readFileSync(join(legacy, "settings.json"), "utf8")).toBe('{"theme":"night"}');
  });

  it("does not overwrite an existing Inkfinch directory", () => {
    const root = mkdtempSync(join(tmpdir(), "inkfinch-migration-"));
    temporaryDirectories.push(root);
    const legacy = join(root, "Markmen");
    const current = join(root, "Inkfinch");
    mkdirSync(legacy);
    mkdirSync(current);
    writeFileSync(join(legacy, "settings.json"), "legacy");
    writeFileSync(join(current, "settings.json"), "current");

    expect(migrateLegacyDirectory(current, legacy)).toBe("unchanged");
    expect(readFileSync(join(current, "settings.json"), "utf8")).toBe("current");
    expect(readFileSync(join(legacy, "settings.json"), "utf8")).toBe("legacy");
  });

  it("is a no-op when the legacy directory is absent", () => {
    const root = mkdtempSync(join(tmpdir(), "inkfinch-migration-"));
    temporaryDirectories.push(root);
    const legacy = join(root, "Markmen");
    const current = join(root, "Inkfinch");

    expect(migrateLegacyDirectory(current, legacy)).toBe("unchanged");
  });
});
