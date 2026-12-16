import { marked } from "marked";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import katex from "katex";
import DOMPurify from "dompurify";
import katexCss from "katex/dist/katex.min.css?raw";
import themesCss from "../styles/themes.css?raw";
import { FileEntry } from "../types";

marked.use({
  gfm: true,
  breaks: false
});

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const escapeAttribute = (value: string) => escapeHtml(value).replaceAll("'", "&#39;");

const FALLBACK_THEME_CSS = `
[data-theme="gothic"]{--bg:#fcfcfc;--panel:#f6f6f6;--text:#111111}
[data-theme="gothic"] .markdown-prose{max-width:min(var(--content-width),914px);color:#111;font-family:"Century Gothic","Yu Gothic","PingFang SC",sans-serif;font-weight:300}
[data-theme="gothic"] .markdown-prose h1,[data-theme="gothic"] .markdown-prose h2{padding:0 30px;border:0;font-weight:400;text-align:center;text-transform:uppercase}
[data-theme="gothic"] .markdown-prose h1{margin-top:2.5rem;font-size:2.4em;line-height:2.6rem}
[data-theme="gothic"] .markdown-prose h2{margin-top:2.4rem;font-size:1.65em}
[data-theme="newsprint"]{--bg:#f3f2ee;--panel:#ecebe5;--text:#1f0909;--border:#dcd8ce}
[data-theme="newsprint"] .markdown-prose{max-width:min(var(--content-width),640px);color:#1f0909;font-family:"Times New Roman","Songti SC",serif;line-height:1.55}
[data-theme="newsprint"] .markdown-prose h1,[data-theme="newsprint"] .markdown-prose h2,[data-theme="newsprint"] .markdown-prose h3{border:0}
[data-theme="newsprint"] .markdown-prose h1{margin-top:2em;padding-bottom:.45em;border-bottom:1px solid;font-size:1.9em}
[data-theme="newsprint"] .markdown-prose h2{margin-top:2.3em;font-size:1.35em}
[data-theme="newsprint"] .markdown-prose h3{font-size:1.15em;font-weight:400}
[data-theme="newsprint"] .markdown-prose blockquote{color:#5f4b44;border-left-color:#918a80}
[data-theme="night"]{--bg: #363b40;--panel:#2e3033;--text:#d4d7db;--muted:#9da2a9;--border:#4b4e53;--hover:#42464b;--selected:#494e55}
[data-theme="night"] .markdown-prose{max-width:min(var(--content-width),914px);color:#b8bfc6;font-family:"Helvetica Neue","PingFang SC",sans-serif}
[data-theme="night"] .markdown-prose h1,[data-theme="night"] .markdown-prose h2,[data-theme="night"] .markdown-prose h3,[data-theme="night"] .markdown-prose h4{border:0;color:#dedede;font-family:"Lucida Grande","PingFang SC",sans-serif}
[data-theme="night"] .markdown-prose h1{font-size:2.5rem;font-weight:400}
[data-theme="night"] .markdown-prose h2{font-size:1.63rem;font-weight:700}
[data-theme="night"] .markdown-prose code,[data-theme="night"] .markdown-prose pre{border-color:#474a4f;background:#2c2f33;color:#c6cbd0}
[data-theme="night"] .markdown-prose table td,[data-theme="night"] .markdown-prose table th{border-color:#55595e}
[data-theme="night"] .markdown-prose table tr:nth-child(2n),[data-theme="night"] .markdown-prose table thead{background:#393e44}
[data-theme="night"] .markdown-prose a{color:#6dc1e7}
[data-theme="pixyll"] .markdown-prose{max-width:min(var(--content-width),914px);color:#333;font-family:Georgia,"Times New Roman","Songti SC",serif}
[data-theme="pixyll"] .markdown-prose h1,[data-theme="pixyll"] .markdown-prose h2,[data-theme="pixyll"] .markdown-prose h3{border:0;letter-spacing:0}
[data-theme="pixyll"] .markdown-prose h1{color:#277a99;font-size:2.25em}
[data-theme="pixyll"] .markdown-prose h2{font-size:1.75em}
[data-theme="pixyll"] .markdown-prose a{color:#277a99}
[data-theme="pixyll"] .markdown-prose blockquote{color:#69747a;border-left-color:#afbac0}
[data-theme="whitey"]{--bg:#fefefe}
[data-theme="whitey"] .markdown-prose{max-width:min(var(--content-width),960px);color:#333;font-family:Palatino,"Songti SC",serif;font-size:calc(var(--editor-font-size) + 2px);line-height:1.53;text-align:justify}
[data-theme="whitey"] .markdown-prose h1,[data-theme="whitey"] .markdown-prose h2,[data-theme="whitey"] .markdown-prose h3{border:0;font-weight:400;text-align:center}
[data-theme="whitey"] .markdown-prose h1{font-size:2.7em}
[data-theme="whitey"] .markdown-prose h2{font-size:1.6em}
[data-theme="whitey"] .markdown-prose h2::after{display:block;width:100px;height:1px;margin:7px auto 0;content:"";background:currentColor}
[data-theme="whitey"] .markdown-prose h3{font-size:1.22em;font-style:italic}
[data-theme="whitey"] .markdown-prose code,[data-theme="whitey"] .markdown-prose pre{border-color:#ddd;background:#fff}
`;

