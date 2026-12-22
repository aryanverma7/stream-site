import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { asFetchMock } from "./testUtils";
import type { Listing } from "./useFlatSearch";
import { applyMark, applyVote, EMPTY_COUNTS, filled, inList, isHidden, useFlatLists, useFlatMarks, useHousehold, waitText, type Contact } from "./useHousehold";

const C: Contact = {
  source: "nobroker", listing_id: "1", name: "Ravi", phone: "+919800000001", said_role: "owner", virtual: false, revealed_by: "sam",
  revealed_at: 1, hidden: false, votes: { owner: 1, broker: 1, unsure: 0 }, my_vote: null, likely_broker: false, mismatch: false,
};
const L = { source: "nobroker", id: "1", mode: "rent", household: { ...EMPTY_COUNTS, likes: 1 }, contact: null } as unknown as Listing;

/** A fake hub: `answer(url, method, body)` returns [status, body]. */
function hub(answer: (url: string, method: string, body: Record<string, unknown> | undefined) => [number, unknown]) {
  const mock = vi.fn((url: string, init?: RequestInit) => {
    const [status, body] = answer(url, init?.method ?? "GET", init?.body ? JSON.parse(String(init.body)) : undefined);
    return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
  });
  global.fetch = asFetchMock(mock);
  return mock;
}

describe("household helpers", () => {
  it("a mark replaces the person's own: like, then dislike, then clear", () => {
    const liked = applyMark({ ...EMPTY_COUNTS, likes: 1, dislikes: 1 }, "like");
    expect(liked).toMatchObject({ likes: 2, dislikes: 1, my_mark: "like" });
    const disliked = applyMark(liked, "dislike");
    expect(disliked).toMatchObject({ likes: 1, dislikes: 2, my_mark: "dislike" });
    expect(applyMark(disliked, "clear")).toMatchObject({ likes: 1, dislikes: 1, my_mark: null });
  });

  it("a vote replaces the person's own and flags an owner claim the votes deny", () => {
    const b = applyVote(C, "broker");
    expect(b.votes).toEqual({ owner: 1, broker: 2, unsure: 0 });
    expect(b.mismatch).toBe(true);
    expect(applyVote(b, "owner")).toMatchObject({ votes: { owner: 2, broker: 1, unsure: 0 }, my_vote: "owner", mismatch: false });
  });

  it("hides what the household leans against, called or has the number of", () => {
    expect(isHidden({ ...EMPTY_COUNTS, likes: 1, dislikes: 1 }, null)).toBe(false);
    expect(isHidden({ ...EMPTY_COUNTS, dislikes: 1 }, null)).toBe(true);
    expect(isHidden({ ...EMPTY_COUNTS, called: true }, null)).toBe(true);
    expect(isHidden(EMPTY_COUNTS, C)).toBe(true);
    expect(inList({ ...L, household: { ...EMPTY_COUNTS, viewed_by: ["sam"] } }, "viewed")).toBe(true);
    expect(inList({ ...L, contact: C }, "called")).toBe(true);
    expect(inList(L, "disliked")).toBe(false);
  });

  it("says waits in minutes, then hours", () => {
    expect(waitText(30)).toBe("1 min");
    expect(waitText(1500)).toBe("25 min");
    expect(waitText(7200)).toBe("2 h");
  });
});

