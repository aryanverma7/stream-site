import { describe, expect, it, vi, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useMiniGames } from "./useMiniGames";
import { asFetchMock } from "@/lib/testUtils";

describe("useMiniGames", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads the game and shows a refusal given as error", async () => {
    global.fetch = asFetchMock(
      vi.fn((url: string, init?: RequestInit) =>
        Promise.resolve(
          init?.method === "POST"
            ? { ok: false, status: 403, json: () => Promise.resolve({ error: "Only the streamer can do this." }) }
            : { ok: true, status: 200, json: () => Promise.resolve({ bets: {}, dares: {}, game: "deadlock" }) },
        ),
      ),
    );
    const { result } = renderHook(() => useMiniGames());
    await waitFor(() => expect(result.current.state?.game).toBe("deadlock"));
    let ok = true;
    await act(async () => {
      ok = await result.current.act("game", { game: "gta6" });
    });
    expect(ok).toBe(false);
    expect(result.current.error).toBe("Only the streamer can do this.");
  });
});
