import { describe, expect, it, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { GoogleUsageCard, inr } from "./GoogleUsageCard";
import { asFetchMock } from "@/lib/testUtils";

const usage = {
  routes: { today: 240, month: 1200, cap_day: 300, month_free_left: 0 },
  places: { today: 100, month: 900, cap_day: 100, month_free_left: 0 },
  enabled: true,
  spend: { today_inr: 42.4, month_inr: 123456.7, routes_month_inr: 120000, places_month_inr: 3456.7, month_limit_inr: 0 },
  blocked: { routes: null, places: null },
  note: "Our own count, not Google's billing.",
};
const ok = (data: unknown) => ({ ok: true, status: 200, json: () => Promise.resolve(data) });

function mock(put: unknown, get: unknown = ok(usage)) {
  const fn = vi.fn((_url: string, init?: RequestInit) => Promise.resolve(init?.method === "PUT" ? put : get));
  global.fetch = asFetchMock(fn);
  return fn;
}

const input = (getByLabelText: (t: string) => HTMLElement, t: string) => getByLabelText(t) as HTMLInputElement;

describe("inr", () => {
  it("uses Indian grouping and whole rupees", () => {
    expect(inr(0.4)).toBe("₹0");
    expect(inr(999.6)).toBe("₹1,000");
    expect(inr(123456.7)).toBe("₹1,23,457");
    expect(inr(undefined)).toBe("—");
    expect(inr("5")).toBe("—");
  });
});

describe("GoogleUsageCard", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows spend, the split, usage states, the month and the note", async () => {
    mock(ok(usage));
    const { getByText, getByLabelText, queryByRole } = render(<GoogleUsageCard />);
    await waitFor(() => expect(getByText("₹42")).toBeTruthy());
    expect(getByText("₹1,23,457")).toBeTruthy();
    expect(getByText("This month: Routes ₹1,20,000 · Places ₹3,457")).toBeTruthy();
    expect(getByText("240 / 300 today")).toBeTruthy();
    expect(getByText("This month: 1200 requests")).toBeTruthy();
    expect(getByText(usage.note)).toBeTruthy();
    expect(getByLabelText("Routes (commute) used today").dataset.state).toBe("warn");
    expect(getByLabelText("Places (type-ahead) used today").dataset.state).toBe("full");
    expect(queryByRole("status")).toBeNull();
  });

  it("a limit of 0 reads off", async () => {
    mock(ok(usage), ok({ ...usage, places: { today: 0, month: 3, cap_day: 0 } }));
    const { getByText, getByLabelText } = render(<GoogleUsageCard />);
    await waitFor(() => expect(getByText("0 / off today")).toBeTruthy());
    expect(getByLabelText("Places (type-ahead) used today").dataset.state).toBe("ok");
  });

  it.each([
    ["stopped", "stopped by you"],
    ["daily", "daily limit reached"],
    ["monthly", "monthly spend limit reached"],
    ["weird", "refused by the backend"],
  ])("blocked %s shows a red banner in words", async (why, words) => {
    mock(ok(usage), ok({ ...usage, blocked: { routes: why, places: null } }));
    const { findByRole } = render(<GoogleUsageCard />);
    expect((await findByRole("status")).textContent).toBe(`Routes (commute) paused: ${words}.`);
  });

  it("a non-string note or error is never rendered", async () => {
    mock({ ok: false, status: 400, json: () => Promise.resolve({ error: { bad: 1 } }) }, ok({ ...usage, note: { x: 1 } }));
    const { getByText, getByLabelText, getByRole } = render(<GoogleUsageCard />);
    await waitFor(() => expect(getByText(/not Google's billing/)).toBeTruthy());
    fireEvent.change(input(getByLabelText, "Routes per day"), { target: { value: "5" } });
    fireEvent.click(getByText("Save"));
    await waitFor(() => expect(getByRole("alert").textContent).toBe("That did not work (status 400)."));
  });

  it("Stop and the monthly limit are saved together with Save", async () => {
    const saved = { ...usage, enabled: false, spend: { ...usage.spend, month_limit_inr: 500 }, blocked: { routes: "stopped", places: "stopped" } };
    const fn = mock(ok(saved));
    const { getByText, getByLabelText, getByRole, findAllByRole } = render(<GoogleUsageCard />);
    await waitFor(() => expect(input(getByLabelText, "Monthly limit (₹)").value).toBe("0"));
    const save = getByText("Save") as HTMLButtonElement;
    fireEvent.click(getByRole("switch"));
    expect(getByRole("switch").textContent).toBe("Resume Google");
    expect(save.disabled).toBe(false);
    fireEvent.change(input(getByLabelText, "Monthly limit (₹)"), { target: { value: "1.5" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(input(getByLabelText, "Monthly limit (₹)"), { target: { value: "500" } });
    fireEvent.click(save);
    expect(await findAllByRole("status")).toHaveLength(2);
    expect(fn).toHaveBeenCalledWith(
      "/api/flats/admin/google",
      expect.objectContaining({
        method: "PUT",
        body: '{"routes_per_day":300,"places_per_day":100,"enabled":false,"month_limit_inr":500}',
      }),
    );
    expect(getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(input(getByLabelText, "Monthly limit (₹)").value).toBe("500");
    expect((getByText("Save") as HTMLButtonElement).disabled).toBe(true);
  });

  it("Save is disabled until changed and valid, then shows the returned numbers", async () => {
    mock(ok({ ...usage, routes: { ...usage.routes, cap_day: 500 } }));
    const { getByText, getByLabelText } = render(<GoogleUsageCard />);
    await waitFor(() => expect(input(getByLabelText, "Routes per day").value).toBe("300"));
    const save = getByText("Save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input(getByLabelText, "Routes per day"), { target: { value: "200000" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(input(getByLabelText, "Routes per day"), { target: { value: "500" } });
    fireEvent.click(save);
    await waitFor(() => expect(getByText("240 / 500 today")).toBeTruthy());
    expect(input(getByLabelText, "Routes per day").value).toBe("500");
  });

  it("an older backend (404) says not available", async () => {
    mock(ok(usage), { ok: false, status: 404 });
    const { getByText } = render(<GoogleUsageCard />);
    await waitFor(() => expect(getByText(/not available on this backend/)).toBeTruthy());
  });
});
