import { AppCommand } from "../commands";

function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") return true;
  if (target.closest(".markdown-prose")) return false;
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || Boolean(target.closest('[contenteditable="true"]')))
  );
}

export function commandFromKeyboard(event: KeyboardEvent): AppCommand | null {
  const commandKey = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  const code = event.code;
  const shift = event.shiftKey;
  const alt = event.altKey;

  if (!commandKey) {
    if (
      alt &&
      shift &&
      (code === "Digit5" || key === "5" || key === "%" || key === "∞")
    ) {
      return isEditableTarget(event.target) ? null : { type: "format", command: "strike" };
    }
    return null;
  }

  const letter = (name: string) =>
    key === name || (alt && code === `Key${name.toUpperCase()}`);

  let command: AppCommand | null = null;
  if (letter("n") && !shift && !alt) command = { type: "new" };
  else if (letter("t") && !shift && !alt) command = { type: "newTab" };
  else if (letter("o") && shift && !alt) command = { type: "openFolder" };
  else if (letter("o") && !shift && !alt) command = { type: "open" };
  else if (letter("s") && shift && !alt) command = { type: "saveAs" };
  else if (letter("s") && !shift && !alt) command = { type: "save" };
  else if (letter("w") && shift && !alt) command = { type: "closeAll" };
  else if (letter("w") && !shift && !alt) command = { type: "closeTab" };
  else if (letter("f") && alt && !shift) command = { type: "replace" };
  else if (letter("f") && !alt && !shift) command = { type: "find" };
  else if (key === "," && !shift && !alt) command = { type: "preferences" };
  else if (letter("b") && !shift && !alt) command = { type: "format", command: "bold" };
  else if (letter("i") && shift && !alt) command = { type: "image" };
  else if (letter("i") && !shift && !alt) command = { type: "format", command: "italic" };
  else if (letter("u") && !shift && !alt) command = { type: "format", command: "underline" };
  else if (letter("k") && shift && !alt) command = { type: "format", command: "codeBlock" };
  else if (letter("k") && !shift && !alt) command = { type: "format", command: "link" };
  else if (letter("m") && shift && !alt) command = { type: "mathBlock" };
  else if (letter("q") && shift && !alt) command = { type: "format", command: "blockquote" };
  else if (letter("x") && shift && !alt) command = { type: "format", command: "taskList" };
  else if (shift && !alt && (code === "BracketLeft" || key === "[" || key === "{")) {
    command = { type: "format", command: "orderedList" };
  } else if (shift && !alt && (code === "BracketRight" || key === "]" || key === "}")) {
    command = { type: "format", command: "bulletList" };
  } else if (!shift && !alt && (code === "Backquote" || key === "`")) {
    command = { type: "format", command: "code" };
  } else if (!shift && !alt && (code === "Backslash" || key === "\\")) {
    command = { type: "format", command: "clearFormat" };
  } else if (key === "1" && !shift && !alt) command = { type: "format", command: "heading1" };
  else if (key === "2" && !shift && !alt) command = { type: "format", command: "heading2" };
  else if (key === "3" && !shift && !alt) command = { type: "format", command: "heading3" };
  else if (key === "4" && !shift && !alt) command = { type: "format", command: "heading4" };
  else if (key === "5" && !shift && !alt) command = { type: "format", command: "heading5" };
  else if (key === "6" && !shift && !alt) command = { type: "format", command: "heading6" };
  else if (key === "0" && !shift && !alt) command = { type: "format", command: "paragraph" };
  else if (key === "/" && !shift && !alt) command = { type: "toggleSource" };
  else if (letter("l") && shift && !alt) command = { type: "toggleSidebar" };

  if (!command) return null;
  if (isEditableTarget(event.target)) {
    if (command.type === "format" || command.type === "mathBlock" || command.type === "image") {
      return null;
    }
  }
  return command;
}