const FALLBACK_KATEX_CSS = `
.katex{font:normal 1.21em KaTeX_Main,Times New Roman,serif;line-height:1.2;text-indent:0;text-rendering:auto}
.katex-display{display:block;margin:1em 0;text-align:center}
.katex .katex-html{display:inline-block;position:relative}
.katex .mord{display:inline-block}
.katex .vlist{display:inline-block;position:relative}
.katex .vlist>span{display:block;position:relative}
.katex .vlist>span>span{display:inline-block}
.katex .msupsub{text-align:left}
.katex .frac-line{border-bottom-style:solid;display:inline-block;width:100%}
`;

const unescapeHtml = (value: string) =>
  value
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<")
    .replaceAll("&amp;", "&");

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function createInlineMathPlaceholder(latex: string, display: boolean): string {
  const displayAttr = display ? ' data-display="true"' : "";
  return `<span data-type="inline-math" data-latex="${escapeAttribute(latex)}"${displayAttr}></span>`;
}

function protectInlineMath(text: string): string {
  let output = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "\\") {
      output += text.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (char === "`") {
      let runLength = 1;
      while (text[index + runLength] === "`") runLength += 1;
      const fence = "`".repeat(runLength);
      const close = text.indexOf(fence, index + runLength);
      if (close >= 0) {
        output += text.slice(index, close + runLength);
        index = close + runLength;
        continue;
      }
      output += text.slice(index, index + runLength);
      index += runLength;
      continue;
    }
    if (char === "$" && text[index + 1] === "$") {
      const close = text.indexOf("$$", index + 2);
      if (close > index + 2) {
        const latex = text.slice(index + 2, close);
        if (latex.trim()) {
          output += createInlineMathPlaceholder(latex, true);
          index = close + 2;
          continue;
        }
      }
    } else if (char === "$" && index + 1 < text.length && !/\s/.test(text[index + 1])) {
      let cursor = index + 1;
      let close = -1;
      while (cursor < text.length) {
        if (text[cursor] === "\\") {
          cursor += 2;
          continue;
        }
        if (text[cursor] === "`") break;
        if (
          text[cursor] === "$" &&
          text[cursor - 1] !== "\\" &&
          text[cursor + 1] !== "$" &&
          !/\s/.test(text[cursor - 1])
        ) {
          close = cursor;
          break;
        }
        cursor += 1;
      }
      if (close > index + 1) {
        const latex = text.slice(index + 1, close);
        if (latex.trim()) {
          output += createInlineMathPlaceholder(latex, false);
          index = close + 1;
          continue;
        }
      }
    }
    output += char;
    index += 1;
  }
  return output;
}

