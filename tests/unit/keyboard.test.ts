import { describe, expect, it } from "vitest";
import { commandFromKeyboard } from "../../src/lib/keyboard";

function keyEvent(overrides: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    key: "",
    code: "",
    target: null,
    ...overrides
  } as KeyboardEvent;
}

describe("keyboard shortcuts", () => {
  it("maps menu accelerators to renderer commands", () => {
    expect(commandFromKeyboard(keyEvent({ metaKey: true, shiftKey: true, key: "W", code: "KeyW" })))
      .toEqual({ type: "closeAll" });
    expect(commandFromKeyboard(keyEvent({ metaKey: true, key: ",", code: "Comma" })))
      .toEqual({ type: "preferences" });
    expect(commandFromKeyboard(keyEvent({ metaKey: true, shiftKey: true, key: "M", code: "KeyM" })))
      .toEqual({ type: "mathBlock" });
    expect(commandFromKeyboard(keyEvent({ ctrlKey: true, shiftKey: true, key: "K", code: "KeyK" })))
      .toEqual({ type: "format", command: "codeBlock" });
    expect(commandFromKeyboard(keyEvent({ metaKey: true, shiftKey: true, key: "I", code: "KeyI" })))
      .toEqual({ type: "image" });
    expect(commandFromKeyboard(keyEvent({ metaKey: true, shiftKey: true, key: "{", code: "BracketLeft" })))
      .toEqual({ type: "format", command: "orderedList" });
    expect(commandFromKeyboard(keyEvent({ metaKey: true, shiftKey: true, key: "}", code: "BracketRight" })))
      .toEqual({ type: "format", command: "bulletList" });
  });

  it("supports the strike-through accelerator and control key variants", () => {
    expect(commandFromKeyboard(keyEvent({ altKey: true, shiftKey: true, key: "∞", code: "Digit5" })))
      .toEqual({ type: "format", command: "strike" });
    expect(commandFromKeyboard(keyEvent({ ctrlKey: true, key: "s", code: "KeyS" })))
      .toEqual({ type: "save" });
    expect(commandFromKeyboard(keyEvent({ ctrlKey: true, altKey: true, key: "ƒ", code: "KeyF" })))
      .toEqual({ type: "replace" });
  });
});
