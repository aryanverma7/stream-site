import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FlatsPage } from "./FlatsPage";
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
  { site: "nobroker", status: "connected", detail: null, phone_last4: "0001", plan: "Relax", retry_after: null },
  { site: "magicbricks", status: "blocked", detail: "403 on validate-mobile", phone_last4: null, plan: null, retry_after: 1500 },
];
const RESULT = {
  counts: { found: 3, in_areas: 3, shown: 3, by_source: { nobroker: 3 } },
  errors: {},
  listings: [flat("1", "Lake View", { household: { ...HH, likes: 1, viewed_by: ["kim"] } }), flat("2", "Hill Crest"), flat("9", "Old Mill", { contact: CONTACT, hidden: true })],
};

function backend(me = "sam") {
  const mock = vi.fn((url: string, init?: RequestInit) => {
    const m = init?.method ?? "GET";
    const table: Record<string, [number, unknown]> = {
      "GET /api/flats/me": [200, { username: me, role: "flats" }],
      "GET /api/flats/options": [200, OPTIONS],
      "POST /api/flats/search": [202, { job: "j1" }],
      "GET /api/flats/search/j1": [200, { status: "done", progress: [], result: RESULT, error: null }],
      "GET /api/flats/mem": [200, { mem: { ...MEM, my_role: me === "sam" ? "owner" : "contributor" } }],
      "GET /api/flats/mem/sites": [200, { sites: SITES }],
      "GET /api/flats/contacts": [200, { contacts: [CONTACT], pending_votes: [CONTACT] }],
      "POST /api/flats/marks": [200, { undo_token: "u1" }],
      "POST /api/flats/called": [200, { undo_token: "u2" }],
      "POST /api/flats/viewed": [200, { undo_token: "u3" }],
      "POST /api/flats/undo": [200, { ok: true }],
      "POST /api/flats/mem/members": [200, { mem: { ...MEM, members: [...MEM.members, { username: "lee", role: "contributor" }] } }],
      "POST /api/flats/mem/sites/magicbricks/retry": [200, { ok: true }],
      "POST /api/flats/votes": [200, { votes: { owner: 1, broker: 2, unsure: 0 }, likely_broker: true }],
      "GET /api/flats/lists?kind=liked": [200, { listings: [flat("1", "Lake View", { household: { ...HH, likes: 1 } })] }],
      "GET /api/flats/lists?kind=disliked": [200, { listings: [flat("4", "Damp Court", { household: { ...HH, dislikes: 1, my_mark: "dislike" } })] }],
      "GET /api/flats/lists?kind=viewed": [200, { listings: [] }],
      "GET /api/flats/lists?kind=called": [200, { listings: [flat("9", "Old Mill", { contact: CONTACT })] }],
    };
    const [status, body] = table[`${m} ${url}`] ?? [404, { error: "No" }];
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
    fireEvent.click(within(hill).getByRole("button", { name: "Dislike (0)" }));
    expect(screen.queryByRole("article", { name: "Hill Crest" })).toBeNull();
    expect(await screen.findByText("Disliked")).toBeTruthy();
    expect(screen.queryByText("Liked")).toBeNull(); // one toast at a time
    expect(screen.getByRole("button", { name: "Show hidden (2)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("article", { name: "Hill Crest" })).toBeTruthy();
    await waitFor(() => expect(mock).toHaveBeenCalledWith("/api/flats/undo", expect.objectContaining({ body: JSON.stringify({ undo_token: "u1" }) })));

    fireEvent.click(screen.getByRole("button", { name: "Show hidden (1)" }));
    const old = screen.getByRole("article", { name: "Old Mill" });
    expect(within(old).getByText("Hidden")).toBeTruthy();
    expect(within(old).getByText("+919800000001")).toBeTruthy();
    expect(within(old).getByText("Likely broker")).toBeTruthy();
    expect(within(old).getByText("Votes say broker")).toBeTruthy();
    // revealing is offered where the household has the site signed in
    expect(within(screen.getByRole("article", { name: "Lake View" })).getByRole("button", { name: "Reveal contact" })).toBeTruthy();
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

  it("household: the owner's line, members with the max, add a member, a paused site with Try again, the contact book", async () => {
    const mock = backend();
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Household" }));
    const panel = await screen.findByRole("region", { name: "Household" });
    expect(within(panel).getByText("Everyone in this household uses your site accounts.")).toBeTruthy();
    expect(within(panel).getByText("Members · 2 of 4")).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText("GitHub username to add"), { target: { value: "lee" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Add" }));
    expect(await within(panel).findByText("lee")).toBeTruthy();
    expect(within(panel).getByText("Connected · phone ••0001 · plan Relax")).toBeTruthy();
    expect(within(panel).getByText("Paused for 25 min")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mock).toHaveBeenCalledWith("/api/flats/mem/sites/magicbricks/retry", expect.anything()));

    const book = await screen.findByRole("region", { name: "Contact book" });
    expect(within(book).getByText("Who answered? 1 waiting for your answer.")).toBeTruthy();
    fireEvent.click(within(book).getByRole("button", { name: "Broker" }));
    expect(within(book).getByText(/Broker 3/)).toBeTruthy();
    await waitFor(() => expect(within(book).queryByText(/waiting for your answer/)).toBeNull());
  });

  it("a member sees whose accounts they use and no owner controls", async () => {
    backend("kim");
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Household" }));
    const panel = await screen.findByRole("region", { name: "Household" });
    expect(within(panel).getByText("Everyone in this household uses sam's site accounts.")).toBeTruthy();
    expect(within(panel).queryByLabelText("GitHub username to add")).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("lists: tabs with counts; the Disliked tab clears my dislike", async () => {
    backend();
    render(<FlatsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Our lists" }));
    expect(await screen.findByRole("button", { name: "Liked (1)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Called (1)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Disliked (1)" }));
    const card = screen.getByRole("article", { name: "Damp Court" });
    fireEvent.click(within(card).getByRole("button", { name: "Clear my dislike" }));
    expect(screen.queryByRole("article", { name: "Damp Court" })).toBeNull();
    expect(screen.getByRole("button", { name: "Disliked (0)" })).toBeTruthy();
    expect(await screen.findByText("Dislike cleared")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("article", { name: "Damp Court" })).toBeTruthy();
  });
});
