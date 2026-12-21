import { describe, expect, it, afterEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { parseHash, routeHash, parentRoute, useHashRoute, type Route } from "./useHashRoute";

const FORMS: [string, Route][] = [
  ["#/", { view: "home" }],
  ["#/projects", { view: "projects" }],
  ["#/fixes", { view: "fixes" }],
  ["#/storage", { view: "storage" }],
  ["#/todo", { view: "todo" }],
  ["#/p/12", { view: "project", projectId: 12 }],
  ["#/p/12/t/5", { view: "edit", projectId: 12, editId: 5 }],
  ["#/p/12/t/5/v/3", { view: "iteration", projectId: 12, editId: 5, iterationId: 3 }],
  ["#/p/12/t/5/v/3@222.5", { view: "iteration", projectId: 12, editId: 5, iterationId: 3, seekS: 222.5 }],
  ["#/quota", { view: "quota" }],
];

describe("parseHash / routeHash", () => {
  it.each(FORMS)("%s round-trips", (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
    expect(routeHash(route)).toBe(hash);
  });

  it.each(["", "#", "#/home"])("%j is Home, the start page", (hash) => expect(parseHash(hash)).toEqual({ view: "home" }));

  it.each(["#/nope", "#/p/x", "#/p/12/t", "#/p/12/v/3", "#/p/12/t/5/v/3@abc", "#/constructor", "#/p/0",
    "#/p/12/t/0", "#/p/12/t/5/v/0", "#/p/99999999999999999999"])(
    "%j falls back to projects",
    (hash) => expect(parseHash(hash)).toEqual({ view: "projects" }),
  );
});

it("drops a seek that is not a finite number of seconds", () => {
  expect(parseHash(`#/p/12/t/5/v/3@${"9".repeat(400)}`)).toEqual({
    view: "iteration", projectId: 12, editId: 5, iterationId: 3,
  });
});

describe("parentRoute", () => {
  it("goes one level out from each level", () => {
    expect(parentRoute(FORMS[8][1])).toEqual({ view: "edit", projectId: 12, editId: 5 });
    expect(parentRoute(FORMS[7][1])).toEqual({ view: "edit", projectId: 12, editId: 5 });
    expect(parentRoute(FORMS[6][1])).toEqual({ view: "project", projectId: 12 });
    expect(parentRoute(FORMS[5][1])).toEqual({ view: "projects" });
  });

  it("has nothing above the top-level views", () => {
    for (const view of ["projects", "home", "fixes", "storage", "todo", "quota"] as const) {
      expect(parentRoute({ view })).toBeNull();
    }
  });
});

describe("useHashRoute", () => {
  afterEach(() => {
    window.location.hash = "";
  });

  it("reads the current hash and follows hashchange (Back included)", () => {
    window.location.hash = "#/p/12";
    const { result } = renderHook(() => useHashRoute());
    expect(result.current.route).toEqual({ view: "project", projectId: 12 });

    act(() => {
      window.location.hash = "#/p/12/t/5";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(result.current.route).toEqual({ view: "edit", projectId: 12, editId: 5 });
  });

  it("go() writes the hash and up() moves one level out", () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => {
      result.current.go({ view: "iteration", projectId: 12, editId: 5, iterationId: 3 });
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe("#/p/12/t/5/v/3");

    act(() => {
      result.current.up();
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe("#/p/12/t/5");
  });

  it("up() at the top does nothing", () => {
    window.location.hash = "#/home";
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.up());
    expect(window.location.hash).toBe("#/home");
  });
});

it("writes seekS to at most 3 decimals with trailing zeros trimmed", () => {
  const at = (seekS: number) => routeHash({ view: "iteration", projectId: 1, editId: 2, iterationId: 3, seekS });
  expect(at(0.1 + 0.2)).toBe("#/p/1/t/2/v/3@0.3");
  expect(at(12)).toBe("#/p/1/t/2/v/3@12");
  expect(at(83.4567)).toBe("#/p/1/t/2/v/3@83.457");
  expect(at(0.0000001)).toBe("#/p/1/t/2/v/3@0");
});

it("round-trips side-by-side compare, and Esc's parent is the left version", () => {
  const r = parseHash("#/p/1/t/2/v/7/vs/5@12.5");
  expect(r).toEqual({ view: "iteration", projectId: 1, editId: 2, iterationId: 7, vsId: 5, seekS: 12.5 });
  expect(routeHash(r)).toBe("#/p/1/t/2/v/7/vs/5@12.5");
  expect(parentRoute(r)).toEqual({ view: "iteration", projectId: 1, editId: 2, iterationId: 7 });
  expect(parseHash("#/p/1/t/2/v/7/vs/7")).toEqual({ view: "iteration", projectId: 1, editId: 2, iterationId: 7 });
  expect(parseHash("#/p/1/t/2/v/7/vs/0")).toEqual({ view: "iteration", projectId: 1, editId: 2, iterationId: 7 });
});

describe("goBack", () => {
  // the module keeps the pages visited in this load; a fresh module starts on the current entry only
  const load = async () => {
    vi.resetModules();
    return import("./useHashRoute");
  };
  const tick = () => new Promise((r) => setTimeout(r, 0)); // lets the browser's hashchange arrive
  const go = async (hash: string) => {
    window.location.hash = hash;
    await tick();
  };

  it("uses the fallback on the page opened first, then goes back after a link", async () => {
    await go("#/p/9");
    const m = await load();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    m.goBack({ view: "projects" });
    expect(back).not.toHaveBeenCalled();
    await tick(); // that fallback was a link: one page now sits behind
    m.goBack({ view: "projects" });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("a replace adds no page, and a browser Back to the first page leaves goBack on its fallback", async () => {
    await go("#/p/8");
    const m = await load();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    m.replaceRoute({ view: "edit", projectId: 8, editId: 1 });
    await tick();
    m.goBack({ view: "projects" }); // the replace is not a page to go back to
    expect(back).not.toHaveBeenCalled();
    await tick();
    await go("#/p/8"); // the browser's Back to the page before (the hash before the newest)
    await go("#/p/8/t/1");
    await go("#/p/8"); // Back again: one page left
    m.goBack({ view: "projects" });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("replacing with the same hash changes nothing", async () => {
    await go("#/p/7");
    const m = await load();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    m.replaceRoute({ view: "project", projectId: 7 }); // same hash: no hashchange
    await go("#/p/7/t/1");
    m.goBack({ view: "projects" });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });
});

