import { describe, expect, it, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { GoogleUsageCard } from "./GoogleUsageCard";
import { asFetchMock } from "@/lib/testUtils";

const usage = {
  routes: { today: 240, month: 1200, cap_day: 300 },
  places: { today: 100, month: 900, cap_day: 100 },
  note: "Our own count, not Google's billing.",
};
const ok = (data: unknown) => ({ ok: true, status: 200, json: () => Promise.resolve(data) });

function mock(put: unknown, get: unknown = ok(usage)) {
  const fn = vi.fn((_url: string, init?: RequestInit) => Promise.resolve(init?.method === "PUT" ? put : get));
  global.fetch = asFetchMock(fn);
  return fn;
}

const input = (getByLabelText: (t: string) => HTMLElement, t: string) => getByLabelText(t) as HTMLInputElement;

describe("GoogleUsageCard", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows usage, the 80% and 100% states, the month and the note", async () => {
    mock(ok(usage));
    const { getByText, getByLabelText } = render(<GoogleUsageCard />);
    await waitFor(() => expect(getByText("240 / 300 today")).toBeTruthy());
    expect(getByText("100 / 100 today")).toBeTruthy();
    expect(getByText("This month: 1200 requests")).toBeTruthy();
    expect(getByText(usage.note)).toBeTruthy();
    expect(getByLabelText("Routes (commute) used today").dataset.state).toBe("warn");
    expect(getByLabelText("Places (type-ahead) used today").dataset.state).toBe("full");
  });

  it("a limit of 0 reads off", async () => {
    mock(ok(usage), ok({ ...usage, places: { today: 0, month: 3, cap_day: 0 } }));
    const { getByText, getByLabelText } = render(<GoogleUsageCard />);
    await waitFor(() => expect(getByText("0 / off today")).toBeTruthy());
    expect(getByLabelText("Places (type-ahead) used today").dataset.state).toBe("ok");
  });

  it("Save is disabled until changed and valid, then shows the returned numbers", async () => {
    const fn = mock(ok({ ...usage, routes: { ...usage.routes, cap_day: 500 } }));
    const { getByText, getByLabelText } = render(<GoogleUsageCard />);
    await waitFor(() => expect(input(getByLabelText, "Routes per day").value).toBe("300"));
    const save = getByText("Save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input(getByLabelText, "Routes per day"), { target: { value: "200000" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(input(getByLabelText, "Routes per day"), { target: { value: "500" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(getByText("240 / 500 today")).toBeTruthy());
    expect(fn).toHaveBeenCalledWith(
      "/api/flats/admin/google",
      expect.objectContaining({ method: "PUT", body: '{"routes_per_day":500,"places_per_day":100}' }),
    );
    expect(input(getByLabelText, "Routes per day").value).toBe("500");
    expect((getByText("Save") as HTMLButtonElement).disabled).toBe(true);
  });

  it("a 400 shows the backend's error", async () => {
    mock({ ok: false, status: 400, json: () => Promise.resolve({ error: "places_per_day must be a whole number" }) });
    const { getByText, getByLabelText, getByRole } = render(<GoogleUsageCard />);
    await waitFor(() => expect(input(getByLabelText, "Type-ahead per day").value).toBe("100"));
    fireEvent.change(input(getByLabelText, "Type-ahead per day"), { target: { value: "7" } });
    fireEvent.click(getByText("Save"));
    await waitFor(() => expect(getByRole("alert").textContent).toBe("places_per_day must be a whole number"));
  });

  it("an older backend (404) says not available", async () => {
    mock(ok(usage), { ok: false, status: 404 });
    const { getByText } = render(<GoogleUsageCard />);
    await waitFor(() => expect(getByText(/not available on this backend/)).toBeTruthy());
  });
});