describe("useFlatMarks", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("likes at once, shows Undo, and undo restores the card before the hub answers", async () => {
    const mock = hub((url) => (url === "/api/flats/marks" ? [200, { undo_token: "t1" }] : [200, { ok: true }]));
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.mark(L, "like"));
    expect(result.current.view(L).household).toMatchObject({ likes: 2, my_mark: "like" });
    expect(result.current.toast).toMatchObject({ text: "Liked", token: "t1" });
    expect(mock.mock.calls[0][1]?.body).toBe(JSON.stringify({ source: "nobroker", id: "1", kind: "like" }));

    await act(() => result.current.undo());
    expect(result.current.view(L).household).toMatchObject({ likes: 1, my_mark: null });
    expect(result.current.toast).toBeNull();
    expect(mock).toHaveBeenLastCalledWith("/api/flats/undo", expect.objectContaining({ body: JSON.stringify({ undo_token: "t1" }) }));
  });

  it("a listing read from the hub after a change wins over the page's copy of that change", async () => {
    hub(() => [200, { undo_token: "t1" }]);
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.mark(L, "like"));
    const fresher = { ...L, household: { ...EMPTY_COUNTS, likes: 3, my_mark: "like" as const } };
    expect(result.current.view(fresher).household?.likes).toBe(2); // the search result, read before the like
    expect(result.current.view(fresher, result.current.version).household?.likes).toBe(3); // a list read after it
  });

  it("a vote on a contact that came only with a listing shows at once and keeps the hub's tally", async () => {
    hub(() => [200, { votes: { owner: 1, broker: 3, unsure: 0 }, likely_broker: true }]);
    const { result } = renderHook(() => useFlatMarks("sam"));
    const withContact = { ...L, contact: C };
    let pending: Promise<void>;
    act(() => {
      pending = result.current.vote(C, "broker");
    });
    expect(result.current.view(withContact).contact).toMatchObject({ my_vote: "broker", votes: { broker: 2 } });
    await act(() => pending);
    expect(result.current.view(withContact).contact).toMatchObject({ my_vote: "broker", votes: { broker: 3 }, likely_broker: true });
    expect(result.current.book).toHaveLength(1);
  });

  it("a contact book with no household is empty; any other failure is an error with a retry", async () => {
    let status = 403;
    hub(() => (status === 200 ? [200, { contacts: [C] }] : [status, { error: status === 403 ? "Join or create a household first" : "Server error" }]));
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.loadBook());
    expect(result.current.bookError).toBeNull();
    status = 500;
    await act(() => result.current.loadBook());
    expect(result.current.bookError).toBe("Server error");
    status = 200;
    await act(() => result.current.loadBook());
    expect(result.current.bookError).toBeNull();
    expect(result.current.book).toHaveLength(1);
  });

  it("lists: no household reads as empty lists; another failure is an error, and retry reads again", async () => {
    let status = 403;
    hub(() => (status === 200 ? [200, { listings: [L] }] : [status, { error: status === 403 ? "Join or create a household first" : "Server error" }]));
    const { result } = renderHook(() => useFlatLists(0));
    await waitFor(() => expect(result.current.readAt).toBe(0));
    expect(result.current.lists.liked).toEqual([]);
    expect(result.current.error).toBeNull();

    status = 500;
    const failing = renderHook(() => useFlatLists(0));
    await waitFor(() => expect(failing.result.current.error).toBe("Server error"));
    expect(failing.result.current.lists.liked).toBeUndefined(); // never "Liked (0)"
    status = 200;
    act(() => failing.result.current.retry());
    await waitFor(() => expect(failing.result.current.lists.liked).toEqual([filled(L)]));
    expect(failing.result.current.lists.liked?.[0]).toMatchObject({ source: "nobroker", id: "1", also_on: [], unverified: [], stub: true });
    expect(failing.result.current.error).toBeNull();
  });

  it("rolls back when the hub refuses, and the error takes the toast", async () => {
    hub(() => [500, { error: "Database is busy" }]);
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.mark(L, "dislike"));
    expect(result.current.view(L).household).toMatchObject({ likes: 1, dislikes: 0, my_mark: null });
    expect(result.current.toast).toMatchObject({ text: "Database is busy", error: true });
  });

  it("a refused undo (too late) puts the change back", async () => {
    hub((url) => (url === "/api/flats/undo" ? [410, { error: "Too late to undo" }] : [200, { undo_token: "t" }]));
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.called(L));
    expect(result.current.view(L).household?.called).toBe(true);
    await act(() => result.current.undo());
    expect(result.current.view(L).household?.called).toBe(true);
    expect(result.current.toast?.text).toBe("Too late to undo");
  });

  it("one toast at a time, gone after 10 s", async () => {
    vi.useFakeTimers();
    hub(() => [200, { undo_token: "t" }]);
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.mark(L, "like"));
    await act(() => result.current.mark(result.current.view(L), "clear"));
    expect(result.current.toast?.text).toBe("Unliked");
    act(() => void vi.advanceTimersByTime(9_900));
    expect(result.current.toast).not.toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current.toast).toBeNull();
  });

  it("reveal keeps the card shown and fills the book; a vote updates the tally", async () => {
    hub((url) => (url === "/api/flats/contacts/reveal" ? [200, { contact: C }] : [200, { votes: { owner: 1, broker: 2, unsure: 0 }, likely_broker: true }]));
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.reveal(L));
    expect(result.current.view(L)).toMatchObject({ contact: { phone: "+919800000001" }, hidden: false });
    expect(result.current.pending).toHaveLength(1);
    await act(() => result.current.vote(C, "broker"));
    expect(result.current.book[0]).toMatchObject({ my_vote: "broker", likely_broker: true, votes: { broker: 2 } });
    expect(result.current.pending).toHaveLength(0);
  });

  it("a saved number keeps the card shown; Undo drops it even after a vote, and a refused Undo puts it back with the vote", async () => {
    let undoStatus = 200;
    hub((url) =>
      url === "/api/flats/contacts/add"
        ? [200, { contact: { ...C, added: true }, undo_token: "u1" }]
        : url === "/api/flats/undo"
          ? [undoStatus, { error: "Too late" }]
          : [200, { votes: { owner: 1, broker: 2, unsure: 0 }, likely_broker: true }],
    );
    const { result } = renderHook(() => useFlatMarks("sam"));
    const add = () => act(async () => void (await result.current.addContact(L, { phone: "9800000001", name: "", role: "" })));
    await add();
    expect(result.current.view(L)).toMatchObject({ contact: { added: true }, hidden: false });
    await act(() => result.current.vote(result.current.view(L).contact!, "broker"));
    await act(() => result.current.undo());
    expect(result.current.view(L).contact).toBeNull();
    expect(result.current.book).toHaveLength(0);
    await add();
    await act(() => result.current.vote(result.current.view(L).contact!, "broker"));
    undoStatus = 409;
    await act(() => result.current.undo());
    const voted = { added: true, my_vote: "broker", votes: { owner: 1, broker: 2, unsure: 0 }, likely_broker: true };
    expect(result.current.view(L)).toMatchObject({ contact: voted, hidden: false });
    expect(result.current.book).toMatchObject([voted]);
    expect(result.current.toast).toMatchObject({ error: true, text: "Too late" });
  });

  it("a vote answered after the number's Undo does not bring the number back, on the card or in the book", async () => {
    let answer: () => void = () => {};
    const json = (body: unknown) => ({ ok: true, status: 200, json: () => Promise.resolve(body) });
    global.fetch = asFetchMock(
      vi.fn((url: string) =>
        url === "/api/flats/votes"
          ? new Promise((done) => (answer = () => done(json({ votes: { owner: 1, broker: 2, unsure: 0 }, likely_broker: true }))))
          : Promise.resolve(json(url === "/api/flats/contacts/add" ? { contact: { ...C, added: true }, undo_token: "u1" } : { ok: true })),
      ),
    );
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(async () => void (await result.current.addContact(L, { phone: "9800000001", name: "", role: "" })));
    let voting: Promise<void> = Promise.resolve();
    act(() => void (voting = result.current.vote(result.current.view(L).contact!, "broker")));
    await act(() => result.current.undo());
    await act(async () => {
      answer();
      await voting;
    });
    expect(result.current.view(L).contact).toBeNull();
    expect(result.current.book).toHaveLength(0);
  });

  it.each([
    ["not JSON", () => Promise.reject(new SyntaxError("Unexpected token <"))],
    ["null", () => Promise.resolve(null)],
    ["without a contact", () => Promise.resolve({ undo_token: "u1" })],
    ["a contact with no phone", () => Promise.resolve({ contact: {}, undo_token: "u1" })],
  ])("a save answered 200 but %s is an error for the form, and nothing is saved here", async (_what, json) => {
    global.fetch = asFetchMock(vi.fn(() => Promise.resolve({ ok: true, status: 200, json })));
    const { result } = renderHook(() => useFlatMarks("sam"));
    let error: string | null = null;
    await act(async () => void (error = await result.current.addContact(L, { phone: "9800000001", name: "", role: "" })));
    expect(error).toBe("The hub's answer made no sense, so the number may not be saved. Try again.");
    expect(result.current.view(L).contact).toBeNull();
    expect(result.current.toast).toBeNull();
  });

  it("each card's reveal is busy on its own: another one finishing leaves it busy, and a second click sends nothing", async () => {
    const answers: Record<string, () => void> = {};
    const mock = vi.fn((_url: string, init?: RequestInit) => {
      const id = JSON.parse(String(init?.body)).id as string;
      return new Promise((done) => {
        answers[id] = () => done({ ok: true, status: 200, json: () => Promise.resolve({ contact: { ...C, listing_id: id } }) });
      });
    });
    global.fetch = asFetchMock(mock);
    const other = { ...L, id: "2" } as Listing;
    const { result } = renderHook(() => useFlatMarks("sam"));
    let first!: Promise<void>, second!: Promise<void>;
    act(() => void (first = result.current.reveal(L)));
    act(() => void (second = result.current.reveal(other)));
    act(() => void result.current.reveal(L)); // clicked again while its reveal is on its way
    expect(mock).toHaveBeenCalledTimes(2);
    expect(result.current.busy).toEqual(["nobroker:1", "nobroker:2"]);
    await act(async () => {
      answers["2"]();
      await second;
    });
    expect(result.current.busy).toEqual(["nobroker:1"]);
    await act(async () => {
      answers["1"]();
      await first;
    });
    expect(result.current.busy).toEqual([]);
  });

  it("a failed reveal says why, with the wait", async () => {
    hub(() => [429, { error: "nobroker refused the hub lately; try again later", retry_after: 1500 }]);
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.reveal(L));
    expect(result.current.toast?.text).toBe("nobroker refused the hub lately; try again later (try again in 25 min)");
    expect(result.current.view(L).contact).toBeNull();
  });

  it("a contact revealed under another listing's key: votes and hiding change every copy, so a second vote is not counted twice", async () => {
    const other = { ...L, id: "2" } as Listing; // the hub found this flat's contact under listing 1
    hub((url) => (url === "/api/flats/contacts/reveal" ? [200, { contact: C }] : [200, { votes: { owner: 1, broker: 2, unsure: 0 }, likely_broker: true, undo_token: "h" }]));
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.reveal(other));
    await act(() => result.current.vote(result.current.view(other).contact!, "broker"));
    await act(() => result.current.vote(result.current.view(other).contact!, "broker"));
    expect(result.current.view(other).contact).toMatchObject({ my_vote: "broker", votes: { owner: 1, broker: 2 } });
    await act(() => result.current.hideContact(result.current.view(other).contact!));
    expect(result.current.view(other).contact?.hidden).toBe(true);
    expect(result.current.view(L).contact?.hidden).toBe(true);
  });

  it("an earlier refused mark does not undo a later one the hub took", async () => {
    let fail: (v: unknown) => void = () => {};
    let n = 0;
    global.fetch = asFetchMock(
      vi.fn(() =>
        ++n === 1
          ? new Promise((resolve) => (fail = resolve))
          : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ undo_token: "t2" }) }),
      ),
    );
    const { result } = renderHook(() => useFlatMarks("sam"));
    let first: Promise<void> = Promise.resolve();
    act(() => void (first = result.current.mark(L, "like")));
    await act(() => result.current.mark(result.current.view(L), "dislike"));
    await act(async () => {
      fail({ ok: false, status: 500, json: () => Promise.resolve({ error: "Busy" }) });
      await first;
    });
    expect(result.current.view(L).household).toMatchObject({ likes: 1, dislikes: 1, my_mark: "dislike" });
  });

  it("an earlier refused vote does not undo a later one the hub took", async () => {
    let fail: (v: unknown) => void = () => {};
    let n = 0;
    global.fetch = asFetchMock(
      vi.fn(() =>
        ++n === 1
          ? new Promise((resolve) => (fail = resolve))
          : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ votes: { owner: 2, broker: 1, unsure: 0 }, likely_broker: false }) }),
      ),
    );
    const { result } = renderHook(() => useFlatMarks("sam"));
    const withC = { ...L, contact: C };
    let first: Promise<void> = Promise.resolve();
    act(() => void (first = result.current.vote(C, "broker")));
    await act(() => result.current.vote(result.current.view(withC).contact!, "owner"));
    await act(async () => {
      fail({ ok: false, status: 500, json: () => Promise.resolve({ error: "Busy" }) });
      await first;
    });
    expect(result.current.view(withC).contact).toMatchObject({ my_vote: "owner", votes: { owner: 2, broker: 1 } });
  });

  it("a refused hide does not unhide a contact changed since", async () => {
    let fail: (v: unknown) => void = () => {};
    global.fetch = asFetchMock(
      vi.fn((url: string) =>
        url === "/api/flats/contacts/hide"
          ? new Promise((resolve) => (fail = resolve))
          : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ votes: C.votes, likely_broker: false }) }),
      ),
    );
    const { result } = renderHook(() => useFlatMarks("sam"));
    const withC = { ...L, contact: C };
    let hiding: Promise<void> = Promise.resolve();
    act(() => void (hiding = result.current.hideContact(C)));
    await act(() => result.current.vote(result.current.view(withC).contact!, "unsure")); // replaces the hidden copy
    await act(async () => {
      fail({ ok: false, status: 500, json: () => Promise.resolve({ error: "Busy" }) });
      await hiding;
    });
    expect(result.current.view(withC).contact).toMatchObject({ hidden: true, my_vote: "unsure" });
  });

  it("a new search closes the Undo, so neither the page nor the hub is undone", async () => {
    const mock = hub(() => [200, { undo_token: "t" }]);
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.mark(L, "like"));
    expect(result.current.toast).not.toBeNull();
    act(() => result.current.newSearch());
    expect(result.current.toast).toBeNull();
    const fresh = { ...L, household: { ...EMPTY_COUNTS, likes: 5, my_mark: "like" as const } };
    await act(() => result.current.undo());
    expect(result.current.view(fresh).household?.likes).toBe(5);
    expect(mock.mock.calls.some((c) => c[0].endsWith("/undo"))).toBe(false);
  });

  it("a mark answered after a new search opens no Undo", async () => {
    let answer: (v: unknown) => void = () => {};
    global.fetch = asFetchMock(
      vi.fn(() => new Promise((r) => (answer = r))) as unknown as Parameters<typeof asFetchMock>[0],
    );
    const { result } = renderHook(() => useFlatMarks("sam"));
    let marking: Promise<void> = Promise.resolve();
    act(() => void (marking = result.current.mark(L, "like")));
    act(() => result.current.newSearch());
    await act(async () => {
      answer({ ok: true, status: 200, json: () => Promise.resolve({ undo_token: "t" }) });
      await marking;
    });
    expect(result.current.toast).toBeNull();
  });

  it("a new search drops the page's own counts, so the fresh results show", async () => {
    hub(() => [200, { undo_token: "t" }]);
    const { result } = renderHook(() => useFlatMarks("sam"));
    await act(() => result.current.mark(L, "like"));
    act(() => result.current.newSearch());
    const fresh = { ...L, household: { ...EMPTY_COUNTS, likes: 4 } };
    expect(result.current.view(fresh).household?.likes).toBe(4);
  });

  it("a reveal cancelled by Disconnect (409) says so and asks for the household again", async () => {
    hub(() => [409, { error: "nobroker was disconnected meanwhile; nothing was saved" }]);
    const reload = vi.fn();
    const { result } = renderHook(() => useFlatMarks("sam", reload));
    await act(() => result.current.reveal(L));
    expect(result.current.toast?.text).toBe("nobroker was disconnected meanwhile; nothing was saved");
    expect(reload).toHaveBeenCalled();
  });
});

