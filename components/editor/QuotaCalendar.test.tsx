import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QuotaCalendar, addMonths, dayText, monthGrid, monthTally } from "./QuotaCalendar";
import type { QuotaEdit, QuotaWeek } from "@/lib/useQuota";

const local = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime() / 1000;
const edit = (name: string, at: number): QuotaEdit => ({ id: at, name, kind: "clip", project_id: 1, project_name: "P", final_upload_at: at });
const week = (w: string, status: QuotaWeek["status"], extra: Partial<QuotaWeek> = {}): QuotaWeek => {
  const z = { videos: 0, reels: 0 };
  return { week: w, status, target: z, done: z, short: z, excused: status === "excused", note: "", edits: [], ...extra };
};

// Start week 9 Nov 2026; today is Wednesday 25 Nov.
const weeks = [
  week("2026-11-23", "in_progress", { leave_dates: ["2026-11-24"] }),
  week("2026-11-16", "missed", { edits: [edit("Late", local(2026, 11, 17, 23, 59)), edit("Early", local(2026, 11, 18, 0, 1))] }),
  week("2026-11-09", "met", { edits: [edit("A", local(2026, 11, 10, 12, 0)), edit("B", local(2026, 11, 10, 18, 0))] }),
];
const NOW = "2026-11-25";
const day = (date: string) => monthGrid(weeks, date.slice(0, 7), NOW).flatMap((r) => r.days).find((d) => d.date === date)!;

describe("monthGrid", () => {
  it("covers the month in Monday-first rows", () => {
    const rows = monthGrid(weeks, "2026-11", NOW);
    expect(rows[0].week).toBe("2026-10-26"); // 1 Nov 2026 is a Sunday
    expect(rows.at(-1)!.week).toBe("2026-11-30");
    expect(rows.every((r) => r.days.length === 7)).toBe(true);
    expect(rows[0].days[0].inMonth).toBe(false);
    expect(rows[0].days[6]).toMatchObject({ date: "2026-11-01", inMonth: true });
    expect(monthGrid([], "2026-06", NOW)[0].week).toBe("2026-06-01"); // a month starting on Monday
  });

  it("colours each day by its week, empty before the start and after today", () => {
    expect(day("2026-11-08").status).toBe("none");
    expect(day("2026-11-09").status).toBe("met");
    expect(day("2026-11-22").status).toBe("missed");
    expect(day("2026-11-25").status).toBe("in_progress");
    expect(day("2026-11-26").status).toBe("none");
  });

  it("counts Final uploads by local day, either side of midnight", () => {
    expect(day("2026-11-10").uploads).toEqual(["A", "B"]);
    expect(day("2026-11-17").uploads).toEqual(["Late"]);
    expect(day("2026-11-18").uploads).toEqual(["Early"]);
    expect(day("2026-11-19").uploads).toEqual([]);
  });

  it("marks leave days, and treats leave_dates as optional", () => {
    expect(day("2026-11-24").leave).toBe(true);
    expect(day("2026-11-23").leave).toBe(false);
    expect(day("2026-11-24").status).toBe("none"); // a leave day is not judged
    expect(day("2026-11-23").status).toBe("in_progress");
    expect(dayText(day("2026-11-24"))).toBe("24 Nov: No result. Leave.");
    expect(dayText(day("2026-11-10"))).toBe("10 Nov: Met. 2 Finals: A, B.");
  });

  it("tallies the weeks touching the month, leaving out in progress and zero counts", () => {
    const tallyWeeks = [...weeks, week("2026-11-30", "excused"), week("2026-11-02", "missed"), week("2026-10-26", "met")];
    expect(monthTally(monthGrid(tallyWeeks, "2026-11", "2026-12-02"))).toBe("Weeks: 2 met · 2 missed · 1 excused");
    expect(monthTally(monthGrid(weeks, "2026-11", NOW))).toBe("Weeks: 1 met · 1 missed");
    expect(monthTally(monthGrid([], "2026-11", NOW))).toBe("");
  });

  it("steps months across a year", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });
});

describe("QuotaCalendar", () => {
  it("opens on this month and stops at the start week's month and at this month", () => {
    render(<QuotaCalendar weeks={weeks} startWeek="2026-10-26" now={NOW} />);
    expect(screen.getByText("November 2026")).toBeTruthy();
    const prev = screen.getByLabelText("Previous month") as HTMLButtonElement;
    const next = screen.getByLabelText("Next month") as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(prev);
    expect(screen.getByText("October 2026")).toBeTruthy();
    expect(prev.disabled).toBe(true);
  });

  it("shows a tapped day's uploads", () => {
    render(<QuotaCalendar weeks={weeks} startWeek="2026-11-09" now={NOW} />);
    fireEvent.click(screen.getByLabelText("10 Nov: Met. 2 Finals: A, B."));
    expect(screen.getAllByText("10 Nov: Met. 2 Finals: A, B.").length).toBe(1);
    expect(screen.getByText("Week of 16 Nov: Missed")).toBeTruthy();
  });

  it("is one Tab stop; arrows move a day or a week, clamped to the month", () => {
    const { container } = render(<QuotaCalendar weeks={weeks} startWeek="2026-11-09" now={NOW} />);
    const stops = () => [...container.querySelectorAll<HTMLButtonElement>("[data-date]")].filter((b) => b.tabIndex === 0).map((b) => b.dataset.date);
    expect(stops()).toEqual([NOW]);
    const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    (container.querySelector(`[data-date="${NOW}"]`) as HTMLButtonElement).focus();
    key("ArrowRight");
    expect((document.activeElement as HTMLElement).dataset.date).toBe("2026-11-26");
    key("ArrowUp");
    expect((document.activeElement as HTMLElement).dataset.date).toBe("2026-11-19");
    key("ArrowLeft");
    expect((document.activeElement as HTMLElement).dataset.date).toBe("2026-11-18");
    expect(stops()).toEqual(["2026-11-18"]);
    key("ArrowUp");
    key("ArrowUp");
    key("ArrowUp");
    expect((document.activeElement as HTMLElement).dataset.date).toBe("2026-11-01");
    key("ArrowDown");
    expect((document.activeElement as HTMLElement).dataset.date).toBe("2026-11-08");
  });

  it("explains today's shading in the legend", () => {
    render(<QuotaCalendar weeks={weeks} startWeek="2026-11-09" now={NOW} />);
    expect(screen.getByRole("list", { name: "Legend" }).textContent).toContain("Today");
  });
});
