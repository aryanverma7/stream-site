import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FlatsPage } from "./FlatsPage";
import { CardHousehold, ContactBook, HouseholdPanel } from "./Household";
import type { FlatMarks, Household } from "@/lib/useHousehold";
import type { Listing } from "@/lib/useFlatSearch";
import { asFetchMock } from "@/lib/testUtils";

const OPTIONS = { amenities: [], furnishing: [], scraped: ["nobroker"], imported: [], society: [], tenant: [], posted_by: [] };
const HH = { likes: 0, dislikes: 0, my_mark: null, viewed_by: [], called: false };
const flat = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  source: "nobroker", id, url: "https://www.nobroker.in/x", mode: "rent", price: 30000, bhk: 2, title: "", deposit: null, carpet_sqft: 900,
  builtup_sqft: null, furnishing: null, floor: null, total_floors: null, society_name: name, locality: "HSR", posted_by: "owner",
  posted_at: null, image: null, area: null, distance_km: null, society_score: 5, society_verdict: "society", society_reasons: [],
  unverified: [], also_on: [], first_seen: null, household: HH, contact: null, hidden: false, ...extra,
});
const CONTACT = {
  source: "nobroker", listing_id: "9", name: "Ravi", phone: "+919800000001", said_role: "owner", virtual: false, revealed_by: "sam",
  revealed_at: 5, hidden: false, votes: { owner: 0, broker: 2, unsure: 0 }, my_vote: null, likely_broker: true, mismatch: true,
};
const MEM = {
  id: 1, name: "Our hunt", owner: "sam", my_role: "owner", max_members: 4,
  members: [{ username: "sam", role: "owner" }, { username: "kim", role: "contributor" }],
};
const SITES = [
  { site: "nobroker", status: "connected", detail: null, phone_last4: "0001", plan: "Relax", retry_after: null, shared_by: ["kim"] },
  { site: "magicbricks", status: "blocked", detail: "403 on validate-mobile", phone_last4: null, plan: null, retry_after: 1500 },
];
const SHOWN = [flat("1", "Lake View", { household: { ...HH, likes: 1, viewed_by: ["kim"] } }), flat("2", "Hill Crest")];
const COUNTS = { found: 3, in_areas: 3, shown: 3, by_source: { nobroker: 3 } };
// Without show_hidden the hub leaves Old Mill out and only counts it; with it, Old Mill comes back marked.
const RESULT = { counts: COUNTS, errors: {}, listings: SHOWN, hidden_count: 1 };
const RESULT_ALL = { counts: COUNTS, errors: {}, listings: [...SHOWN, flat("9", "Old Mill", { contact: CONTACT, hidden: true })], hidden_count: 1 };
const INVITE = { id: 7, name: "Lee's hunt", owner: "lee" };
const memFor = (me: string) => (me === "sam" ? { ...MEM, invites: [{ id: 3, username: "ana" }] } : { ...MEM, my_role: "contributor" });

function backend(me = "sam", mem: unknown = memFor(me)) {
  const mock = vi.fn((url: string, init?: RequestInit) => {
    const m = init?.method ?? "GET";
    const withHidden = String(init?.body ?? "").includes("show_hidden");
    const table: Record<string, [number, unknown]> = {
      "GET /api/flats/me": [200, { username: me, role: "flats" }],
      "GET /api/flats/options": [200, OPTIONS],
      "POST /api/flats/search": [202, { job: withHidden ? "j2" : "j1" }],
      "GET /api/flats/search/j1": [200, { status: "done", progress: [], result: RESULT, error: null }],
      "GET /api/flats/search/j2": [200, { status: "done", progress: [], result: RESULT_ALL, error: null }],
      "GET /api/flats/mem": [200, { mem, invites: mem ? [] : [INVITE] }],
      "POST /api/flats/mem/invites/7/accept": [200, { mem: { ...MEM, name: "Lee's hunt", owner: "lee", my_role: "contributor" } }],
      "POST /api/flats/mem/invites/7/decline": [200, { invites: [] }],
      "DELETE /api/flats/mem/invites/3": [200, { mem: { ...MEM, invites: [] } }],
      "GET /api/flats/mem/sites": [200, { sites: SITES }],
      "GET /api/flats/contacts": [200, { contacts: [CONTACT], pending_votes: [CONTACT] }],
      "POST /api/flats/marks": [200, { undo_token: "u1" }],
      "POST /api/flats/called": [200, { undo_token: "u2" }],
      "POST /api/flats/viewed": [200, { undo_token: "u3" }],
      "POST /api/flats/undo": [200, { ok: true }],
      "POST /api/flats/mem/invites": [201, { mem: { ...MEM, invites: [{ id: 3, username: "ana" }, { id: 4, username: "lee" }] } }],
      "POST /api/flats/mem/sites/magicbricks/retry": [200, { ok: true }],
      "POST /api/flats/votes": [200, { votes: { owner: 1, broker: 2, unsure: 0 }, likely_broker: true }],
      "GET /api/flats/lists?kind=liked": [200, { listings: [flat("1", "Lake View", { household: { ...HH, likes: 1 } })] }],
      "GET /api/flats/lists?kind=disliked": [200, { listings: [flat("4", "Damp Court", { household: { ...HH, dislikes: 1, my_mark: "dislike" } })] }],
      // A flat the hub kept no copy of: only its site, id and the household's view.
      "GET /api/flats/lists?kind=viewed": [200, { listings: [{ source: "nobroker", id: "77", household: { ...HH, viewed_by: ["sam"] }, contact: null }] }],
      "GET /api/flats/lists?kind=called": [200, { listings: [flat("9", "Old Mill", { contact: CONTACT })] }],
    };
    const noHousehold: [number, unknown] = [403, { error: "Join or create a household first" }];
    const [status, body] = (!mem && url.startsWith("/api/flats/lists") ? noHousehold : table[`${m} ${url}`]) ?? [404, { error: "No" }];
    return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
  });
  global.fetch = asFetchMock(mock);
  return mock;
}

