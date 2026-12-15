export type SourceMatch = {
  line: number;
  column: number;
  index: number;
  length: number;
  offset: number;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findSourceMatches(source: string, query: string): SourceMatch[] {
  if (!query) return [];
  const pattern = new RegExp(escapeRegExp(query), "gi");
  const matches: SourceMatch[] = [];
  let lineOffset = 0;
  const lines = source.split("\n");
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(line)) !== null) {
      matches.push({
        line: lineIndex + 1,
        column: match.index + 1,
        index: match.index,
        length: match[0].length,
        offset: lineOffset + match.index
      });
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
    lineOffset += line.length + 1;
  }
  return matches;
}

export function replaceSourceMatch(
  source: string,
  query: string,
  replacement: string,
  matchIndex: number
): { next: string; replaced: boolean } {
  const matches = findSourceMatches(source, query);
  const target = matches[matchIndex];
  if (!target) return { next: source, replaced: false };
  return {
    next: source.slice(0, target.offset) + replacement + source.slice(target.offset + target.length),
    replaced: true
  };
}

export function replaceAllSourceMatches(
  source: string,
  query: string,
  replacement: string
): { next: string; count: number } {
  if (!query) return { next: source, count: 0 };
  const pattern = new RegExp(escapeRegExp(query), "gi");
  let count = 0;
  const next = source.replace(pattern, () => {
    count += 1;
    return replacement;
  });
  return { next, count };
}