const MATH_BLOCK_PATTERN = /<div\s+data-type="math-block"\s+data-latex="([^"]*)"\s*><\/div>/g;
const INLINE_MATH_PATTERN = /<span\s+data-type="inline-math"([^>]*)><\/span>/g;

function extractMathPlaceholders(html: string): {
  html: string;
  placeholders: Array<{ token: string; latex: string; display: boolean; block: boolean }>;
} {
  const placeholders: Array<{ token: string; latex: string; display: boolean; block: boolean }> = [];
  let nextHtml = html.replace(MATH_BLOCK_PATTERN, (_match, latex: string) => {
    const token = `\uE000INKFINCH_MATH_${placeholders.length}\uE001`;
    placeholders.push({ token, latex: unescapeHtml(latex), display: true, block: true });
    return token;
  });
  nextHtml = nextHtml.replace(INLINE_MATH_PATTERN, (match, attributes: string) => {
    const latex = /\bdata-latex="([^"]*)"/.exec(attributes)?.[1];
    if (latex === undefined) return match;
    const token = `\uE000INKFINCH_MATH_${placeholders.length}\uE001`;
    placeholders.push({
      token,
      latex: unescapeHtml(latex),
      display: /\bdata-display="true"/.test(attributes),
      block: false
    });
    return token;
  });
  return { html: nextHtml, placeholders };
}

function renderKatex(latex: string, display: boolean): string {
  try {
    return katex.renderToString(latex, {
      displayMode: display,
      throwOnError: false,
      strict: "ignore"
    });
  } catch {
    return escapeHtml(latex);
  }
}

export function sanitizeUserHtml(html: string): string {
  const purifier = DOMPurify as unknown as {
    sanitize?: (dirty: string, config?: Record<string, unknown>) => string;
  };
  let instance = typeof purifier.sanitize === "function" ? purifier : null;
  if (!instance && typeof window !== "undefined" && typeof purifier === "function") {
    instance = (purifier as unknown as (root: Window) => typeof purifier)(window);
  }
  if (instance?.sanitize) {
    return instance.sanitize(html, {
      FORBID_TAGS: [
        "script",
        "style",
        "iframe",
        "object",
        "embed",
        "form",
        "input",
        "textarea",
        "select",
        "option",
        "button",
        "link",
        "meta",
        "base"
      ],
      FORBID_ATTR: ["style"],
      ALLOW_DATA_ATTR: true,
      ADD_ATTR: ["target", "rel"]
    });
  }
  return html
    .replace(/<(script|style|iframe|object|embed|link|meta|base|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|iframe|object|embed|link|meta|base|form)\b[^>]*\/?>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+(href|src)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, "");
}

