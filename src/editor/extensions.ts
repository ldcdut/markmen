import { Node, mergeAttributes } from "@tiptap/core";
import CharacterCount from "@tiptap/extension-character-count";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Focus from "@tiptap/extension-focus";
import Highlight from "@tiptap/extension-highlight";
import Image, { type ImageOptions } from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import TextAlign from "@tiptap/extension-text-align";
import Typography from "@tiptap/extension-typography";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { createLowlight } from "lowlight";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import shell from "highlight.js/lib/languages/shell";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { CodeBlockView } from "./CodeBlockView";
import { InlineMathView, MathBlockView } from "./MathViews";
import {
  fileUrlToPath,
  isAbsolutePath,
  resolveAssetPath,
  toAssetUrl
} from "../lib/paths";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mathBlock: {
      insertMathBlock: () => ReturnType;
    };
  }
}

const lowlight = createLowlight();
lowlight.register({
  bash,
  css,
  diff,
  java,
  javascript,
  json,
  markdown,
  python,
  shell,
  sql,
  typescript,
  xml,
  yaml
});

export const InlineMath = Node.create({
  name: "inlineMath",
  inline: true,
  group: "inline",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-latex") ?? element.textContent ?? "",
        renderHTML: (attributes) => ({ "data-latex": attributes.latex })
      }
    };
  },
  parseHTML() {
    return [
      { tag: "span[data-type=\"inline-math\"]" },
      { tag: "span[data-type=\"math-inline\"]" },
      { tag: "span.math-inline" }
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-type": "inline-math",
        class: "math-inline"
      }),
      String(node.attrs.latex ?? "")
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(InlineMathView);
  },
  markdownTokenName: "inlineMath",
  parseMarkdown: (token, helpers) => {
    return helpers.createNode("inlineMath", { latex: token.text ?? "" });
  },
  renderMarkdown: (node) => {
    return `$${node.attrs?.latex ?? ""}$`;
  },
  markdownTokenizer: {
    name: "inlineMath",
    level: "inline",
    start: (src) => src.indexOf("$"),
    tokenize(src) {
      if (!src.startsWith("$") || src.startsWith("$$")) return;
      const match = /^\$(?!\$)([^\s$](?:[^$\r\n]*?[^\s$])?)\$(?!\$)/.exec(src);
      if (!match) return;
      return {
        type: "inlineMath",
        raw: match[0],
        text: match[1]
      };
    }
  }
});

export const MathBlock = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-latex") ?? element.textContent ?? "",
        renderHTML: (attributes) => ({ "data-latex": attributes.latex })
      }
    };
  },
  parseHTML() {
    return [
      { tag: "div[data-type=\"math-block\"]" },
      { tag: "div[data-latex]" }
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "math-block",
        class: "display-math"
      }),
      String(node.attrs.latex ?? "")
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathBlockView);
  },
  addCommands() {
    return {
      insertMathBlock:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: "mathBlock", attrs: { latex: "" } })
    };
  },
  markdownTokenName: "mathBlock",
  parseMarkdown: (token, helpers) => {
    return helpers.createNode("mathBlock", { latex: token.text ?? "" });
  },
  renderMarkdown: (node) => {
    const latex = String(node.attrs?.latex ?? "");
    return `$$\n${latex}\n$$`;
  },
  markdownTokenizer: {
    name: "mathBlock",
    level: "block",
    start: (src) => src.indexOf("$$"),
    tokenize(src) {
      if (!src.startsWith("$$")) return;
      const multiline = /^\$\$[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?\$\$[ \t]*(?:\r?\n|$)/.exec(src);
      if (multiline) {
        return {
          type: "mathBlock",
          raw: multiline[0],
          text: multiline[1]
        };
      }
      const single = /^\$\$([^\r\n$]+?)\$\$[ \t]*(?:\r?\n|$)/.exec(src);
      if (!single) return;
      return {
        type: "mathBlock",
        raw: single[0],
        text: single[1]
      };
    }
  }
});

