import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { enterSends } from "./enterSends";

function Box({ send }: { send(v: string): void }) {
  const [v, setV] = useState("");
  return <textarea aria-label="t" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={enterSends(() => send(v), setV)} />;
}

describe("enterSends", () => {
  it("Enter sends, modifiers make new lines, IME and empty never send", () => {
    const send = vi.fn();
    render(<Box send={send} />);
    const box = screen.getByLabelText("t") as HTMLTextAreaElement;
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "ab" } });
    box.setSelectionRange(1, 1);
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(box.value).toBe("a\nb");
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(box.value).toBe("a\n\nb");
    // not prevented: the browser inserts the line itself
    expect(fireEvent.keyDown(box, { key: "Enter", shiftKey: true })).toBe(true);
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(send).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(send).toHaveBeenCalledWith("a\n\nb");
  });
});