describe("useHousehold", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sign-in: phone, then the captcha picture the person types, then signed in", async () => {
    const sites: Record<string, unknown>[] = [{ site: "magicbricks", status: "signed_out", detail: null, phone_last4: null, plan: null, retry_after: null }];
    const mock = hub((url, method) => {
      if (url === "/api/flats/mem") return [200, { mem: { id: 1, name: "Hunt", owner: "sam", my_role: "owner", members: [], max_members: 4 } }];
      if (url === "/api/flats/mem/sites") return [200, { sites }];
      if (url === "/api/flats/mem/sites/magicbricks/login" && method === "POST") return [200, { login_id: "L1", ask: "captcha", captcha_image: "data:image/png;base64,AA", message: "Type the letters" }];
      if (url === "/api/flats/mem/sites/magicbricks/login/L1") return [200, { login_id: null, ask: null, captcha_image: null, message: "Signed in" }];
      return [404, {}];
    });
    const { result } = renderHook(() => useHousehold());
    await waitFor(() => expect(result.current.sites).toHaveLength(1));
    expect(result.current.canReveal("magicbricks")).toBe(false);
    await act(() => result.current.connect("magicbricks", "9800000001"));
    expect(result.current.steps.magicbricks).toMatchObject({ ask: "captcha", captcha_image: "data:image/png;base64,AA" });
    sites[0] = { ...sites[0], status: "connected", phone_last4: "0001" };
    await act(() => result.current.answer("magicbricks", "x7k2"));
    expect(result.current.steps.magicbricks).toBeUndefined();
    expect(result.current.siteMsg.magicbricks).toBe("Signed in");
    expect(result.current.canReveal("magicbricks")).toBe(true);
    expect(mock.mock.calls.find((c) => c[0].endsWith("/login/L1"))?.[1]?.body).toBe(JSON.stringify({ answer: "x7k2" }));
  });

  it("no household: mem null, nothing to reveal with; create sets it", async () => {
    let mem: unknown = null;
    hub((url, method) => {
      if (url === "/api/flats/mem" && method === "POST") {
        mem = { id: 2, name: "Hunt", owner: "sam", my_role: "owner", members: [{ username: "sam", role: "owner" }], max_members: 4 };
        return [201, { mem }];
      }
      if (url === "/api/flats/mem") return [200, { mem }];
      return [200, { sites: [] }];
    });
    const { result } = renderHook(() => useHousehold());
    await waitFor(() => expect(result.current.mem).toBeNull());
    expect(result.current.canReveal("nobroker")).toBe(false);
    await act(async () => void (await result.current.create("Hunt")));
    expect(result.current.mem?.name).toBe("Hunt");
  });

  it("a failed read is an error with Retry, never 'no household'", async () => {
    let up = false;
    hub((url) => (url === "/api/flats/mem" ? (up ? [200, { mem: null }] : [500, { error: "Database is busy" }]) : [200, { sites: [] }]));
    const { result } = renderHook(() => useHousehold());
    await waitFor(() => expect(result.current.loadError).toBe("Database is busy"));
    expect(result.current.mem).toBeUndefined();
    up = true;
    await act(() => result.current.reload());
    expect(result.current.loadError).toBeNull();
    expect(result.current.mem).toBeNull();
  });

  it("a sign-in cancelled meanwhile (409) drops the step, says why and re-reads the household", async () => {
    let reads = 0;
    hub((url) => {
      if (url === "/api/flats/mem") return reads++ ? [200, { mem: null }] : [200, { mem: { id: 1, name: "Hunt", owner: "sam", my_role: "owner", members: [], max_members: 4 } }];
      if (url === "/api/flats/mem/sites") return [200, { sites: [] }];
      if (url.endsWith("/login")) return [200, { login_id: "L1", ask: "otp", captcha_image: null, message: "Type the code" }];
      return [409, { error: "This sign-in was cancelled" }];
    });
    const { result } = renderHook(() => useHousehold());
    await waitFor(() => expect(result.current.mem).toBeTruthy());
    await act(() => result.current.connect("nobroker", "9800000001"));
    await act(() => result.current.answer("nobroker", "1234"));
    expect(result.current.steps.nobroker).toBeUndefined();
    expect(result.current.siteMsg.nobroker).toMatch(/cancelled/);
    expect(result.current.mem).toBeNull();
  });
});
