import { describe, expect, it, afterEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { goBack, parseHash, replaceRoute, routeHash, parentRoute, useHashRoute, type Route } from "./useHashRoute";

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
  it("goes back only when an editor page was pushed behind this one; a replace or a page opened from a link uses the fallback", async () => {
    const tick = () => new Promise((r) => setTimeout(r, 0)); // lets the browser's hashchange arrive
    await tick(); // earlier tests' hash changes
    window.history.replaceState({ editorDepth: 0 }, ""); // as if opened from another site
    window.dispatchEvent(new HashChangeEvent("hashchange")); // the module reads the depth again
    const fresh = goBack;
    const replace = replaceRoute;
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    replace({ view: "edit", projectId: 1, editId: 3 }); // the compare picker: no new entry
    await tick();
    fresh({ view: "edit", projectId: 1, editId: 2 });
    expect(window.location.hash).toBe("#/p/1/t/2");
    expect(back).not.toHaveBeenCalled();
    await tick(); // the fallback was a push: now one editor page sits behind
    fresh({ view: "edit", projectId: 1, editId: 2 });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("a browser Back to the first page leaves goBack on its fallback", async () => {
    const tick = () => new Promise((r) => setTimeout(r, 0));
    await tick();
    window.history.replaceState({ editorDepth: 0 }, ""); // the page loaded here
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    window.location.hash = "#/p/1"; // a link: one page deeper
    await tick();
    expect(window.history.state.editorDepth).toBe(1);
    window.history.replaceState({ editorDepth: 0 }, ""); // a browser Back lands on the stamped first entry
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    goBack({ view: "projects" });
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it("replacing with the same hash leaves the next push counted", async () => {
    const tick = () => new Promise((r) => setTimeout(r, 0));
    await tick();
    window.location.hash = "#/p/1/t/2";
    await tick();
    window.history.replaceState({ editorDepth: 0 }, "");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    replaceRoute({ view: "edit", projectId: 1, editId: 2 }); // same hash: nothing happens
    window.location.hash = "#/p/1";
    await tick();
    expect(window.history.state.editorDepth).toBe(1);
  });
});
