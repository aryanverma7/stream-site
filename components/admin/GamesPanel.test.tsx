import { describe, expect, it, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { GamesPanel } from "./GamesPanel";
import { asFetchMock } from "@/lib/testUtils";

const IDLE = {
  bets: { enabled: true, active: null, last_result: null, presets: { win: { question: "Do we win?", options: ["yes", "no"] } } },
  dares: { enabled: true, cost: 5000, current: null, last_result: null },
};

const COUNTED = {
  ...IDLE,
  bets: {
    ...IDLE.bets,
    active: {
      id: "b1", phase: "locked", question: "Deaths over 2.5?", options: ["over", "under"], seconds_left: 0,
      pools: { over: { total: 300, count: 2 }, under: { total: 100, count: 1 } },
      counter: { label: "Deaths", line: 2.5, over: "over", under: "under", value: 1 },
    },
  },
  dares: {
    ...IDLE.dares,
    current: { id: "d1", username: "pinkudagoat", platform: "twitch", text: "win a 1v1 against Haze", cost: 5000, phase: "pending", seconds_left: 90 },
  },
};

function backend(state: unknown) {
  const mock = vi.fn((url: string, init?: RequestInit) =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(init?.method === "POST" ? { ok: true } : state),
    }),
  );
  global.fetch = asFetchMock(mock);
  return mock;
}

function posts(mock: ReturnType<typeof backend>) {
  return mock.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([url, init]) => [url, JSON.parse(String(init?.body))]);
}

describe("GamesPanel", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens a preset with one click", async () => {
    const mock = backend(IDLE);
    const { findByText } = render(<GamesPanel />);
    fireEvent.click(await findByText("win"));
    await waitFor(() => expect(posts(mock)).toContainEqual(["/api/bets/open", { preset: "win" }]));
  });

  it("bumps the death counter and needs two clicks to settle", async () => {
    const mock = backend(COUNTED);
    const { findByText, getByText } = render(<GamesPanel />);
    fireEvent.click(await findByText("+1 Deaths"));
    await waitFor(() => expect(posts(mock)).toContainEqual(["/api/bets/counter", { delta: 1 }]));

    fireEvent.click(getByText("Finish"));
    expect(posts(mock).some(([url]) => url === "/api/bets/finish")).toBe(false);
    fireEvent.click(getByText("Click again: settle"));
    await waitFor(() => expect(posts(mock).some(([url]) => url === "/api/bets/finish")).toBe(true));
  });

  it("answers a dare", async () => {
    const mock = backend(COUNTED);
    const { findByText } = render(<GamesPanel />);
    expect(await findByText("win a 1v1 against Haze")).toBeTruthy();
    fireEvent.click(await findByText("Accept"));
    await waitFor(() => expect(posts(mock).some(([url]) => url === "/api/dares/accept")).toBe(true));
  });

  it("shows the backend's refusal", async () => {
    const mock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "POST"
          ? { ok: false, status: 409, json: () => Promise.resolve({ ok: false, reason: "A bet is already running" }) }
          : { ok: true, status: 200, json: () => Promise.resolve(IDLE) },
      ),
    );
    global.fetch = asFetchMock(mock);
    const { findByText } = render(<GamesPanel />);
    fireEvent.click(await findByText("win"));
    expect(await findByText("A bet is already running")).toBeTruthy();
  });
});

describe("GamesPanel guards", () => {
  afterEach(() => vi.restoreAllMocks());

  it("won't send a custom bet without 2 to 4 options or with a |", async () => {
    const mock = backend(IDLE);
    const { findByLabelText, getByText, findByText } = render(<GamesPanel />);
    fireEvent.change(await findByLabelText("Bet question"), { target: { value: "win" } });
    fireEvent.change(await findByLabelText("Options, comma separated"), { target: { value: "" } });
    expect(await findByText("Give 2 to 4 options, comma separated")).toBeTruthy();
    fireEvent.click(getByText("Open"));
    fireEvent.change(await findByLabelText("Options, comma separated"), { target: { value: "yes | no" } });
    expect(await findByText("No | in the question or options")).toBeTruthy();
    expect(posts(mock).some(([url]) => url === "/api/bets/open")).toBe(false);
  });

  it("clears a failed poll once the backend answers again", async () => {
    let fail = true;
    global.fetch = asFetchMock(
      vi.fn(() =>
        Promise.resolve(
          fail
            ? { ok: false, status: 502, json: () => Promise.resolve({}) }
            : { ok: true, status: 200, json: () => Promise.resolve(IDLE) },
        ),
      ),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { findByText, queryByText } = render(<GamesPanel />);
    expect(await findByText("Bets & dares request failed (502)")).toBeTruthy();
    fail = false;
    await vi.advanceTimersByTimeAsync(2100);
    await waitFor(() => expect(queryByText("Bets & dares request failed (502)")).toBeNull());
    vi.useRealTimers();
  });

  it("hides the game switch on a backend with no game field", async () => {
    backend(IDLE);
    const { findByText, queryByRole } = render(<GamesPanel />);
    await findByText("win");
    expect(queryByRole("group", { name: "Current game" })).toBeNull();
  });

  it("shows the current game and posts a new one", async () => {
    let game = "valorant";
    const mock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === "POST") game = JSON.parse(String(init.body)).game;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(init?.method === "POST" ? { ok: true, game } : { ...IDLE, game }),
      });
    });
    global.fetch = asFetchMock(mock);
    const { findByRole } = render(<GamesPanel />);
    expect(await findByRole("button", { name: "Valorant", pressed: true })).toBeTruthy();
    fireEvent.click(await findByRole("button", { name: "GTA 6" }));
    await waitFor(() => expect(posts(mock)).toContainEqual(["/api/game", { game: "gta6" }]));
    expect(await findByRole("button", { name: "GTA 6", pressed: true })).toBeTruthy();
  });

  it("shows the backend's message when the switch is refused", async () => {
    const mock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "POST"
          ? { ok: false, status: 400, json: () => Promise.resolve({ error: "Unknown game" }) }
          : { ok: true, status: 200, json: () => Promise.resolve({ ...IDLE, game: "deadlock" }) },
      ),
    );
    global.fetch = asFetchMock(mock);
    const { findByRole, findByText } = render(<GamesPanel />);
    fireEvent.click(await findByRole("button", { name: "Valorant" }));
    expect(await findByText("Unknown game")).toBeTruthy();
    expect(await findByRole("button", { name: "Deadlock", pressed: true })).toBeTruthy();
  });
});