type AppImageOptions = ImageOptions & {
  getDocumentPath: () => string | null;
  resolveAssetUrl: (absolutePath: string) => string;
};

function resolveImageSource(
  src: string,
  documentPath: string | null,
  resolveAssetUrl: (absolutePath: string) => string
): string {
  if (!src) return src;
  if (/^(?:https?:|data:|blob:|inkfinch-asset:)/i.test(src)) return src;
  if (/^file:\/\//i.test(src)) {
    const filePath = fileUrlToPath(src);
    return filePath ? resolveAssetUrl(filePath) : src;
  }
  if (isAbsolutePath(src)) return resolveAssetUrl(src);
  const assetPath = resolveAssetPath(documentPath, src);
  return assetPath ? resolveAssetUrl(assetPath) : src;
}

const AppImage = Image.extend<AppImageOptions>({
  addOptions() {
    const parent = this.parent?.();
    return {
      inline: false,
      allowBase64: true,
      HTMLAttributes: {},
      resize: false,
      ...(parent ?? {}),
      getDocumentPath: () => null,
      resolveAssetUrl: toAssetUrl
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    const src = String(node.attrs.src ?? "");
    const displaySrc = resolveImageSource(
      src,
      this.options.getDocumentPath(),
      this.options.resolveAssetUrl
    );
    return [
      "img",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        src: displaySrc
      })
    ];
  },
  renderMarkdown: (node) => {
    const src = String(node.attrs?.src ?? "");
    const alt = String(node.attrs?.alt ?? "");
    const title = String(node.attrs?.title ?? "");
    const destination = /\s/.test(src) && !src.startsWith("<") ? `<${src}>` : src;
    return title ? `![${alt}](${destination} "${title}")` : `![${alt}](${destination})`;
  }
});

const MermaidCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  }
});

const QuoteTypography = Typography.configure({
  emDash: false,
  ellipsis: false,
  leftArrow: false,
  rightArrow: false,
  copyright: false,
  trademark: false,
  servicemark: false,
  registeredTrademark: false,
  oneHalf: false,
  oneQuarter: false,
  threeQuarters: false,
  plusMinus: false,
  notEqual: false,
  laquo: false,
  raquo: false,
  multiplication: false,
  superscriptTwo: false,
  superscriptThree: false,
  openDoubleQuote: "“",
  closeDoubleQuote: "”",
  openSingleQuote: "‘",
  closeSingleQuote: "’"
} as never);

export type EditorExtensionOptions = {
  smartQuotes?: boolean;
  getDocumentPath?: () => string | null;
  resolveAssetUrl?: (absolutePath: string) => string;
};

export function createEditorExtensions(options: EditorExtensionOptions = {}) {
  const getDocumentPath = options.getDocumentPath ?? (() => null);
  const resolveAssetUrl = options.resolveAssetUrl ?? toAssetUrl;
  return [
    StarterKit.configure({
      codeBlock: false,
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: "https",
        HTMLAttributes: {
          rel: "noopener noreferrer",
          target: "_blank"
        }
      }
    }),
    MermaidCodeBlock.configure({
      lowlight,
      defaultLanguage: "text",
      enableTabIndentation: true,
      tabSize: 2
    }),
    AppImage.configure({
      inline: false,
      allowBase64: true,
      HTMLAttributes: { class: "document-image" },
      getDocumentPath,
      resolveAssetUrl
    }),
    Table.configure({
      resizable: true,
      renderWrapper: true,
      HTMLAttributes: { class: "document-table" }
    }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight.configure({ multicolor: false }),
    Subscript,
    Superscript,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    ...(options.smartQuotes ? [QuoteTypography] : []),
    CharacterCount,
    InlineMath,
    MathBlock,
    Markdown.configure({
      indentation: { style: "space", size: 2 },
      markedOptions: { gfm: true, breaks: false }
    }),
    Focus.configure({ className: "has-focus", mode: "deepest" }),
    Placeholder.configure({
      placeholder: "",
      showOnlyCurrent: false
    })
  ];
}

export const editorExtensions = createEditorExtensions();

export { lowlight };