async function results() {
  render(<FlatsPage />);
  await screen.findByText("sam");
  fireEvent.change(screen.getByLabelText("Add an area"), { target: { value: "HSR" } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  return screen.findByRole("article", { name: "Lake View" }, { timeout: 4000 });
}

describe("flats household", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = "";
  });

  it("cards: counters, viewed by, hidden flats behind a toggle; dislike hides at once and Undo brings it back", async () => {
    const mock = backend();
    const card = await results();
    expect(within(card).getByRole("button", { name: "Like (1)" }).getAttribute("aria-pressed")).toBe("false");
    expect(within(card).getByText("Viewed by kim")).toBeTruthy();
    expect(screen.queryByRole("article", { name: "Old Mill" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show hidden (1)" })).toBeTruthy();

    fireEvent.click(within(card).getByRole("button", { name: "Like (1)" }));
    expect(within(card).getByRole("button", { name: "Like (2)" }).getAttribute("aria-pressed")).toBe("true");
    const toast = await screen.findByText("Liked");
    expect(toast.closest("[aria-live='polite']")).toBeTruthy();

    const hill = screen.getByRole("article", { name: "Hill Crest" });
    fireEvent.click(within(hill).getByRole("button", { name: "Not for us (0)" }));
    expect(screen.queryByRole("article", { name: "Hill Crest" })).toBeNull();
    expect(await screen.findByText("Marked not for us")).toBeTruthy();
    expect(screen.queryByText("Liked")).toBeNull(); // one toast at a time
    expect(screen.getByRole("button", { name: "Show hidden (2)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("article", { name: "Hill Crest" })).toBeTruthy();
    await waitFor(() => expect(mock).toHaveBeenCalledWith("/api/flats/undo", expect.objectContaining({ body: JSON.stringify({ undo_token: "u1" }) })));

    // Only now is the search asked for the hidden flats: before, the hub only counted them.
    expect(mock).not.toHaveBeenCalledWith("/api/flats/search", expect.objectContaining({ body: expect.stringContaining("show_hidden") }));
    fireEvent.click(screen.getByRole("button", { name: "Show hidden (1)" }));
    const old = await screen.findByRole("article", { name: "Old Mill" }, { timeout: 4000 });
    expect(screen.getByRole("button", { name: "Show hidden (1)" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(old).getByText("Hidden")).toBeTruthy();
    expect(within(old).getByText("+919800000001")).toBeTruthy();
    expect(within(old).getByText("Likely broker")).toBeTruthy();
    expect(within(old).getByText("Votes say broker")).toBeTruthy();
    // revealing is offered where the household has the site signed in
    expect(within(screen.getByRole("article", { name: "Lake View" })).getByRole("button", { name: "Get owner's number" })).toBeTruthy();
  }, 15_000); // two searches, each polled

  it("Get owner's number reveals where the site is signed in, else goes to the sign-in, and is absent where there is none", () => {
    const reveal = vi.fn();
    const signIn = vi.fn();
    const marks = { busy: [], asks: {}, reveal } as unknown as FlatMarks;
    const lake = flat("1", "Lake View") as unknown as Listing;
    const button = () => screen.getByRole("button", { name: "Get owner's number" });
    const { rerender } = render(<CardHousehold l={lake} marks={marks} canReveal={false} />);
    expect(screen.queryByRole("button", { name: "Get owner's number" })).toBeNull();
    rerender(<CardHousehold l={lake} marks={marks} canReveal={false} onSignIn={signIn} />);
    fireEvent.click(button());
    expect([signIn.mock.calls.length, reveal.mock.calls.length]).toEqual([1, 0]);
    rerender(<CardHousehold l={lake} marks={marks} canReveal onSignIn={signIn} />);
    fireEvent.click(button());
    expect([signIn.mock.calls.length, reveal.mock.calls.length]).toEqual([1, 1]);
  });

  /** The page with NoBroker not signed in; with `mem` null, Create makes the household. */
  function signedOutSite(me: string, mem: unknown) {
    const ok = backend(me, mem);
    const json = (status: number, body: unknown) => Promise.resolve({ ok: true, status, json: () => Promise.resolve(body) });
    const mock = vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/flats/mem/sites") return json(200, { sites: [{ ...SITES[0], status: "signed_out", phone_last4: null, plan: null, shared_by: [] }] });
      if (url === "/api/flats/mem" && init?.method === "POST") return json(201, { mem: { ...MEM, name: "Our flat hunt" } });
      return ok(url, init);
    });
    global.fetch = asFetchMock(mock);
    return mock;
  }

  it("Get owner's number, not signed in: the owner lands in that site's phone box with the reason", async () => {
    signedOutSite("sam", memFor("sam"));
    const card = await results();
    fireEvent.click(await within(card).findByRole("button", { name: "Get owner's number" }));
    const box = await screen.findByLabelText("NoBroker mobile number");
    expect(document.activeElement).toBe(box);
    expect(screen.getByText("To get an owner's number, sign in to NoBroker here.")).toBeTruthy();
    // opened from the menu, the same page asks for nothing
    fireEvent.click(screen.getByRole("button", { name: "Our lists" }));
    fireEvent.click(screen.getByRole("button", { name: "Household" }));
    expect(screen.getByLabelText("NoBroker mobile number")).toBeTruthy();
    expect(screen.queryByText(/To get an owner's number/)).toBeNull();
  });

  it("Get owner's number, not the household's owner: the same phone box, for a sign-in of one's own", async () => {
    signedOutSite("kim", memFor("kim"));
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Our lists" }));
    const card = await screen.findByRole("article", { name: "Lake View" });
    fireEvent.click(await within(card).findByRole("button", { name: "Get owner's number" }));
    expect(document.activeElement).toBe(await screen.findByLabelText("NoBroker mobile number"));
  });

  it("Get owner's number with no household: one click creates it, then the wanted site has the focus", async () => {
    const mock = signedOutSite("sam", null);
    const card = await results();
    fireEvent.click(await within(card).findByRole("button", { name: "Get owner's number" }));
    const create = await screen.findByRole("button", { name: "Create" });
    expect(document.activeElement).toBe(create);
    expect((screen.getByLabelText("Household name") as HTMLInputElement).value).toBe("Our flat hunt");
    expect(screen.getByText("MagicBricks")).toBeTruthy();
    fireEvent.click(create);
    const box = await screen.findByLabelText("NoBroker mobile number");
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(mock).toHaveBeenCalledWith("/api/flats/mem", expect.objectContaining({ body: JSON.stringify({ name: "Our flat hunt" }) }));
  });

  /** The page with its own answers for some requests, "METHOD path" to [status, body], a list being used up in order. */
  function hub(own: Record<string, [number, unknown][]>, me = "sam") {
    const ok = backend(me);
    const mock = vi.fn((url: string, init?: RequestInit) => {
      const all = own[`${init?.method ?? "GET"} ${url}`];
      if (!all) return ok(url, init);
      const [status, body] = all.length > 1 ? all.shift()! : all[0];
      return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
    });
    global.fetch = asFetchMock(mock);
    return mock;
  }
  const REVEAL = "POST /api/flats/contacts/reveal";
  const LOGIN = "POST /api/flats/mem/sites/nobroker/login/L1";
  const OTP = { login_id: "L1", ask: "otp", captcha_image: null, message: "NoBroker sent a code by SMS; type it in." };
  const NEEDS = { ...OTP, error: OTP.message, kind: "needs_otp", site: "nobroker", phone_last4: "1234" };
  const REVEALED = { ...CONTACT, listing_id: "1" };
  const typeCode = (card: HTMLElement, label: string, text: string, button: string) => {
    fireEvent.change(within(card).getByLabelText(label), { target: { value: text } });
    fireEvent.click(within(card).getByRole("button", { name: button }));
  };

  it("needs_otp: the code is typed on the card, a wrong one asks again, the right one brings the number", async () => {
    const mock = hub({ [REVEAL]: [[409, NEEDS]], [LOGIN]: [[200, { ...OTP, message: "That code did not work; try again." }], [502, { error: "Could not reach the site; try again" }], [200, { ...OTP, login_id: null, ask: null, contact: REVEALED }]] });
    const card = await results();
    fireEvent.click(await within(card).findByRole("button", { name: "Get owner's number" }));
    expect(await within(card).findByText("NoBroker sent a code to ••1234")).toBeTruthy();
    const box = () => within(card).getByLabelText("Code NoBroker sent to your phone") as HTMLInputElement;
    expect(document.activeElement).toBe(box());
    expect(within(card).queryByText(OTP.message)).toBeNull(); // the title says it already
    expect(within(card).queryByRole("button", { name: "Get owner's number" })).toBeNull();
    typeCode(card, "Code NoBroker sent to your phone", " 1111 ", "Check code");
    expect(await within(card).findByText("That code did not work; try again.")).toBeTruthy();
    expect(mock).toHaveBeenCalledWith("/api/flats/mem/sites/nobroker/login/L1", expect.objectContaining({ body: JSON.stringify({ answer: "1111" }) }));
    expect(box().value).toBe("");
    // a lost network keeps the box; the same code box is there in Details too
    typeCode(card, "Code NoBroker sent to your phone", "2222", "Check code");
    expect((await within(card).findByRole("alert")).textContent).toBe("Could not reach the site; try again");
    fireEvent.click(within(card).getByRole("button", { name: "Details" }));
    const detail = await screen.findByRole("article", { name: "Lake View" });
    expect(within(detail).getByText("NoBroker sent a code to ••1234")).toBeTruthy();
    typeCode(detail, "Code NoBroker sent to your phone", "3333", "Check code");
    const number = await within(detail).findByRole("link", { name: "+919800000001" });
    await waitFor(() => expect(document.activeElement).toBe(number));
    expect(within(detail).queryByText("NoBroker sent a code to ••1234")).toBeNull();
  });

  it("needs_otp with a picture first, then the code; signed in but no number says why", async () => {
    const picture = { ...NEEDS, ask: "captcha", captcha_image: "data:image/png;base64,AA==", message: "Type the characters in the picture." };
    hub({ [REVEAL]: [[409, picture]], [LOGIN]: [[200, OTP], [200, { ...OTP, login_id: null, ask: null, reveal_error: { error: "NoBroker wants a plan", kind: "paywall" } }]] });
    const card = await results();
    fireEvent.click(await within(card).findByRole("button", { name: "Get owner's number" }));
    expect(await within(card).findByText("Type the NoBroker picture, then a code goes to ••1234")).toBeTruthy();
    expect(within(card).getByRole("img", { name: "NoBroker captcha picture" })).toBeTruthy();
    expect(within(card).getByText("Picture").getAttribute("aria-current")).toBe("step");
    typeCode(card, "Letters in the NoBroker picture", "x7Kp", "Continue");
    expect(await within(card).findByText("NoBroker sent a code to ••1234")).toBeTruthy();
    expect(within(card).getByText("Code").getAttribute("aria-current")).toBe("step");
    typeCode(card, "Code NoBroker sent to your phone", "123456", "Check code");
    expect((await within(card).findByRole("alert")).textContent).toBe("Signed in, but no number yet: NoBroker wants a plan");
    expect(document.activeElement).toBe(within(card).getByRole("button", { name: "Get owner's number" }));
  });

  it("needs_otp: too many wrong codes closes the box with the reason; Cancel closes it too", async () => {
    hub({ [REVEAL]: [[409, NEEDS]], [LOGIN]: [[400, { error: "Wrong code too many times; start again." }]] });
    const card = await results();
    const get = () => within(card).findByRole("button", { name: "Get owner's number" });
    fireEvent.click(await get());
    await within(card).findByText("NoBroker sent a code to ••1234");
    typeCode(card, "Code NoBroker sent to your phone", "1", "Check code");
    expect((await within(card).findByRole("alert")).textContent).toBe("Wrong code too many times; start again.");
    fireEvent.click(await get());
    await within(card).findByText("NoBroker sent a code to ••1234");
    expect(within(card).queryByRole("alert")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Cancel" }));
    expect(within(card).queryByText("NoBroker sent a code to ••1234")).toBeNull();
    expect(document.activeElement).toBe(await get());
  });

  const own = (x: object) => ({ site: "nobroker", status: "signed_out", detail: null, phone_last4: null, plan: null, retry_after: null, shared_by: [], ...x });
  async function panelWith(site: object, more: Record<string, [number, unknown][]> = {}, me = "kim") {
    const mock = hub({ "GET /api/flats/mem/sites": [[200, { sites: [own(site)] }]], ...more }, me);
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Household" }));
    const panel = await screen.findByRole("region", { name: "Household" });
    await within(panel).findByText("NoBroker");
    return { mock, panel };
  }

  it("a site someone else connected: says who, cannot be disconnected, and one's own sign-in is optional", async () => {
    const { panel } = await panelWith({ shared_by: ["sam"] });
    expect(within(panel).getByText("Connected by sam, shared with your household")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: /Disconnect/ })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Forget my sign-ins" })).toBeNull();
    expect(within(panel).queryByLabelText("NoBroker mobile number")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Add my own sign-in" }));
    expect(document.activeElement).toBe(within(panel).getByLabelText("NoBroker mobile number"));
    fireEvent.click(screen.getByRole("button", { name: "Our lists" }));
    const card = await screen.findByRole("article", { name: "Lake View" });
    fireEvent.click(within(card).getByRole("button", { name: "Get owner's number" })); // asked for, not sent to the sign-in
    expect(await screen.findByText("No")).toBeTruthy();
  });

  it("a signed-out site with a known number: one click sends the code there, or another number is typed", async () => {
    const START = "POST /api/flats/mem/sites/nobroker/login";
    const { mock, panel } = await panelWith({ phone_last4: "1234" }, { [START]: [[200, OTP]], [LOGIN]: [[400, { error: "Wrong code too many times; start again." }]] });
    fireEvent.click(within(panel).getByRole("button", { name: "Send code to ••1234" }));
    expect(await within(panel).findByText("NoBroker sent a code to ••1234")).toBeTruthy();
    expect(mock).toHaveBeenCalledWith("/api/flats/mem/sites/nobroker/login", expect.objectContaining({ body: "{}" }));
    typeCode(panel, "Code NoBroker sent to your phone", "1", "Check code");
    expect(await within(panel).findByText("Wrong code too many times; start again.")).toBeTruthy();
    expect(within(panel).queryByText("NoBroker sent a code to ••1234")).toBeNull(); // that sign-in is over: start again
    fireEvent.click(within(panel).getByRole("button", { name: "Use another number" }));
    fireEvent.change(within(panel).getByLabelText("NoBroker mobile number"), { target: { value: "98765 45678" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Send code" }));
    expect(await within(panel).findByText("NoBroker sent a code to ••5678")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(document.body.innerHTML).not.toContain("45678");
  });

  it("Forget my sign-ins asks first; Disconnect takes only one's own away", async () => {
    const connected = own({ status: "connected", phone_last4: "1234", shared_by: ["sam"] });
    const { mock, panel } = await panelWith(connected, {
      "GET /api/flats/mem/sites": [[200, { sites: [connected] }], [200, { sites: [own({ phone_last4: "1234", shared_by: ["sam"] })] }], [200, { sites: [own({ shared_by: ["sam"] })] }]],
      "DELETE /api/flats/mem/sites/nobroker": [[200, { ok: true }]],
      "DELETE /api/flats/mem/sites": [[200, { ok: true }]],
    });
    const deletes = () => mock.mock.calls.filter(([, i]) => i?.method === "DELETE").map(([u]) => u);
    const ask = () => fireEvent.click(within(panel).getByRole("button", { name: "Disconnect my NoBroker" }));
    ask();
    const confirm = within(panel).getByRole("group", { name: "Disconnect my NoBroker" });
    expect(confirm.textContent).toContain("your household can no longer use it. It can still use sam's.");
    const keep = within(confirm).getByRole("button", { name: "Keep it" });
    expect(document.activeElement).toBe(keep);
    fireEvent.click(keep);
    expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Disconnect my NoBroker" }));
    expect(deletes()).toEqual([]);
    ask();
    fireEvent.click(within(panel).getByRole("button", { name: "Disconnect it" }));
    expect(await within(panel).findByText("Connected by sam, shared with your household")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Forget my sign-ins" }));
    expect(within(panel).getByText("Forget your sign-in to NoBroker? The hub deletes your session and phone number, and your household can no longer use it.")).toBeTruthy();
    expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Keep it" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Keep it" }));
    expect(deletes()).toEqual(["/api/flats/mem/sites/nobroker"]);
    fireEvent.click(within(panel).getByRole("button", { name: "Forget my sign-ins" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Forget it" }));
    expect(await within(panel).findByText("Your sign-in is forgotten.")).toBeTruthy();
    expect(deletes()).toEqual(["/api/flats/mem/sites/nobroker", "/api/flats/mem/sites"]);
  });

  /** Holds back the replies to one request, "METHOD path"; each `reply` answers the oldest one waiting. */
  function held(mock: ReturnType<typeof hub>, key: string) {
    const real = mock.getMockImplementation()!;
    const waiting: { ok: (r: { ok: boolean; status: number; json: () => Promise<unknown> }) => void; fail: (e: Error) => void }[] = [];
    let sent = 0;
    mock.mockImplementation((url, init) => {
      if (`${init?.method ?? "GET"} ${url}` !== key) return real(url, init);
      sent++;
      return new Promise((ok, fail) => waiting.push({ ok, fail })) as ReturnType<typeof real>;
    });
    return {
      sent: () => sent,
      reply: (status: number, body: unknown) => act(async () => waiting.shift()!.ok({ ok: status < 300, status, json: () => Promise.resolve(body) })),
      lose: () => act(async () => waiting.shift()!.fail(new Error("Failed to fetch"))),
    };
  }
  const START = "POST /api/flats/mem/sites/nobroker/login";

  it.each([
    ["Send code to ••1234", "1234"],
    ["Send code", null],
  ])("a double click on '%s' sends one request, and the button works again after an error or a lost network", async (label, phone_last4) => {
    const { mock, panel } = await panelWith({ phone_last4 });
    const login = held(mock, START);
    if (!phone_last4) fireEvent.change(within(panel).getByLabelText("NoBroker mobile number"), { target: { value: "9876545678" } });
    const send = () => within(panel).getByRole("button", { name: label }) as HTMLButtonElement;
    // Both clicks in one act: the second comes before the page has drawn the disabled button.
    const twice = () => act(() => { const b = send(); b.click(); b.click(); });
    twice();
    expect(login.sent()).toBe(1);
    expect((within(panel).getByRole("button", { name: "Sending…" }) as HTMLButtonElement).disabled).toBe(true);
    await login.reply(502, { error: "The site did not answer" });
    expect(within(panel).getByText("The site did not answer")).toBeTruthy();
    expect(send().disabled).toBe(false);
    twice();
    expect(login.sent()).toBe(2);
    await login.lose();
    expect(send().disabled).toBe(false);
    twice();
    expect(login.sent()).toBe(3);
    await login.reply(200, OTP);
    expect(within(panel).getByLabelText("Code NoBroker sent to your phone")).toBeTruthy();
  });

  it.each(["otp", "captcha"])("a double answer to the %s step sends one request; Cancel while it waits keeps the box closed", async (kind) => {
    const { mock, panel } = await panelWith({ phone_last4: "1234" }, { [START]: [[200, { ...OTP, ask: kind }]] });
    const answer = held(mock, LOGIN);
    const [label, button] = kind === "otp" ? ["Code NoBroker sent to your phone", "Check code"] : ["Letters in the NoBroker picture", "Continue"];
    fireEvent.click(within(panel).getByRole("button", { name: "Send code to ••1234" }));
    const form = (await within(panel).findByLabelText(label)).closest("form")!;
    fireEvent.change(within(form).getByLabelText(label), { target: { value: "42" } });
    act(() => { const b = within(form).getByRole("button", { name: button }); b.click(); b.click(); });
    expect(answer.sent()).toBe(1);
    expect((within(form).getByRole("button", { name: "Checking…" }) as HTMLButtonElement).disabled).toBe(true);
    await answer.reply(409, { error: "Still waiting for the site" });
    typeCode(panel, label, "42", button); // the box works again
    expect(answer.sent()).toBe(2);
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel" }));
    await answer.reply(200, OTP);
    expect(within(panel).queryByRole("form", { name: "Sign in to NoBroker" })).toBeNull();
    expect((within(panel).getByRole("button", { name: "Send code to ••1234" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a code asked for before Forget my sign-ins never opens its box afterwards", async () => {
    const { mock, panel } = await panelWith({}, {
      "GET /api/flats/mem/sites": [[200, { sites: [own({ phone_last4: "1234" })] }], [200, { sites: [own({})] }]],
      "DELETE /api/flats/mem/sites": [[200, { ok: true }]],
    });
    const login = held(mock, START);
    fireEvent.click(within(panel).getByRole("button", { name: "Send code to ••1234" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Forget my sign-ins" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Forget it" }));
    await within(panel).findByText("Your sign-in is forgotten.");
    await login.reply(200, OTP);
    expect(within(panel).queryByRole("form", { name: "Sign in to NoBroker" })).toBeNull();
  });

  it("the forgotten line does not return when a later sign-in is disconnected", async () => {
    const connected = own({ status: "connected", phone_last4: "5678" });
    const { panel } = await panelWith({}, {
      "GET /api/flats/mem/sites": [[200, { sites: [own({ phone_last4: "1234" })] }], [200, { sites: [own({})] }], [200, { sites: [connected] }], [200, { sites: [own({})] }]],
      "DELETE /api/flats/mem/sites": [[200, { ok: true }]],
      "DELETE /api/flats/mem/sites/nobroker": [[200, { ok: true }]],
      [START]: [[200, { login_id: null, ask: null, captcha_image: null, message: "Connected" }]],
    });
    fireEvent.click(within(panel).getByRole("button", { name: "Forget my sign-ins" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Forget it" }));
    expect(await within(panel).findByText("Your sign-in is forgotten.")).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText("NoBroker mobile number"), { target: { value: "9876545678" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Send code" }));
    fireEvent.click(await within(panel).findByRole("button", { name: "Disconnect my NoBroker" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Disconnect it" }));
    expect(await within(panel).findByText("Not connected")).toBeTruthy();
    expect(within(panel).queryByText("Your sign-in is forgotten.")).toBeNull();
  });

  it("Forget my sign-ins with two of them speaks of both", async () => {
    const two = [own({ phone_last4: "1234" }), own({ site: "magicbricks", phone_last4: "1234" })];
    const { panel } = await panelWith({}, { "GET /api/flats/mem/sites": [[200, { sites: two }]] });
    fireEvent.click(within(panel).getByRole("button", { name: "Forget my sign-ins" }));
    expect(within(panel).getByText("Forget your sign-ins to NoBroker and MagicBricks? The hub deletes your sessions and phone numbers, and your household can no longer use them.")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Forget them" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Keep them" })).toBeTruthy();
  });

  it("a member's ended sign-in: says whom to ask, with the site's proper name", async () => {
    hub({ [REVEAL]: [[409, { error: "Ask kim to sign in to nobroker again" }]] });
    const card = await results();
    fireEvent.click(await within(card).findByRole("button", { name: "Get owner's number" }));
    expect(await screen.findByText("Ask kim to sign in to NoBroker again")).toBeTruthy();
  });

  const SAVED = { ...CONTACT, source: "acres99", listing_id: "5", name: "Asha", phone: "+919812345678", revealed_by: "sam", likely_broker: false, mismatch: false, votes: { owner: 0, broker: 0, unsure: 0 }, title: "Palm Grove", added: true };
  /** The page with one flat per contact_mode; the hub refuses a phone that is not 10 digits. */
  function savingHub(mem: unknown = memFor("sam")) {
    const ok = backend("sam", mem);
    const listings = [flat("5", "Palm Grove", { source: "acres99", url: "https://www.99acres.com/x", contact_mode: "manual" }), flat("1", "Lake View", { contact_mode: "reveal" }), flat("2", "Hill Crest", { source: "housing" })];
    const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
    const mock = vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/flats/search/j1") return json(200, { status: "done", progress: [], result: { ...RESULT, listings, hidden_count: 0 }, error: null });
      if (url === "/api/flats/contacts/add") {
        const phone = JSON.parse(String(init?.body)).phone;
        return phone.length === 10 ? json(200, { contact: SAVED, undo_token: "u9" }) : json(400, { error: "Give a 10-digit phone number" });
      }
      return ok(url, init);
    });
    global.fetch = asFetchMock(mock);
    return mock;
  }

  it("a manual flat: the number is saved from the card, a refusal keeps what was typed, Undo takes it back", async () => {
    const mock = savingHub();
    await results();
    const card = screen.getByRole("article", { name: "Palm Grove" });
    const open = await within(card).findByRole("button", { name: "Save owner's number" });
    expect(within(card).queryByRole("button", { name: "Get owner's number" })).toBeNull();
    fireEvent.click(open);
    const form = within(card).getByRole("form", { name: "Save owner's number" });
    const phone = within(form).getByLabelText("Phone number") as HTMLInputElement;
    expect(document.activeElement).toBe(phone);
    expect(within(card).queryByRole("button", { name: "Save owner's number" })).toBeNull(); // hidden while its form is open
    expect(within(form).getByText("Open the flat on 99acres, view the number there, then save it here.")).toBeTruthy();
    expect(within(form).getByRole("link", { name: "Open on 99acres" }).getAttribute("href")).toBe("https://www.99acres.com/x");

    fireEvent.keyDown(phone, { key: "Escape" });
    expect(within(card).queryByRole("form")).toBeNull();
    expect(document.activeElement).toBe(open);

    fireEvent.click(open);
    const field = (name: string) => within(card).getByLabelText(name) as HTMLInputElement;
    const save = () => within(card).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true); // the phone is required
    fireEvent.change(field("Phone number"), { target: { value: "98123" } });
    fireEvent.change(field("Name (optional)"), { target: { value: "Asha" } });
    fireEvent.change(field("Role (optional)"), { target: { value: "owner" } });
    fireEvent.click(save());
    expect((await within(card).findByRole("alert")).textContent).toBe("Give a 10-digit phone number");
    expect([field("Phone number").value, field("Name (optional)").value, field("Role (optional)").value]).toEqual(["98123", "Asha", "owner"]);

    fireEvent.change(field("Phone number"), { target: { value: "9812345678" } });
    fireEvent.click(save());
    const number = await within(card).findByRole("link", { name: "+919812345678" });
    expect(within(card).getByText("Added by hand")).toBeTruthy();
    expect(within(card).queryByRole("form")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(number));
    expect(mock).toHaveBeenCalledWith("/api/flats/contacts/add", expect.objectContaining({ body: JSON.stringify({ source: "acres99", id: "5", phone: "9812345678", name: "Asha", role: "owner" }) }));
    expect(screen.getByText("Number saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(within(card).queryByText("+919812345678")).toBeNull();
    expect(within(card).getByRole("button", { name: "Save owner's number" })).toBeTruthy();
    await waitFor(() => expect(mock).toHaveBeenCalledWith("/api/flats/undo", expect.objectContaining({ body: JSON.stringify({ undo_token: "u9" }) })));
  });

  it("a number saved on the card and undone in Details is gone there and back on the card", async () => {
    savingHub();
    await results();
    const card = screen.getByRole("article", { name: "Palm Grove" });
    fireEvent.click(await within(card).findByRole("button", { name: "Save owner's number" }));
    fireEvent.change(within(card).getByLabelText("Phone number"), { target: { value: "9812345678" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await within(card).findByRole("link", { name: "+919812345678" });
    fireEvent.click(within(card).getByRole("button", { name: "Details" }));
    await screen.findByRole("button", { name: "Back to results" });
    expect(screen.getByRole("link", { name: "+919812345678" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByText("+919812345678")).toBeNull();
    expect(screen.getByRole("button", { name: "Save owner's number" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    const again = await screen.findByRole("article", { name: "Palm Grove" });
    expect(within(again).queryByText("+919812345678")).toBeNull();
  });

  it("a save the hub answers with a page instead of JSON: the form says so and keeps what was typed", async () => {
    const ok = savingHub();
    global.fetch = asFetchMock(
      vi.fn((url: string, init?: RequestInit) =>
        url === "/api/flats/contacts/add" ? Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError("Unexpected token <")) }) : ok(url, init),
      ),
    );
    await results();
    const card = screen.getByRole("article", { name: "Palm Grove" });
    fireEvent.click(await within(card).findByRole("button", { name: "Save owner's number" }));
    fireEvent.change(within(card).getByLabelText("Phone number"), { target: { value: "9812345678" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect((await within(card).findByRole("alert")).textContent).toMatch(/may not be saved/);
    expect((within(card).getByLabelText("Phone number") as HTMLInputElement).value).toBe("9812345678");
  });

  it("a reveal flat keeps Get owner's number and offers the same form; an older hub's flat has neither new button", async () => {
    savingHub();
    const lake = await results();
    expect(await within(lake).findByRole("button", { name: "Get owner's number" })).toBeTruthy();
    fireEvent.click(within(lake).getByRole("button", { name: "I have it already" }));
    expect(within(lake).getByRole("form", { name: "Save owner's number" })).toBeTruthy();
    fireEvent.click(within(lake).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(within(lake).getByRole("button", { name: "I have it already" }));
    fireEvent.click(within(lake).getByRole("button", { name: "Details" })); // the detail view offers both too
    expect(await screen.findByRole("button", { name: "I have it already" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    const old = await screen.findByRole("article", { name: "Hill Crest" });
    expect(within(old).queryByRole("button", { name: /owner's number|I have it already/ })).toBeNull();
  });

  it("no household: Save owner's number leads to Household with the reason", async () => {
    savingHub(null);
    await results();
    fireEvent.click(await within(screen.getByRole("article", { name: "Palm Grove" })).findByRole("button", { name: "Save owner's number" }));
    const create = await screen.findByRole("button", { name: "Create" });
    expect(document.activeElement).toBe(create);
    expect(screen.getByText("To save an owner's number, create a household first: it keeps the numbers you save.")).toBeTruthy();
  });

  it("contact book: the flat's title before the site and the badge; without a title, the listing's id as before", () => {
    const marks = { book: [SAVED, CONTACT], pending: [], bookError: null } as unknown as FlatMarks;
    render(<ContactBook marks={marks} />);
    const [added, old] = screen.getAllByRole("listitem");
    expect(within(added).getByText("Palm Grove · 99acres")).toBeTruthy();
    expect(within(added).getByText("Added by hand")).toBeTruthy();
    expect(within(added).getByText("Saved as owner")).toBeTruthy();
    expect(within(old).getByText("NoBroker listing 9")).toBeTruthy();
    expect(within(old).getByText("Site says owner")).toBeTruthy();
    expect(within(old).queryByText("Added by hand")).toBeNull();
  });

  it("Show hidden refused by the hub: the toggle goes back off and the error shows", async () => {
    const ok = backend();
    global.fetch = asFetchMock(
      vi.fn((url: string, init?: RequestInit) =>
        url === "/api/flats/search" && String(init?.body).includes("show_hidden")
          ? Promise.resolve({ ok: false, status: 409, json: () => Promise.resolve({ error: "busy" }) })
          : ok(url, init),
      ),
    );
    await results();
    fireEvent.click(screen.getByRole("button", { name: "Show hidden (1)" }));
    expect(await screen.findByText("A search is already running. Wait for it to finish.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show hidden (1)" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("article", { name: "Lake View" })).toBeTruthy();
  });

  it("Show hidden taken by the hub but its job failed: the toggle is off when results come back", async () => {
    const ok = backend();
    global.fetch = asFetchMock(
      vi.fn((url: string, init?: RequestInit) =>
        url === "/api/flats/search/j2"
          ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ status: "failed", progress: [], result: null, error: "Source down" }) })
          : ok(url, init),
      ),
    );
    await results();
    fireEvent.click(screen.getByRole("button", { name: "Show hidden (1)" }));
    expect(await screen.findByText("The search failed: Source down", {}, { timeout: 4000 })).toBeTruthy();
    // Show hidden again from the failure's last query: the hub is asked afresh, not skipped as already shown.
    global.fetch = asFetchMock(ok);
    fireEvent.click(screen.getByRole("button", { name: "Back to the search" }));
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("article", { name: "Lake View" }, { timeout: 4000 });
    expect(screen.getByRole("button", { name: "Show hidden (1)" }).getAttribute("aria-pressed")).toBe("false");
  }, 15_000);

  it("Results keep the last search's mode when the form's mode changes", async () => {
    backend();
    const card = await results();
    expect(within(card).getByText("₹30,000")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change search" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Rent or buy" })).getByRole("button", { name: "Buy" }));
    fireEvent.click(screen.getByRole("button", { name: "Last results" }));
    const again = screen.getByRole("article", { name: "Lake View" });
    expect(within(again).getByText("₹30,000")).toBeTruthy();
    fireEvent.click(within(again).getByRole("button", { name: /Details/ }));
    expect(await screen.findByText(/^per month/)).toBeTruthy();
    expect(screen.queryByText(/^total price/)).toBeNull();
  });

  it("opening a listing marks it viewed; Mark called gives a toast", async () => {
    const mock = backend();
    const card = await results();
    fireEvent.click(within(card).getByRole("button", { name: /Details/ }));
    const detail = await screen.findByRole("article", { name: "Lake View" });
    expect(within(detail).getByText("Viewed by kim, sam")).toBeTruthy();
    expect(mock).toHaveBeenCalledWith("/api/flats/viewed", expect.anything());
    fireEvent.click(within(detail).getByRole("button", { name: "Mark called" }));
    expect(within(detail).getByText("Called")).toBeTruthy();
    expect(await screen.findByText("Marked called")).toBeTruthy();
  });

  it("household: the owner's line, members and invites with the max, invite and cancel, a paused site with Try again, the contact book", async () => {
    const mock = backend();
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Household" }));
    const panel = await screen.findByRole("region", { name: "Household" });
    expect(within(panel).getByText(/^Each person signs in with their own number/)).toBeTruthy();
    expect(within(panel).getByText("Members · 3 of 4")).toBeTruthy(); // a pending invite holds a place
    fireEvent.change(within(panel).getByLabelText("GitHub username to invite"), { target: { value: "lee" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Invite" }));
    expect(await within(panel).findByText("lee")).toBeTruthy();
    expect(within(panel).getByText("Members · 4 of 4")).toBeTruthy();
    expect(within(panel).queryByLabelText("GitHub username to invite")).toBeNull(); // full
    expect(mock).toHaveBeenCalledWith("/api/flats/mem/invites", expect.objectContaining({ body: JSON.stringify({ username: "lee" }) }));
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel the invite to ana" }));
    await waitFor(() => expect(within(panel).queryByText("ana")).toBeNull());
    expect(within(panel).getByText("Connected by you and kim, shared with your household")).toBeTruthy();
    expect(within(panel).getByText("Your phone ••0001 · plan Relax")).toBeTruthy();
    expect(within(panel).getByText("Paused for 25 min")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mock).toHaveBeenCalledWith("/api/flats/mem/sites/magicbricks/retry", expect.anything()));

    const book = await screen.findByRole("region", { name: "Contact book" });
    expect(within(book).getByText("Who answered? 1 waiting for your answer.")).toBeTruthy();
    fireEvent.click(within(book).getByRole("button", { name: "Broker" }));
    expect(within(book).getByText(/Broker 3/)).toBeTruthy();
    await waitFor(() => expect(within(book).queryByText(/waiting for your answer/)).toBeNull());
  });

  it("a member has their own sign-ins but no controls over the members", async () => {
    backend("kim");
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Household" }));
    const panel = await screen.findByRole("region", { name: "Household" });
    expect(within(panel).queryByLabelText("GitHub username to invite")).toBeNull();
    expect(within(panel).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("an invited person sees the invite and accepts it; with no household the lists are empty, not an error", async () => {
    const mock = backend("kim", null);
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Our lists" }));
    expect(await screen.findByRole("tab", { name: "Liked (0)" })).toBeTruthy();
    expect(screen.getByText("Nothing here yet.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Household" }));
    const panel = await screen.findByRole("region", { name: "Household" });
    expect(within(panel).getByText("lee invited you to Lee's hunt")).toBeTruthy();
    expect(within(panel).getByText("Accepting shares your likes, dislikes and site sign-ins with the household.")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Accept" }));
    expect(await within(panel).findByText("Members · 2 of 4")).toBeTruthy();
    expect(within(panel).queryByText("lee invited you to Lee's hunt")).toBeNull();
    expect(mock).toHaveBeenCalledWith("/api/flats/mem/invites/7/accept", expect.objectContaining({ method: "POST" }));
  });

  it("a household that could not be read shows the error and Retry, not 'Create household'", async () => {
    const ok = backend();
    let down = true;
    global.fetch = asFetchMock(
      vi.fn((url: string, init?: RequestInit) =>
        url === "/api/flats/mem" && down ? Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: "Database is busy" }) }) : ok(url, init),
      ),
    );
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Household" }));
    expect(await screen.findByText(/Couldn't read your household: Database is busy/)).toBeTruthy();
    expect(screen.queryByLabelText("Household name")).toBeNull();
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Members · 3 of 4")).toBeTruthy();
  });

  it("a failed re-read keeps the household on screen, with the error and Retry above it", () => {
    const reload = vi.fn();
    const hh = { mem: MEM, invites: [], sites: [], steps: {}, siteMsg: {}, error: null, loadError: "Database is busy", reload } as unknown as Household;
    render(<HouseholdPanel hh={hh} />);
    expect(screen.getByText(/Couldn't read your household: Database is busy/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Our hunt" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(reload).toHaveBeenCalled();
  });

  it("an invited person may decline", async () => {
    backend("kim", null);
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Household" }));
    const panel = await screen.findByRole("region", { name: "Household" });
    fireEvent.click(within(panel).getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(within(panel).queryByText(/invited you/)).toBeNull());
    expect(within(panel).getByLabelText("Household name")).toBeTruthy();
  });

  it("lists: tabs with counts; the Not for us tab removes my mark", async () => {
    backend();
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Our lists" }));
    expect(await screen.findByRole("tab", { name: "Liked (1)" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Called (1)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Not for us (1)" }));
    const card = screen.getByRole("article", { name: "Damp Court" });
    fireEvent.click(within(card).getByRole("button", { name: "Remove my not for us" }));
    expect(screen.queryByRole("article", { name: "Damp Court" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Not for us (0)" })).toBeTruthy();
    expect(await screen.findByText("Not for us removed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("article", { name: "Damp Court" })).toBeTruthy();
  });

  it("lists: a flat the hub kept no copy of shows as a small card with its site, id and actions", async () => {
    backend();
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Our lists" }));
    fireEvent.click(await screen.findByRole("tab", { name: "Viewed (1)" }));
    const card = screen.getByRole("article", { name: "NoBroker listing 77" });
    expect(within(card).getByText("Details no longer kept")).toBeTruthy();
    expect(within(card).getByText("Listing 77")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /Details/ })).toBeNull();
    expect(within(card).getAllByRole("button").length).toBeGreaterThan(0); // the household's actions
  });
});
