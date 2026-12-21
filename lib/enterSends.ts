import type { KeyboardEvent } from "react";

/**
 * Keydown for a comment/reply/note box: Enter sends; Shift+Enter, Ctrl+Enter
 * and Cmd+Enter insert a new line; nothing happens mid-IME composition, and
 * an empty box never sends. `setText` receives the value after a Ctrl/Cmd
 * newline, which the browser would not insert by itself.
 */
export function enterSends(send: () => void, setText: (v: string) => void) {
  return (ev: KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.key !== "Enter" || ev.nativeEvent.isComposing || ev.keyCode === 229) return;
    if (ev.shiftKey) return; // the browser's own new line
    ev.preventDefault();
    const box = ev.currentTarget;
    if (ev.ctrlKey || ev.metaKey) {
      box.setRangeText("\n", box.selectionStart, box.selectionEnd, "end");
      setText(box.value);
    } else if (box.value.trim()) {
      send();
    }
  };
}

export const ENTER_HINT = "Enter sends · Ctrl+Enter new line";
