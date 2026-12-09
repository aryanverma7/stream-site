import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { Suggest } from "./Suggest";
import { matchCities } from "@/lib/flatPlaces";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Box({ kind, onEnter }: { kind: "city" | "area"; onEnter?: () => void }) {
  const [v, setV] = useState("");
  return <Suggest kind={kind} city="Pune" label="Box" value={v} onChange={setV} onEnter={onEnter} />;
}

describe("matchCities", () => {
  it("starts-with first, then contains; an exact lone match offers nothing", () => {
    expect(matchCities("pu")[0]).toBe("Pune");
    expect(matchCities("mbai")).toEqual(["Mumbai", "Navi Mumbai"].filter((c) => c.toLowerCase().includes("mbai")));
    expect(matchCities("Pune")).toEqual([]);
  });
});

describe("Suggest", () => {
  it("city: lists from the fixed list and Enter picks the highlighted one", () => {
    render(<Box kind="city" />);
    const box = screen.getByRole("combobox", { name: "Box" }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "ban" } });
    expect(screen.getByRole("option", { name: "Bangalore" })).toBeTruthy();
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("Bangalore");
  });

  it("area: asks the hub after a pause, shows its hints, and Enter with none highlighted goes to onEnter", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true, json: async () => ({ items: [{ value: "Baner", label: "Baner, Pune" }] }) }));
    vi.stubGlobal("fetch", fetchMock);
    const onEnter = vi.fn();
    render(<Box kind="area" onEnter={onEnter} />);
    const box = screen.getByRole("combobox", { name: "Box" });
    fireEvent.change(box, { target: { value: "ba" } });
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/flats/suggest?kind=area&q=ba&city=Pune");
    expect(screen.getByRole("option", { name: "Baner, Pune" })).toBeTruthy();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onEnter).toHaveBeenCalledOnce();
  });

  it("a failing hub leaves a plain text box", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("down"))));
    render(<Box kind="area" />);
    fireEvent.change(screen.getByRole("combobox", { name: "Box" }), { target: { value: "bane" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
