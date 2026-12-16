const REMOTE_OR_SPECIAL_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

export function isRemoteOrSpecialUrl(value: string): boolean {
  const trimmed = value.trim();
  if (/^[A-Za-z]:/.test(trimmed)) return false;
  return REMOTE_OR_SPECIAL_URL.test(trimmed);
}

export function isAbsolutePath(value: string): boolean {
  return /^\//.test(value) || /^[A-Za-z]:[\\/]/.test(value) || /^\\\\/.test(value);
}

export function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, "/");
}

export function dirnamePortable(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  if (index < 0) return "";
  if (index === 0) return filePath.includes("\\") ? "\\" : "/";
  if (/^[A-Za-z]:$/.test(normalized.slice(0, index))) {
    return filePath.includes("\\") ? `${normalized.slice(0, index)}\\` : `${normalized.slice(0, index)}/`;
  }
  const directory = normalized.slice(0, index);
  return filePath.includes("\\") ? directory.replace(/\//g, "\\") : directory;
}

export function resolvePortablePath(baseDirectory: string, relativePath: string): string {
  const usesBackslash = baseDirectory.includes("\\");
  const base = normalizeSlashes(baseDirectory);
  const prefixMatch = base.match(/^[A-Za-z]:/);
  const drive = prefixMatch?.[0] || "";
  const isUnc = base.startsWith("//");
  const isPosixAbsolute = base.startsWith("/") && !isUnc;
  const combined = `${base.replace(/\/+$/, "")}/${normalizeSlashes(relativePath)}`;
  const parts = combined.split("/");
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (resolved.length && resolved.at(-1) !== "..") resolved.pop();
      else if (!isPosixAbsolute && !drive) resolved.push("..");
      continue;
    }
    resolved.push(part);
  }
  let joined = resolved.join("/");
  if (isPosixAbsolute) joined = `/${joined}`;
  else if (isUnc) joined = `//${joined}`;
  if (usesBackslash) return joined.replace(/\//g, "\\");
  return joined;
}

export function resolveAssetPath(documentPath: string | null, src: string): string | null {
  const trimmed = src.trim().replace(/^<|>$/g, "");
  if (!trimmed || isRemoteOrSpecialUrl(trimmed)) return null;
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }
  if (isAbsolutePath(decoded)) return decoded;
  if (!documentPath) return null;
  const directory = dirnamePortable(documentPath);
  if (!directory) return null;
  return resolvePortablePath(directory, decoded);
}

export function toAssetUrl(absolutePath: string): string {
  return `inkfinch-asset://local/?path=${encodeURIComponent(absolutePath)}`;
}

export function fileUrlToPath(value: string): string | null {
  if (!/^file:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    let pathname = decodeURIComponent(url.pathname);
    if (/^\/[A-Za-z]:/.test(pathname)) pathname = pathname.slice(1);
    if (url.host && url.host !== "localhost") {
      pathname = `//${url.host}${pathname}`;
    }
    return pathname;
  } catch {
    return null;
  }
}

export function parentDirectory(filePath: string): string {
  if (!filePath) return "";
  const separator = filePath.includes("\\") ? "\\" : "/";
  const parts = filePath.split(/[\\/]/);
  parts.pop();
  if (parts.length === 0) return ".";
  if (parts.length === 1 && parts[0] === "") return separator;
  if (parts.length === 1 && /^[A-Za-z]:$/.test(parts[0])) return `${parts[0]}${separator}`;
  return parts.join(separator) || separator;
}

export function pathBasename(filePath: string): string {
  return filePath.split(/[\\/]/).filter(Boolean).at(-1) || filePath;
}