export function markdownToHtml(markdown: string): string {
  const source = markdown.replace(/\r\n?/g, "\n");
  const lines = source.split("\n");
  const output: string[] = [];
  let index = 0;
  let inRawBlock = false;

  while (index < lines.length) {
    const line = lines[index];
    const fence = !inRawBlock && line.match(/^\s*(`{3,}|~{3,})\s*([\w+-]*)(?:\s+.*)?$/);
    if (fence) {
      const marker = fence[1];
      const fenceChar = marker[0];
      const fenceLength = marker.length;
      const language = fence[2] || "";
      const code: string[] = [];
      index += 1;
      const closeFence = new RegExp(`^\\s*${escapeRegExp(fenceChar)}{${fenceLength},}\\s*$`);
      while (index < lines.length && !closeFence.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += index < lines.length ? 1 : 0;
      output.push(
        `<pre data-language="${escapeAttribute(language)}"><code${language ? ` class="language-${escapeAttribute(language)}"` : ""}>${escapeHtml(code.join("\n"))}</code></pre>`
      );
      continue;
    }

    const math = !inRawBlock && line.match(/^\s*\$\$\s*$/);
    if (math) {
      const formula: string[] = [];
      let closeIndex = index + 1;
      while (closeIndex < lines.length && !/^\s*\$\$\s*$/.test(lines[closeIndex])) {
        closeIndex += 1;
      }
      if (closeIndex >= lines.length) {
        output.push(line);
        index += 1;
        continue;
      }
      index += 1;
      while (index < closeIndex) {
        formula.push(lines[index]);
        index += 1;
      }
      index += 1;
      output.push(`<div data-type="math-block" data-latex="${escapeAttribute(formula.join("\n"))}"></div>`);
      continue;
    }

    const singleLineMath = !inRawBlock && line.match(/^\s*\$\$([^$\n]+?)\$\$\s*$/);
    if (singleLineMath) {
      output.push(
        `<div data-type="math-block" data-latex="${escapeAttribute(singleLineMath[1].trim())}"></div>`
      );
      index += 1;
      continue;
    }

    if (!inRawBlock && /<(script|style)\b/i.test(line)) {
      inRawBlock = !/<\/(script|style)\s*>/i.test(line);
      output.push(line);
      index += 1;
      continue;
    }
    if (inRawBlock) {
      if (/<\/(script|style)\s*>/i.test(line)) inRawBlock = false;
      output.push(line);
      index += 1;
      continue;
    }

    if (line.startsWith("|") && index + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[index + 1])) {
      const rows: string[][] = [];
      const header = splitTableRow(line);
      index += 2;
      while (index < lines.length && lines[index].includes("|")) {
        rows.push(splitTableRow(lines[index]));
        index += 1;
      }
      output.push(
        `<table><tbody><tr>${header.map((cell) => `<th>${marked.parseInline(protectInlineMath(cell.trim()))}</th>`).join("")}</tr>${rows
          .map((row) => `<tr>${row.map((cell) => `<td>${marked.parseInline(protectInlineMath(cell.trim()))}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`
      );
      continue;
    }

    const task = line.match(/^(\s*)[-*+] \[([ xX])\]\s+(.*)$/);
    if (task) {
      const items: Array<{ checked: boolean; text: string }> = [];
      while (index < lines.length) {
        const match = lines[index].match(/^(\s*)[-*+] \[([ xX])\]\s+(.*)$/);
        if (!match) break;
        items.push({ checked: match[2].toLowerCase() === "x", text: match[3] });
        index += 1;
      }
      output.push(
        `<ul data-type="taskList">${items
          .map(
            (entry) =>
              `<li data-type="taskItem" data-checked="${entry.checked}"><p>${marked.parseInline(protectInlineMath(entry.text))}</p></li>`
          )
          .join("")}</ul>`
      );
      continue;
    }

    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      output.push("<hr>");
      index += 1;
      continue;
    }
    output.push(protectInlineMath(line));
    index += 1;
  }

  return marked.parse(output.join("\n"), { async: false }) as string;
}

export function renderMarkdownDocument(markdown: string): string {
  const extracted = extractMathPlaceholders(markdownToHtml(markdown));
  let html = sanitizeUserHtml(extracted.html);
  for (const placeholder of extracted.placeholders) {
    const rendered = renderKatex(placeholder.latex, placeholder.display);
    const wrapperClass = placeholder.display ? "display-math" : "inline-math";
    const tag = placeholder.block ? "div" : "span";
    const replacement = `<${tag} class="${wrapperClass}">${rendered}</${tag}>`;
    html = html.replaceAll(placeholder.token, replacement);
  }
  return html;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|");
}

const turndown = new TurndownService({
  headingStyle: "atx",
  hr: "---",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  fence: "```",
  emDelimiter: "*",
  strongDelimiter: "**",
  linkStyle: "inlined"
});
turndown.use(gfm);
turndown.addRule("taskList", {
  filter: (node) =>
    node.nodeName === "LI" &&
    (node as HTMLElement).getAttribute("data-type") === "taskItem",
  replacement: (content, node) => {
    const element = node as HTMLElement;
    const checked = element.getAttribute("data-checked") === "true";
    return `- [${checked ? "x" : " "}] ${content.replace(/^\s+|\s+$/g, "")}\n`;
  }
});
turndown.addRule("underline", {
  filter: ["u"],
  replacement: (content) => `<u>${content}</u>`
});
turndown.addRule("highlight", {
  filter: ["mark"],
  replacement: (content) => `==${content}==`
});
turndown.addRule("mathBlock", {
  filter: (node) =>
    node.nodeName === "DIV" && (node as HTMLElement).hasAttribute("data-latex"),
  replacement: (_content, node) => `$$\n${(node as HTMLElement).getAttribute("data-latex") || ""}\n$$\n`
});
turndown.addRule("inlineMath", {
  filter: (node) =>
    node.nodeName === "SPAN" &&
    ((node as HTMLElement).hasAttribute("data-latex") ||
      (node as HTMLElement).classList.contains("inline-math")),
  replacement: (_content, node) => {
    const element = node as HTMLElement;
    const latex = element.getAttribute("data-latex") || element.textContent || "";
    return `$${latex}$`;
  }
});
turndown.addRule("fencedCode", {
  filter: (node) => node.nodeName === "PRE",
  replacement: (_content, node) => {
    const element = node as HTMLElement;
    const code = element.querySelector("code")?.textContent || "";
    const language = element.getAttribute("data-language") || "";
    return `\n\`\`\`${language}\n${code}\n\`\`\`\n`;
  }
});

export function htmlToMarkdown(html: string): string {
  return turndown.turndown(html).replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

export function documentHtml(
  title: string,
  body: string,
  theme: string,
  contentWidth: number,
  fontSize: number
): string {
  const allowedThemes = new Set(["github", "gothic", "newsprint", "night", "pixyll", "whitey"]);
  const normalizedTheme = allowedThemes.has(theme.toLowerCase()) ? theme.toLowerCase() : "github";
  const dark = normalizedTheme === "night";
  const resolvedThemeCss = themesCss.trim() ? themesCss : FALLBACK_THEME_CSS;
  const resolvedKatexCss = katexCss.trim() ? katexCss : FALLBACK_KATEX_CSS;
  const baseCss = `
:root{--content-width:${contentWidth}px;--editor-font-size:${fontSize}px;--bg:#ffffff;--panel:#f7f7f7;--text:#333333;--muted:#8a8a8e;--border:#e7e7e7;--hover:#ededed;--accent:#3279d7;color-scheme:light dark}
:root[data-dark="true"]{--bg:#363b40;--panel:#2e3033;--text:#d4d7db;--muted:#9da2a9;--border:#4b4e53;--hover:#42464b;--accent:#6dc1e7;color-scheme:dark}
html,body{margin:0;padding:0;background:var(--bg);color:var(--text)}
body{font:${fontSize}px/1.6 "Open Sans","PingFang SC","Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased}
.markdown-prose{width:100%;max-width:var(--content-width);margin:0 auto;padding:48px 34px 90px;box-sizing:border-box;color:var(--text);font-size:var(--editor-font-size);line-height:1.6;overflow-wrap:break-word}
.markdown-prose h1,.markdown-prose h2,.markdown-prose h3,.markdown-prose h4,.markdown-prose h5,.markdown-prose h6{font-weight:700;line-height:1.3}
.markdown-prose h1,.markdown-prose h2{border-bottom:1px solid #eee;padding-bottom:.3em}
.markdown-prose h1{font-size:2.25em}.markdown-prose h2{font-size:1.75em}.markdown-prose h3{font-size:1.5em}.markdown-prose h4{font-size:1.25em}
.markdown-prose p{margin:.8em 0}.markdown-prose a{color:#4183c4}.markdown-prose blockquote{margin:1em 0;padding:0 15px;color:#777;border-left:4px solid #dfe2e5}
.markdown-prose pre{background:#f8f8f8;border:1px solid #e7eaed;border-radius:3px;padding:12px 14px;overflow:auto;font:0.9em/1.5 Menlo,monospace}
.markdown-prose code{background:#f3f4f4;padding:1px 4px;border-radius:3px;font:0.9em Menlo,monospace}.markdown-prose pre code{padding:0;background:none}
.markdown-prose table{border-collapse:collapse;width:100%;margin:1em 0}.markdown-prose th,.markdown-prose td{border:1px solid #dfe2e5;padding:6px 13px;text-align:left}
.markdown-prose thead,.markdown-prose tr:nth-child(2n){background:#f8f8f8}
.markdown-prose hr{border:0;border-top:2px solid #e7e7e7;margin:16px 0}.markdown-prose img{max-width:100%;height:auto}
.markdown-prose ul[data-type="taskList"]{list-style:none;padding-left:0}.markdown-prose ul[data-type="taskList"] li{display:flex;gap:8px;align-items:flex-start}
.markdown-prose mark{background:#fff3a3}.markdown-prose .mermaid-rendered{text-align:center;margin:1.2em 0}.markdown-prose .mermaid-rendered svg{max-width:100%;height:auto}
.display-math{display:block;text-align:center;margin:1em 0;overflow-x:auto}.inline-math{display:inline-block}
@page{size:A4;margin:16mm}@media print{.markdown-prose{padding:0;max-width:none}}
`;
  return `<!doctype html>
<html lang="zh-CN" data-theme="${escapeAttribute(normalizedTheme)}" data-dark="${dark ? "true" : "false"}"><head><meta charset="utf-8"><meta name="color-scheme" content="${dark ? "dark" : "light"}"><title>${escapeHtml(title)}</title>
<style data-export-base>${baseCss}</style>
<style data-theme="${escapeAttribute(normalizedTheme)}">${resolvedThemeCss}</style>
<style data-katex>${resolvedKatexCss}</style></head>
<body class="theme-${escapeAttribute(normalizedTheme)}"><article class="markdown-prose">${body}</article></body></html>`;
}

type MermaidBlock = {
  startLine: number;
  endLine: number;
  code: string;
  raw: string;
  fence: string;
};

function extractMermaidBlocks(markdown: string): MermaidBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MermaidBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const opening = lines[index].match(/^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$/);
    if (!opening) {
      index += 1;
      continue;
    }
    const fence = opening[1];
    const fenceChar = fence[0];
    const closePattern = new RegExp(`^\\s*${escapeRegExp(fenceChar)}{${fence.length},}\\s*$`);
    let end = index + 1;
    while (end < lines.length && !closePattern.test(lines[end])) end += 1;
    if (end >= lines.length) break;
    if (opening[2].toLowerCase() === "mermaid") {
      blocks.push({
        startLine: index,
        endLine: end,
        code: lines.slice(index + 1, end).join("\n"),
        raw: lines.slice(index, end + 1).join("\n"),
        fence
      });
    }
    index = end + 1;
  }
  return blocks;
}

async function renderMermaidSvgBlocks(
  markdown: string,
  dark: boolean
): Promise<Array<{ block: MermaidBlock; svg: string }>> {
  if (typeof document === "undefined") return [];
  const blocks = extractMermaidBlocks(markdown);
  if (!blocks.length) return [];
  let mermaidModule: typeof import("mermaid");
  try {
    mermaidModule = await import("mermaid");
  } catch {
    return [];
  }
  const mermaid = mermaidModule.default;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: dark ? "dark" : "default"
  });
  const rendered: Array<{ block: MermaidBlock; svg: string }> = [];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    try {
      const { svg } = await mermaid.render(
        `inkfinch-mermaid-export-${Date.now()}-${Math.random().toString(36).slice(2)}-${index}`,
        block.code
      );
      rendered.push({ block, svg });
    } catch {
    }
  }
  return rendered;
}

