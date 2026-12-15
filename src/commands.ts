export type FormatCommand =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "code"
  | "link"
  | "highlight"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"
  | "paragraph"
  | "blockquote"
  | "codeBlock"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "horizontalRule"
  | "clearFormat";

export type AppCommand =
  | { type: "new" }
  | { type: "newTab" }
  | { type: "open" }
  | { type: "openFolder" }
  | { type: "save" }
  | { type: "saveAs" }
  | { type: "closeTab" }
  | { type: "closeWindow" }
  | { type: "closeAll" }
  | { type: "find" }
  | { type: "replace" }
  | { type: "preferences" }
  | { type: "mathBlock" }
  | { type: "image" }
  | { type: "format"; command: FormatCommand }
  | { type: "toggleSource" }
  | { type: "toggleSidebar" };
