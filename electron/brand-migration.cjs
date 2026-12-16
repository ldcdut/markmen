const fs = require("node:fs");
const path = require("node:path");

function migrateLegacyDirectory(currentPath, legacyPath, fsImpl = fs) {
  const resolvedCurrent = path.resolve(currentPath);
  const resolvedLegacy = path.resolve(legacyPath);
  if (resolvedCurrent === resolvedLegacy) return "unchanged";
  if (fsImpl.existsSync(resolvedCurrent) || !fsImpl.existsSync(resolvedLegacy)) {
    return "unchanged";
  }

  const temporaryPath = `${resolvedCurrent}.migration-${process.pid}-${Date.now()}`;
  try {
    fsImpl.mkdirSync(path.dirname(resolvedCurrent), { recursive: true });
    fsImpl.cpSync(resolvedLegacy, temporaryPath, {
      recursive: true,
      force: false,
      errorOnExist: false,
      preserveTimestamps: true
    });
    fsImpl.renameSync(temporaryPath, resolvedCurrent);
    return "migrated";
  } catch (error) {
    try {
      if (fsImpl.existsSync(temporaryPath)) {
        fsImpl.rmSync(temporaryPath, { recursive: true, force: true });
      }
    } catch {}
    return { status: "failed", error };
  }
}

module.exports = {
  migrateLegacyDirectory
};
