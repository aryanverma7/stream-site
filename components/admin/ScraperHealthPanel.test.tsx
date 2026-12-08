import { describe, expect, it, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { AdminDashboard } from "./AdminDashboard";
import { asFetchMock } from "@/lib/testUtils";

const health = {
  sources: [
    { name: "magicbricks", wait_seconds: 1800, blocked_n: 2, last_ok: 1765000000 },
    { name: "nobroker", wait_seconds: null, last_ok: null },
  ],
  alerts: [{ id: 7, at: 1765000000, source: "magicbricks", kind: "blocked", message: "403 on page 2", acked: false }],
  unacked: 3,
};

function mockFetch(healthReply: unknown) {
  const fn = vi.fn((url: string) =>
    Promise.resolve(
      url === "/api/flats/admin/health"
        ? healthReply
        : { ok: true, status: 200, json: () => Promise.resolve({ widget_connections: {} }) },
    ),
  );
  global.fetch = asFetchMock(fn);
  return fn;
}

describe("Scraper health tab", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the unacked badge and the sources and alerts", async () => {
    mockFetch({ ok: true, status: 200, json: () => Promise.resolve(health) });
    const { getByText, getByLabelText, getAllByText } = render(<AdminDashboard />);
    await waitFor(() => expect(getByLabelText("3 new alerts")).toBeTruthy());

    fireEvent.click(getAllByText("Scraper health")[0]);
    await waitFor(() => expect(getByText("Waiting 30m")).toBeTruthy());
    expect(getByText("OK")).toBeTruthy();
    expect(getByText("403 on page 2")).toBeTruthy();
    expect(getByText("Last OK: never")).toBeTruthy();
  });

  it("Try again now posts clear-wait; Acknowledge all and Clear call their routes", async () => {
    const fn = mockFetch({ ok: true, status: 200, json: () => Promise.resolve(health) });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { getByText, getAllByText } = render(<AdminDashboard />);
    fireEvent.click(getAllByText("Scraper health")[0]);
    await waitFor(() => expect(getByText("Try again now")).toBeTruthy());

    fireEvent.click(getByText("Try again now"));
    await waitFor(() =>
      expect(fn).toHaveBeenCalledWith("/api/flats/admin/sources/magicbricks/clear-wait", expect.objectContaining({ method: "POST" })),
    );
    await waitFor(() => expect((getByText("Acknowledge all") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(getByText("Acknowledge all"));
    await waitFor(() =>
      expect(fn).toHaveBeenCalledWith("/api/flats/admin/alerts/ack", expect.objectContaining({ body: '{"all":true}' })),
    );
    await waitFor(() => expect((getByText("Clear") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(getByText("Clear"));
    await waitFor(() =>
      expect(fn).toHaveBeenCalledWith("/api/flats/admin/alerts", expect.objectContaining({ method: "DELETE" })),
    );
  });

  it("a failed action shows its error and keeps the data", async () => {
    const reply = { ok: true, status: 200, json: () => Promise.resolve(health) };
    const fn = vi.fn((url: string) =>
      Promise.resolve(
        url === "/api/flats/admin/health"
          ? reply
          : url.includes("clear-wait")
            ? { ok: false, status: 500 }
            : { ok: true, status: 200, json: () => Promise.resolve({ widget_connections: {} }) },
      ),
    );
    global.fetch = asFetchMock(fn);
    const { getByText, getAllByText, getByRole } = render(<AdminDashboard />);
    fireEvent.click(getAllByText("Scraper health")[0]);
    await waitFor(() => expect(getByText("Try again now")).toBeTruthy());
    fireEvent.click(getByText("Try again now"));
    await waitFor(() => expect(getByRole("alert").textContent).toMatch(/status 500/));
    await waitFor(() => expect((getByText("Try again now") as HTMLButtonElement).disabled).toBe(false));
    expect(getByRole("alert").textContent).toMatch(/status 500/);
    expect(getByText("403 on page 2")).toBeTruthy();
  });

  it("an older backend (404) gets a plain line", async () => {
    mockFetch({ ok: false, status: 404 });
    const { getByText, getAllByText } = render(<AdminDashboard />);
    fireEvent.click(getAllByText("Scraper health")[0]);
    await waitFor(() => expect(getByText(/backend is too old/)).toBeTruthy());
  });
});
