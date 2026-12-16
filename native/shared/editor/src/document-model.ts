import {
  fileUrlToPath,
  isRemoteOrSpecialUrl,
  resolveAssetPath
} from "../../../../src/lib/paths";
import {
  findSourceMatches,
  replaceAllSourceMatches,
  replaceSourceMatch
} from "../../../../src/lib/search";
import { normalizeTheme, resolveTheme } from "../../../../src/lib/theme";
import type { OutlineItem, ThemeName } from "../../../../src/types";

export function normalizeLoadedMarkdown(source: string): string {
  return source.replace(/\r\n?/g, "\n");
}

export function extractOutline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  let headingIndex = 0;
  let fence: { char: string; length: number } | null = null;
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (fence) {
      const closing = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    const opening = line.match(/^\s*(`{3,}|~{3,})/);
    if (opening) {
      fence = { char: opening[1][0], length: opening[1].length };
      continue;
    }
    const match = line.match(/^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
    if (!match) continue;
    const text = match[2].trim();
    if (!text) continue;
    const currentIndex = headingIndex;
    headingIndex += 1;
    items.push({
      id: `heading-${index}-${slug(text)}`,
      line: index + 1,
      headingIndex: currentIndex,
      level: match[1].length,
      text: text.replace(/[*_~`[\]]/g, "")
    });
  }
  return items;
}

export function replaceMarkdown(
  source: string,
  query: string,
  replacement: string,
  occurrenceIndex = 0,
  all = false
): { markdown: string; count: number; occurrenceIndex: number; replaced: boolean } {
  if (!query) return { markdown: source, count: 0, occurrenceIndex: -1, replaced: false };
  if (all) {
    const result = replaceAllSourceMatches(source, query, replacement);
    return {
      markdown: result.next,
      count: result.count,
      occurrenceIndex: -1,
      replaced: result.count > 0
    };
  }
  const matches = findSourceMatches(source, query);
  if (!matches.length) return { markdown: source, count: 0, occurrenceIndex: -1, replaced: false };
  const normalized = ((Math.trunc(occurrenceIndex) % matches.length) + matches.length) % matches.length;
  const result = replaceSourceMatch(source, query, replacement, normalized);
  return {
    markdown: result.next,
    count: matches.length - (result.replaced ? 1 : 0),
    occurrenceIndex: normalized,
    replaced: result.replaced
  };
}

export function localPathFromAssetSource(
  src: string,
  documentPath: string | null
): string | null {
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (/^inkfinch-asset:/i.test(trimmed)) {
    return decodeAssetUrlPath(trimmed);
  }
  if (/^https:\/\/inkfinch-asset\.local\//i.test(trimmed)) {
    return decodeAssetUrlPath(trimmed);
  }
  if (/^file:\/\//i.test(trimmed)) {
    return fileUrlToPath(trimmed);
  }
  if (isRemoteOrSpecialUrl(trimmed) || /^(?:data|blob):/i.test(trimmed)) return null;
  return resolveAssetPath(documentPath, trimmed);
}

function decodeAssetUrlPath(value: string): string | null {
  try {
    const parsed = new URL(value);
    return parsed.searchParams.get("path");
  } catch {
    const match = /[?&]path=([^&]+)/.exec(value);
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  }
}

export function normalizeNativeTheme(value: string | undefined): ThemeName {
  return normalizeTheme(value);
}

export function resolveNativeTheme(
  theme: string | undefined,
  followSystem: boolean,
  systemDark: boolean
): ThemeName {
  return resolveTheme(normalizeTheme(theme), followSystem, systemDark);
}

export function fileNameFromPath(filePath: string | null): string {
  if (!filePath) return "未命名.md";
  return filePath.split(/[\\/]/).filter(Boolean).at(-1) || filePath;
}

export function extensionForMimeType(mimeType: string): string {
  const subtype = mimeType.split("/")[1]?.split(";")[0]?.trim().toLowerCase() || "";
  if (subtype === "jpeg") return "jpg";
  if (subtype === "svg+xml") return "svg";
  if (subtype) return subtype.replace(/[^a-z0-9]/g, "") || "png";
  return "png";
}

export function pastedImageName(fileName: string, mimeType: string): {
  name: string;
  extension: string;
} {
  const extension = extensionForMimeType(mimeType);
  const base = fileName.trim();
  if (base) {
    const match = /\.([A-Za-z0-9]+)$/.exec(base);
    if (match) return { name: base.replace(/[\\/]/g, "_"), extension: match[1].toLowerCase() };
  }
  return {
    name: `image-${Date.now().toString(36)}.${extension}`,
    extension
  };
}

export function dataUrlToBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^\w\u3400-\u9fff]+/g, "-").replace(/^-|-$/g, "");
}
