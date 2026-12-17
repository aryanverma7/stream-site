import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PrepPage, STOPWATCH_KEY, dateCard, readStopwatch, runMinutes } from "./PrepPage";
import { asFetchMock } from "@/lib/testUtils";

let puts: { rev: number; data: { items: Record<string, { status?: string }> } }[] = [];
beforeEach(() => {
  localStorage.clear();
  puts = [];
  vi.stubGlobal("fetch", asFetchMock(vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      puts.push(JSON.parse(String(init.body)));
      return { ok: true, status: 200, json: async () => ({ rev: 1 }) };
    }
    return { ok: true, status: 200, json: async () => ({ rev: 0, data: {} }) };
  })));
});

describe("PrepPage", () => {
  it("shows the dashboard and the roadmap", async () => {
    render(<PrepPage />);
    expect(await screen.findByRole("heading", { name: /interview prep/i })).toBeTruthy();
    expect(screen.getByText(/finish date/i)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Today" })).toBeTruthy();
    expect(screen.getAllByRole("progressbar").length).toBeGreaterThan(3);
    // no IntersectionObserver here: every bar is filled at once rather than left empty
    expect(screen.getAllByRole("progressbar").every((b) => b.classList.contains("p4-seen"))).toBe(true);
  });

  it("ticks a problem and saves it", async () => {
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "two sum" } });
    const box = (await screen.findAllByRole("checkbox", { name: /solved two sum/i }))[0];
    fireEvent.click(box);
    await waitFor(() => expect(puts.length).toBe(1));
    expect(puts[0].data.items["lc-1"].status).toBe("solved");
  });

  it("links every problem's solution video and never a YouTube search", async () => {
    const { container } = render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "two sum" } });
    const link = (await screen.findAllByRole("link", { name: /^Video: Two Sum - Leetcode 1/ }))[0] as HTMLAnchorElement;
    expect(link.href).toBe("https://www.youtube.com/watch?v=KLlXCFG5TnA");
    expect(link.target).toBe("_blank");
    expect(screen.getAllByText(/Solution video: only after 30 min stuck/).length).toBeGreaterThan(0);
    expect(container.innerHTML).not.toMatch(/results\?search_query/);
  });

  it("shows four company tags then +N, and the full list under Details", async () => {
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "two sum" } });
    const row = (await screen.findAllByRole("checkbox", { name: /^solved two sum$/i }))[0].closest("li")!;
    expect(row.querySelector(".p4-tags")!.textContent).toBe("GoogleAmazonMicrosoftUber+4");
    fireEvent.click(row.querySelector("button[aria-expanded]")!);
    expect(row.textContent).toContain("Asked at: Google, Amazon, Microsoft, Uber, Atlassian, Flipkart, Walmart, Adobe");
  });

  it("only enables Reset after typing RESET", async () => {
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    const btn = screen.getByRole("button", { name: /reset progress/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/type reset/i), { target: { value: "RESET" } });
    expect(btn.disabled).toBe(false);
  });

  it("is view only for a visitor: edit controls are disabled, browsing still works, nothing is sent", async () => {
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)));
        return { ok: true, status: 200, json: async () => ({ rev: 1 }) };
      }
      return { ok: true, status: 200, json: async () => ({ rev: 3, data: {}, canEdit: false }) };
    })));
    render(<PrepPage />);
    await screen.findByText("View only");
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "two sum" } });
    const box = (await screen.findAllByRole("checkbox", { name: /solved two sum/i }))[0] as HTMLInputElement;
    await waitFor(() => expect(box.disabled).toBe(true));
    fireEvent.click(box);
    expect((screen.getByLabelText("Search") as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: /reset progress/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(puts.length).toBe(0);
    // a row opened later is locked too
    fireEvent.click(screen.getAllByRole("button", { name: "Details", expanded: false })[0]);
    await waitFor(() => expect(screen.getAllByLabelText(/notes on/i).every((n) => (n as HTMLTextAreaElement).disabled)).toBe(true));
  });
  it("shows a block's note where its videos would be, and no note on blocks with videos", async () => {
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "two sum" } });
    await screen.findAllByRole("link", { name: /^Video: Two Sum - Leetcode 1/ });
    expect(screen.queryByText(/No verified video for this topic yet/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "last stone weight" } });
    await screen.findAllByRole("link", { name: /^Video: Last Stone Weight/ });
    expect(screen.queryByText(/No verified video for this topic yet/)).toBeNull();
  });

  it("reads a saved stopwatch and rounds minutes", () => {
    expect(readStopwatch(JSON.stringify({ block: "b", from: 5 }))).toEqual({ block: "b", from: 5 });
    expect(readStopwatch(null)).toBeNull();
    expect(readStopwatch("{bad")).toBeNull();
    expect(readStopwatch(JSON.stringify({ block: "b", from: "5" }))).toBeNull();
    expect(runMinutes(10)).toBe(1);
    expect(runMinutes(25 * 60 + 20)).toBe(25);
  });

  it("saves a running stopwatch, guards closing the tab, and clears it on Discard", async () => {
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    const leave = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(leave()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(readStopwatch(localStorage.getItem(STOPWATCH_KEY))).not.toBeNull();
    expect(leave()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Stop and log" }));
    expect(localStorage.getItem(STOPWATCH_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(leave()).toBe(false);
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  });

  it("restores a run from a closed tab and logs the trimmed minutes", async () => {
    localStorage.setItem(STOPWATCH_KEY, JSON.stringify({ block: "some-block", from: Date.now() - 125 * 60_000 }));
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    fireEvent.click(await screen.findByRole("button", { name: "Stop and log" }));
    const box = screen.getByLabelText("Minutes") as HTMLInputElement;
    expect(box.value).toBe("125");
    fireEvent.change(box, { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Log" }));
    await waitFor(() => expect(puts.length).toBe(1));
    const log = (puts[0].data as unknown as { log: { block: string; minutes: number }[] }).log;
    expect(log).toEqual([expect.objectContaining({ block: "some-block", minutes: 40 })]);
  });

  it("still runs and logs when site data is blocked (localStorage throws)", async () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    const get = Storage.prototype.getItem;
    const spies = [
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, k: string) {
        return k === STOPWATCH_KEY ? blocked() : get.call(this, k);
      }),
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked),
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(blocked),
    ];
    try {
      render(<PrepPage />);
      await screen.findByRole("heading", { name: /interview prep/i });
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      fireEvent.click(screen.getByRole("button", { name: "Stop and log" }));
      fireEvent.click(screen.getByRole("button", { name: "Log" }));
      await waitFor(() => expect(puts.length).toBe(1));
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });

  it("refuses to log a run another tab already logged", async () => {
    localStorage.setItem(STOPWATCH_KEY, JSON.stringify({ block: "b", from: Date.now() - 60_000 }));
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    await screen.findByRole("button", { name: "Stop and log" });
    localStorage.removeItem(STOPWATCH_KEY); // the other tab logged it; no storage event reached us
    fireEvent.click(screen.getByRole("button", { name: "Stop and log" }));
    expect(screen.getByText("Already logged in another tab.")).toBeTruthy();
    expect(screen.queryByLabelText("Minutes")).toBeNull();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  });

  it("leaves another tab's newer run saved when a stale tab stops", async () => {
    localStorage.setItem(STOPWATCH_KEY, JSON.stringify({ block: "b", from: Date.now() - 60_000 }));
    render(<PrepPage />);
    await screen.findByRole("button", { name: "Stop and log" });
    const newer = JSON.stringify({ block: "b", from: Date.now() - 5_000 });
    localStorage.setItem(STOPWATCH_KEY, newer); // the other tab logged ours and started again; no event reached us
    fireEvent.click(screen.getByRole("button", { name: "Stop and log" }));
    expect(screen.getByText("Already logged in another tab.")).toBeTruthy();
    expect(localStorage.getItem(STOPWATCH_KEY)).toBe(newer);
  });

  it("follows another tab starting and stopping the run", async () => {
    render(<PrepPage />);
    await screen.findByRole("heading", { name: /interview prep/i });
    const value = JSON.stringify({ block: "b", from: Date.now() });
    localStorage.setItem(STOPWATCH_KEY, value);
    fireEvent(window, new StorageEvent("storage", { key: STOPWATCH_KEY, newValue: value }));
    expect(screen.getByRole("button", { name: "Stop and log" })).toBeTruthy();
    localStorage.removeItem(STOPWATCH_KEY);
    fireEvent(window, new StorageEvent("storage", { key: STOPWATCH_KEY, newValue: null }));
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  });
});

describe("dateCard", () => {
  it("shows the day and counts down to 15 Jan", () => {
    expect(dateCard("2026-12-15")).toEqual({ weekday: "Tue", date: 15, month: "Dec", countdown: "31 days to 15 Jan", weather: expect.any(String) });
    // weather is a fixed pick per day and cycles through all four
    expect(dateCard("2026-12-15").weather).toBe(dateCard("2026-12-15").weather);
    expect(new Set(["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"].map((d) => dateCard(d).weather)).size).toBe(4);
    expect(dateCard("2027-01-14").countdown).toBe("1 day to 15 Jan");
    expect(dateCard("2027-01-15").countdown).toBe("Applying today");
    expect(dateCard("2027-02-01").countdown).toBe("Applying now");
  });
});
