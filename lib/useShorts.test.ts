import { describe, expect, it, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useShorts } from "./useShorts";
import { asFetchMock } from "./testUtils";

const short = (id: string) => ({ id, title: id, thumbnail: "", views: 1, likes: 0, published_at: "", url: "" });

async function load(mock: unknown) {
  global.fetch = asFetchMock(mock);
  const { result } = renderHook(() => useShorts());
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.loading).toBe(false));
  return result.current.shorts;
}
const answer = (body: unknown) => vi.fn().mockResolvedValue({ json: () => Promise.resolve(body) });

describe("useShorts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the backend's shorts in order, four at most", async () => {
    const ids = ["aaaaaaaaaa1", "b_bbbbbbb-2", "aaaaaaaaaa3", "aaaaaaaaaa4", "aaaaaaaaaa5"];
    const mock = answer({ shorts: ids.map(short) });
    expect((await load(mock)).map((s) => s.id)).toEqual(ids.slice(0, 4));
    expect(mock).toHaveBeenCalledWith("/api/public/shorts");
  });

  it("drops entries whose id is not a YouTube video id", async () => {
    const bad = ["", "short", "aaaaaaaaaa12", "../../evil/", "aaaaaaaaaa1\n"].map(short);
    const shorts = await load(answer({ shorts: [...bad, null, {}, short("aaaaaaaaaa1")] }));
    expect(shorts.map((s) => s.id)).toEqual(["aaaaaaaaaa1"]);
  });

  it("is empty when the fetch fails or the answer is malformed", async () => {
    expect(await load(vi.fn().mockRejectedValue(new Error("network error")))).toEqual([]);
    expect(await load(answer({ shorts: "nope" }))).toEqual([]);
    expect(await load(answer(null))).toEqual([]);
  });
});