export async function renderMermaidMarkdown(markdown: string, dark: boolean): Promise<string> {
  if (typeof document === "undefined") return markdown;
  const blocks = extractMermaidBlocks(markdown);
  if (!blocks.length) return markdown;
  const rendered = await renderMermaidSvgBlocks(markdown, dark);
  if (!rendered.length) return markdown;
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const byStart = new Map(rendered.map((entry) => [entry.block.startLine, entry]));
  const output: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const entry = byStart.get(index);
    if (entry) {
      output.push(`<div class="mermaid-rendered">\n${entry.svg}\n</div>`);
      index = entry.block.endLine;
      continue;
    }
    if (blocks.some((block) => block.startLine === index)) {
      const block = blocks.find((item) => item.startLine === index)!;
      output.push(...lines.slice(index, block.endLine + 1));
      index = block.endLine;
      continue;
    }
    output.push(lines[index]);
  }
  return output.join("\n");
}

export async function renderMarkdownDocumentAsync(markdown: string, dark: boolean): Promise<string> {
  if (typeof document === "undefined") return renderMarkdownDocument(markdown);
  const blocks = extractMermaidBlocks(markdown);
  if (!blocks.length) return renderMarkdownDocument(markdown);
  const rendered = await renderMermaidSvgBlocks(markdown, dark);
  if (!rendered.length) return renderMarkdownDocument(markdown);
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const tokenPrefix = `\uE000INKFINCH_MERMAID_${Math.random().toString(36).slice(2, 8)}_`;
  const replacements = new Map<string, string>();
  const byStart = new Map(rendered.map((entry) => [entry.block.startLine, entry]));
  const output: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const entry = byStart.get(index);
    if (entry) {
      if (output.length && output.at(-1) !== "") output.push("");
      const token = `${tokenPrefix}${replacements.size}\uE001`;
      replacements.set(token, `<div class="mermaid-rendered">\n${entry.svg}\n</div>`);
      output.push(token);
      output.push("");
      index = entry.block.endLine;
      continue;
    }
    if (blocks.some((block) => block.startLine === index)) {
      const block = blocks.find((item) => item.startLine === index)!;
      output.push(...lines.slice(index, block.endLine + 1));
      index = block.endLine;
      continue;
    }
    output.push(lines[index]);
  }
  let html = renderMarkdownDocument(output.join("\n"));
  for (const [token, replacement] of replacements) {
    html = html.replace(`<p>${token}</p>`, replacement).replaceAll(token, replacement);
  }
  return html;
}

export function flattenFiles(entries: FileEntry[], result: FileEntry[] = []): FileEntry[] {
  for (const entry of entries) {
    result.push(entry);
    if (entry.children) flattenFiles(entry.children, result);
  }
  return result;
}

export function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function wordCount(markdown: string): number {
  const text = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/[#>*_~\-|]/g, " ")
    .trim();
  const chinese = text.match(/[\u3400-\u9fff]/g)?.length || 0;
  const latin = text.replace(/[\u3400-\u9fff]/g, " ").match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length || 0;
  return chinese + latin;
}

export function readingMinutes(words: number): number {
  return Math.max(1, Math.ceil(words / 250));
}

export function lineNumberAt(source: string, offset: number): number {
  return source.slice(0, offset).split("\n").length;
}

export function searchSource(source: string, query: string): Array<{ line: number; text: string; index: number }> {
  if (!query.trim()) return [];
  const lower = query.toLocaleLowerCase();
  return source
    .split("\n")
    .map((text, index) => ({ line: index + 1, text, index: text.toLocaleLowerCase().indexOf(lower) }))
    .filter((item) => item.index >= 0);
}
