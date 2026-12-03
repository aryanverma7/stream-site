import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, render, waitFor, cleanup } from "@testing-library/react";
import { MergedChat } from "./MergedChat";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onopen: (() => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  close() {
    this.closed = true;
  }
}

describe("MergedChat", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    // @ts-expect-error - deliberately replacing the global for this test file
    global.WebSocket = MockWebSocket;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("connects to the widget hub with the correct relative URL and chat tag", () => {
    render(<MergedChat />);

    expect(MockWebSocket.instances.length).toBe(1);
    expect(MockWebSocket.instances[0].url).toContain("/ws/widgets?widget=chat");
  });

  it("shows a loader until connected, then says there are no messages yet", () => {
    const { getByText, getByRole, queryByRole } = render(<MergedChat />);
    expect(getByRole("status", { name: "Connecting to chat" })).toBeTruthy();
    act(() => MockWebSocket.instances[0].onopen?.());
    expect(queryByRole("status")).toBeNull();
    expect(getByText("No messages yet")).toBeTruthy();
  });

  it("renders an incoming valid chat message", async () => {
    const { getByText } = render(<MergedChat />);
    const ws = MockWebSocket.instances[0];

    ws.onmessage?.({
      data: JSON.stringify({ type: "chat_message", platform: "twitch", username: "someviewer", message: "hey chat" }),
    });

    await waitFor(() => expect(getByText("someviewer")).toBeTruthy());
    expect(getByText("hey chat")).toBeTruthy();
  });

  it("shows a Kick message with Kick's green dot", async () => {
    const { getByText, getByLabelText } = render(<MergedChat />);
    MockWebSocket.instances[0].onmessage?.({
      data: JSON.stringify({ type: "chat_message", platform: "kick", username: "kickviewer", message: "hi from kick" }),
    });
    await waitFor(() => expect(getByText("kickviewer")).toBeTruthy());
    expect((getByLabelText("kick") as HTMLElement).style.backgroundColor).toBe("rgb(83, 252, 24)");
  });

  it("silently ignores an invalid/malformed message rather than crashing", () => {
    render(<MergedChat />);
    const ws = MockWebSocket.instances[0];

    expect(() => ws.onmessage?.({ data: "not valid json" })).not.toThrow();
  });

  it("closes the WebSocket on unmount", () => {
    const { unmount } = render(<MergedChat />);
    const ws = MockWebSocket.instances[0];

    unmount();
    expect(ws.closed).toBe(true);
  });

  it("reconnects after a drop with a doubling delay, and stops on unmount", () => {
    const waits: number[] = [];
    let run = () => {};
    const schedule = (fn: () => void, ms: number) => ((waits.push(ms), (run = fn)), () => void (run = () => {}));
    const { unmount } = render(<MergedChat schedule={schedule} />);
    MockWebSocket.instances[0].onclose?.();
    run();
    expect(MockWebSocket.instances).toHaveLength(2);
    MockWebSocket.instances[1].onclose?.();
    run();
    expect(waits).toEqual([1000, 2000]);
    expect(MockWebSocket.instances).toHaveLength(3);
    unmount();
    MockWebSocket.instances[2].onclose?.();
    expect(waits).toHaveLength(2);
  });

  it("a successful connect resets the backoff even before any message", () => {
    const waits: number[] = [];
    let run = () => {};
    const schedule = (fn: () => void, ms: number) => ((waits.push(ms), (run = fn)), () => {});
    render(<MergedChat schedule={schedule} />);
    MockWebSocket.instances[0].onclose?.();
    run();
    MockWebSocket.instances[1].onclose?.();
    run();
    MockWebSocket.instances[2].onopen?.();
    MockWebSocket.instances[2].onclose?.();
    expect(waits).toEqual([1000, 2000, 1000]);
  });
});
