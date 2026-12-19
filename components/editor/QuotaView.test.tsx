import { describe, expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { QuotaCard, QuotaView, gap } from "./QuotaView";
import { addDays, daysLeft, today, weekLabel, type QuotaWeek } from "@/lib/useQuota";
import { editorBackend } from "@/lib/testUtils";

const week = (w: string, done: [number, number], status: QuotaWeek["status"], extra: Partial<QuotaWeek> = {}): QuotaWeek => {
  const target = { videos: 2, reels: 10 };
  const d = { videos: done[0], reels: done[1] };
  return {
    week: w, target, done: d, status, excused: status === "excused", note: "", edits: [],
    short: { videos: Math.max(0, 2 - d.videos), reels: Math.max(0, 10 - d.reels) }, ...extra,
  };
};

const quota = {
  start_week: "2026-11-09",
  current_week: "2026-11-23",
  week_ends_at: Date.UTC(2026, 10, 30) / 1000,
  targets: { videos: 2, reels: 10 },
  weeks: [
    week("2026-11-23", [1, 4], "in_progress"),
    week("2026-11-16", [2, 7], "missed", {
      edits: [{ id: 5, name: "Ace clutch", kind: "video", project_id: 3, project_name: "Stream A", final_upload_at: 1763380800 }],
    }),
    week("2026-11-09", [3, 10], "met"),
  ],
};

describe("quota", () => {
  afterEach(() => vi.restoreAllMocks());

  it("labels weeks and counts days left", () => {
    expect(weekLabel("2026-11-16")).toBe("16 Nov - 22 Nov");
    expect(daysLeft(Date.UTC(2026, 10, 23) / 1000, Date.UTC(2026, 10, 20, 12))).toBe(3);
    expect(daysLeft(0, 1000)).toBe(1);
  });

  it("says what was short, or what was extra", () => {
    expect(gap(quota.weeks[1])).toBe("3 reels & clips short");
    expect(gap(week("2026-11-16", [1, 9], "missed"))).toBe("1 video, 1 reel or clip short");
    expect(gap(quota.weeks[2])).toBe("+1 video");
    expect(gap(week("2026-11-16", [2, 10], "met"))).toBe("");
  });

  it("shows every week with its status and what counted, and links each edit", async () => {
    editorBackend({ "/quota": quota });
    const { findByText, getAllByRole, getByText } = render(<QuotaView role="editor" />);
    expect(await findByText("16 Nov - 22 Nov")).toBeTruthy();
    expect(getAllByRole("row").filter((r) => r.querySelector("td.font-bold")).map((r) => r.textContent)).toEqual([
      // The Videos / Reels & clips labels show only in the phone (stacked) layout.
      "23 Nov - 29 NovVideos1/2Reels & clips4/10This week1 video, 6 reels & clips short",
      "16 Nov - 22 NovVideos2/2Reels & clips7/10Missed3 reels & clips short",
      "9 Nov - 15 NovVideos3/2Reels & clips10/10Met+1 video",
    ]);
    expect(getByText("Ace clutch").getAttribute("href")).toBe("#/p/3/t/5");
    expect(getByText(/1 of 2 past weeks missed/)).toBeTruthy();
    expect(() => getByText("Quota settings")).toThrow(); // the editor gets no settings
    expect(() => getByText("Excuse week")).toThrow();
  });

  it("lets the streamer excuse a missed week with a note", async () => {
    const mock = editorBackend({
      "/quota": quota,
      "PUT /quota/excused": (body: unknown) => ({ ...quota, weeks: [quota.weeks[0], { ...quota.weeks[1], status: "excused", excused: true, note: (body as { note: string }).note }, quota.weeks[2]] }),
    });
    const { findAllByText, getByLabelText, getByText, findByText } = render(<QuotaView role="admin" />);
    fireEvent.click((await findAllByText("Excuse week"))[0]);
    fireEvent.change(getByLabelText("Reason (optional)"), { target: { value: "holiday" } });
    fireEvent.click(getByText("Excuse week", { selector: "dialog button, [role=dialog] button" }));
    expect(await findByText("holiday")).toBeTruthy();
    const put = mock.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({ week: "2026-11-23", excused: true, note: "holiday" });
  });

  it("an older backend without formats still shows the old targets line and no Formats", async () => {
    editorBackend({ "/quota": quota });
    const { findByText, queryByRole } = render(<QuotaView role="admin" />);
    expect(await findByText(/2 videos and 10 reels & clips a week/)).toBeTruthy();
    expect(queryByRole("region", { name: "Formats" })).toBeNull();
  });

  it("an older backend without formats still lets the streamer set the start week", async () => {
    const mock = editorBackend({ "/quota": quota, "PUT /quota/start": quota });
    const { findByLabelText, getByText, findByText } = render(<QuotaView role="admin" />);
    fireEvent.change(await findByLabelText("Tracking starts (a Monday)"), { target: { value: "2026-11-16" } });
    fireEvent.click(getByText("Save start"));
    expect(await findByText("Start week saved.")).toBeTruthy();
    const put = mock.mock.calls.find(([u]) => u === "/api/editor/quota/start")!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({ week: "2026-11-16" });
  });

  const gta = { kind: "short" as const, game: "GTA", count: 21, minutes: 1 };
  const formatsQuota = {
    ...quota,
    default: { name: "Normal", items: [{ kind: "short", game: null, count: 14, minutes: 1 }, { kind: "video", game: null, count: 2, minutes: 10 }] },
    formats: [{ id: 7, name: "GTA launch", items: [gta], start_date: "2026-11-25", end_date: null, created_at: 1, active: true }],
  };

  it.each([
    ["1 week", 6],
    ["2 weeks", 13],
    ["Until a date", 20],
    ["Until I stop it", null],
  ] as const)("the new-format form posts the right end_date for %s", async (chip, days) => {
    const mock = editorBackend({ "/quota": formatsQuota, "POST /quota/formats": { id: 8 }, "/games": ["GTA", "Deadlock"] });
    const { findAllByLabelText, getByText, getAllByLabelText, getByLabelText } = render(<QuotaView role="admin" />);
    fireEvent.change((await findAllByLabelText("Name"))[0], { target: { value: "Deadlock week" } });
    fireEvent.change(getAllByLabelText("Game")[0], { target: { value: "Deadlock" } });
    fireEvent.click(getByText(chip));
    const start = today();
    if (chip === "Until a date") fireEvent.change(getByLabelText("Last day"), { target: { value: addDays(start, 20) } });
    fireEvent.click(getByText("Save format"));
    await waitFor(() => expect(mock.mock.calls.some(([, i]) => i?.method === "POST")).toBe(true));
    const post = mock.mock.calls.find(([, i]) => i?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({
      name: "Deadlock week",
      items: [{ kind: "short", game: "Deadlock", count: 14, minutes: 1 }],
      start_date: start,
      end_date: days === null ? null : addDays(start, days),
    });
  });

  it("Save default is a checked form and sends trimmed games", async () => {
    const mock = editorBackend({ "/quota": formatsQuota, "PUT /quota/default": {} });
    const { findByText, getByText } = render(<QuotaView role="admin" />);
    const form = (await findByText("Save default")).closest("form")!;
    const inputs = form.querySelectorAll("input");
    const [name, game, count] = [inputs[0], inputs[1], inputs[2]];
    const saves = () => mock.mock.calls.filter(([u]) => u === "/api/editor/quota/default");

    fireEvent.change(name, { target: { value: "" } });
    fireEvent.click(getByText("Save default"));
    fireEvent.change(name, { target: { value: "Normal" } });
    fireEvent.change(count, { target: { value: "1.5" } });
    fireEvent.click(getByText("Save default"));
    expect(saves()).toHaveLength(0); // the browser refuses both

    fireEvent.change(count, { target: { value: "14" } });
    fireEvent.change(game, { target: { value: " GTA " } });
    fireEvent.click(getByText("Save default"));
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(JSON.parse(String(saves()[0][1]!.body)).items[0]).toEqual({ kind: "short", game: "GTA", count: 14, minutes: 1 });
  });

  it("shows the current format and Stop today posts today", async () => {
    const mock = editorBackend({ "/quota": formatsQuota, "POST /quota/formats/7/stop": {} });
    const { findByText, getByText } = render(<QuotaView role="admin" />);
    expect(await findByText("GTA launch")).toBeTruthy();
    expect(getByText(/21 GTA clips & reels · until you stop it/)).toBeTruthy();
    fireEvent.click(getByText("Stop today"));
    await waitFor(() => expect(mock.mock.calls.some(([u]) => u === "/api/editor/quota/formats/7/stop")).toBe(true));
    const post = mock.mock.calls.find(([u]) => u === "/api/editor/quota/formats/7/stop")!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ date: today() });
  });

  it("a mixed week shows each segment's items and the minutes", async () => {
    const mixed = week("2026-11-23", [0, 31], "in_progress", {
      segments: [
        { format_id: null, name: "Normal", days: 2, items: [{ kind: "short", game: null, count: 14, minutes: 1, target: 4, done: 4 }] },
        { format_id: 7, name: "GTA launch", days: 5, items: [{ ...gta, target: 15, done: 9 }] },
      ],
      target_minutes: 34.7,
      done_minutes: 31,
    });
    editorBackend({ "/quota": { ...quota, weeks: [mixed] } });
    const { findByText, getByText } = render(<QuotaView role="editor" />);
    expect(await findByText("Mixed week: 31 of about 34.7 minutes")).toBeTruthy();
    expect(getByText(/9 \/ 15 GTA clips & reels/)).toBeTruthy();
    expect(getByText("6 GTA clips & reels to go")).toBeTruthy();
  });

  it("the Home card shows this week and nothing at all when the quota can't be read", async () => {
    editorBackend({ "/quota": quota });
    const { findByRole } = render(<QuotaCard />);
    const videos = await findByRole("meter", { name: "Videos" });
    expect(videos.getAttribute("aria-valuenow")).toBe("1");

    editorBackend({});
    const { container } = render(<QuotaCard />);
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
});
