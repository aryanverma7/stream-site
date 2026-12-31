import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Kept, PLAIN } from "@/lib/reelFinder";
import { useReelPosting, type Post, type Posting, type ReelPosting } from "@/lib/useReelPosting";
import type { ReelsHub } from "@/lib/useReels";
import { OwnerHome } from "./OwnerHome";
import { HOME, POSTING } from "./Placeholders";
import { PostingPage, textsForm } from "./PostingPage";
import { PlatformState, ReelStats, Retention } from "./ReelStats";

const points = [0, 0.5, 1].map((ratio, i) => ({ ratio, watching: [1, 0.6, 0.4][i], relative: i ? 0.7 : null }));
const post = {
  id: 4,
  key: "a_1",
  name: "Ace",
  game: "valorant",
  slot_at: 1798518600,
  platforms: {
    youtube: { state: "done", version: 1, title: "Ace", url: "https://y/1", snapshots: [{ age_h: 48, taken_at: 1, values: { views: 1000, engagedViews: 473, likes: null } }] },
    instagram: { state: "unsure", version: 1, title: "Ace", error: "Instagram did not answer" },
  },
} as unknown as Post;
const fake = (more: object = {}) => ({ data: POSTING, stats: [], drafts: { titles: {}, texts: null }, titleState: {}, loadStats: vi.fn(), settle: vi.fn(async () => {}), enable: vi.fn(async () => {}), typeTitle: vi.fn(), saveTitle: vi.fn(async () => null), ...more }) as unknown as ReelPosting;

describe("Retention", () => {
  it("plays from the moment Enter is pressed on, and from the words under it", () => {
    const play = vi.fn();
    render(<Retention points={points} duration={30} onPlay={play} />);
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "1" } });
    expect(slider).toHaveAttribute("aria-valuetext", "0:15: 60% still watching");
    fireEvent.keyDown(slider, { key: "Enter" });
    expect(play).toHaveBeenLastCalledWith(15);
    fireEvent.click(screen.getByRole("button", { name: "Play from 0:30" })); // fewer than half are left
    expect(play).toHaveBeenLastCalledWith(30);
    expect(within(screen.getByRole("table", { hidden: true })).getAllByRole("row", { hidden: true })).toHaveLength(4);
  });
  it("offers nothing to play once the reel is gone", () => {
    render(<Retention points={points} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/Tap the curve/)).toBeNull();
  });
});

describe("ReelStats", () => {
  it("keeps the platforms apart, and never shows a value that was not given as 0", () => {
    render(<ReelStats post={post} posting={fake()} />);
    const youtube = screen.getByRole("region", { name: "YouTube statistics" });
    expect(within(youtube).getByText("Engaged share").nextElementSibling).toHaveTextContent("47.3%");
    expect(within(youtube).getByText("Likes").nextElementSibling).toHaveTextContent("not given");
    expect(screen.getByRole("button", { name: "48 hours" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "7 days" })).toBeDisabled();
    expect(within(screen.getByRole("region", { name: "Instagram statistics" })).queryByText("Views")).toBeNull();
  });
});

describe("ReelStats without an answer", () => {
  it("offers to try again instead of loading for ever", () => {
    const loadStats = vi.fn(async () => {});
    const bare = { ...post, platforms: { youtube: { ...post.platforms.youtube!, snapshots: undefined } } };
    const { rerender } = render(<ReelStats post={bare} posting={fake({ stats: null })} />);
    expect(screen.getByText("Loading the numbers")).toBeInTheDocument();
    rerender(<ReelStats post={bare} posting={fake({ stats: null, statsFailed: true, loadStats })} />);
    expect(screen.queryByText("Loading the numbers")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("did not answer");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(loadStats).toHaveBeenCalled();
  });
});

describe("a post nobody is sure about", () => {
  it("asks before it goes out a second time", async () => {
    const posting = fake();
    render(<PlatformState post={post} id="instagram" posting={posting} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(posting.settle).not.toHaveBeenCalled();
    expect(screen.getByText(/people would see it twice/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "It is not there, post it" }));
    expect(posting.settle).toHaveBeenCalledWith(4, "instagram", "retry", "");
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("PostingPage", () => {
  const page = (data: Posting, tab: "schedule" | "titles" | "texts", posting = fake()) => {
    render(<PostingPage data={data} posting={posting} tab={tab} known={new Set()} />);
    return posting;
  };
  it("does not offer to start while an account is missing", () => {
    page({ ...POSTING, enabled: false, connected: false, accounts: { ...POSTING.accounts, instagram: { connected: false, name: null } } }, "schedule");
    expect(screen.queryByRole("button", { name: "Start posting" })).toBeNull();
    expect(screen.getByRole("link", { name: "Connect Instagram" })).toHaveAttribute("href", "/auth/instagram/login");
  });
  describe("accounts", () => {
    const now = () => Date.now() / 1000;
    const box = (youtube: Posting["accounts"]["youtube"], checkAccount = vi.fn()) => {
      page({ ...POSTING, accounts: { ...POSTING.accounts, youtube } }, "schedule", fake({ checkAccount }));
      return within(within(screen.getByRole("list", { name: "Accounts" })).getAllByRole("listitem")[0]);
    };
    it.each([
      ["never tested", { ok: null, checked_at: null }, "Not tested yet"],
      ["works", { ok: true, checked_at: now() }, "Working, checked just now"],
      ["worked earlier", { ok: true, checked_at: Date.UTC(2026, 0, 2, 6, 30) / 1000 }, /^Working, checked .*2 Jan, 12:00$/],
      ["gave no answer", { ok: null, checked_at: now() }, "No answer from YouTube, try again"],
    ])("says Connected and the name when the login %s", (_, more, line) => {
      const it = box({ connected: true, name: "DualBladeX", ...more });
      expect(it.getByText("Connected")).toBeInTheDocument();
      expect(it.getByText("DualBladeX")).toBeInTheDocument();
      expect(it.getByText(line)).toBeInTheDocument();
      expect(it.getByRole("button", { name: "Test YouTube" })).toBeInTheDocument();
      expect(it.getByRole("link", { name: "Reconnect YouTube" })).toHaveClass("rr-quiet");
    });
    it("makes connecting again the main button only when the login is lost", () => {
      const it = box({ connected: true, name: "DualBladeX", ok: false, checked_at: now() });
      expect(it.getByText("Login stopped working, connect again")).toBeInTheDocument();
      expect(it.queryByText("Connected")).toBeNull();
      expect(it.getByRole("link", { name: "Reconnect YouTube" })).toHaveClass("rr-main");
    });
    it("shows Connected and no test on an older backend, and no test without a login", () => {
      const old = box({ connected: true, name: "DualBladeX" });
      expect(old.getByText("Connected")).toBeInTheDocument();
      expect(old.queryByRole("button")).toBeNull();
      cleanup();
      const none = box({ connected: false, name: null, ok: null, checked_at: null });
      expect(none.getByText("Not connected")).toBeInTheDocument();
      expect(none.queryByRole("button")).toBeNull();
      expect(none.getByRole("link", { name: "Connect YouTube" })).toHaveClass("rr-main");
    });
    it("tests, and says what is wrong or that the site did not answer", async () => {
      const at = now();
      const check = vi.fn().mockResolvedValueOnce({ ok: false, name: null, checked_at: at, error: "A permission is missing." }).mockRejectedValueOnce(new TypeError("offline"));
      const it = box({ connected: true, name: "DualBladeX", ok: false, checked_at: at }, check);
      fireEvent.click(it.getByRole("button", { name: "Test YouTube" }));
      expect(check).toHaveBeenCalledWith("youtube");
      expect(it.getByText("Asking YouTube")).toBeInTheDocument();
      expect(await it.findByText("A permission is missing.")).toBeInTheDocument();
      fireEvent.click(it.getByRole("button", { name: "Test YouTube" }));
      expect(await it.findByText("The site did not answer. Try again.")).toBeInTheDocument();
    });
  });
  it("saves on Enter and goes to the next reel without a title, but not while a word is composed", () => {
    const posting = page(POSTING, "titles", fake({ drafts: { titles: { "0": "Mine", "1": "Also mine" }, texts: null } }));
    const boxes = screen.getAllByRole("textbox");
    fireEvent.keyDown(boxes[0], { key: "Enter", isComposing: true });
    expect(posting.saveTitle).not.toHaveBeenCalled();
    boxes[2].scrollIntoView = vi.fn();
    boxes[2].closest("li")!.scrollIntoView = vi.fn();
    fireEvent.keyDown(boxes[0], { key: "Enter" });
    expect(posting.saveTitle).toHaveBeenCalledWith("0");
    expect(boxes[2]).toHaveFocus();
  });
  describe("titles", () => {
    const reel = (key: string, own: string | undefined, suggested: string | undefined, title = own || suggested || "") => ({ ...POSTING.reels[0], key, name: `Reel ${key}`, title, own_title: own, suggested_title: suggested, missing: [], ready: true });
    const slot = (key: string, at: number) => ({ at, key, title: `Title ${key}`, game: "valorant", youtube_title: null });
    const mixed: Posting = { ...POSTING, reels: [reel("rest", "", ""), reel("late", "Mine", "Funny late"), reel("soon", "", "Funny soon"), reel("same", "Same", "Same")], schedule: [slot("soon", 1e9), slot("late", 2e9)] };
    const values = () => screen.getAllByRole("textbox").map((b) => (b as HTMLTextAreaElement).value);
    const card = (value: string) => within(screen.getByDisplayValue(value).closest("li")!);
    const filters = () => within(screen.getByRole("group", { name: "Show" })).getAllByRole("button").map((b) => b.textContent);

    it("opens on every reel, the soonest slot first, and says whose each title is", () => {
      const posting = page(mixed, "titles", fake({ dropTitle: vi.fn() }));
      expect(values()).toEqual(["Funny soon", "Mine", "", "Same"]);
      expect(card("Funny soon").getByRole("status")).toHaveTextContent(/^Suggested, change it if you like$/);
      expect(card("Mine").getByRole("status")).toHaveTextContent(/^Yours$/);
      expect(card("Same").getByRole("status")).toHaveTextContent(/^Yours$/);
      const back = screen.getAllByRole("button", { name: "Use the suggestion" });
      expect(back).toHaveLength(1); // not for the same words, nor for a suggestion
      fireEvent.click(back[0]);
      expect(posting.dropTitle).toHaveBeenCalledWith("late");
    });
    it("shows the suggestion at once while it goes back to it", () => {
      page(mixed, "titles", fake({ titleState: { late: { saving: true, back: true } } }));
      expect(card("Funny late").getByRole("status")).toHaveTextContent(/^Saving$/);
    });
    it("filters by whose title it is, and keeps a reel in its place when its title changes", () => {
      const { rerender } = render(<PostingPage data={mixed} posting={fake()} tab="titles" known={new Set()} />);
      expect(filters()).toEqual(["All 4", "Suggested 1", "Yours 2", "No title 1"]);
      fireEvent.click(screen.getByRole("button", { name: /^Yours/ }));
      expect(values()).toEqual(["Mine", "Same"]);
      fireEvent.click(screen.getByRole("button", { name: /^Suggested/ }));
      expect(values()).toEqual(["Funny soon"]);
      const all = { ...mixed, reels: mixed.reels.map((r) => (r.key === "soon" ? reel("soon", "Better", "Funny soon") : r.key === "rest" ? reel("rest", "", "New") : r)) };
      rerender(<PostingPage data={all} posting={fake()} tab="titles" known={new Set()} />);
      expect(values()).toEqual(["Better", "New"]);
      expect(filters()).toEqual(["All 4", "Suggested 1", "Yours 3"]); // nothing is without a title: no filter for it
    });
    it("keeps a found card where it is when its title is saved, and shows the reel a link asks for whatever was searched", () => {
      const at = (data: Posting, titleKey?: string) => <PostingPage data={data} posting={fake()} tab="titles" titleKey={titleKey} known={new Set()} />;
      const kept = (data: Posting, titleKey?: string) => <Kept.Provider value={[views, vi.fn()]}>{at(data, titleKey)}</Kept.Provider>;
      const views = { titles: { ...PLAIN, q: "funny" } };
      const { rerender } = render(kept(mixed));
      expect(values()).toEqual(["Funny soon"]);
      rerender(kept({ ...mixed, reels: mixed.reels.map((r) => (r.key === "soon" ? reel("soon", "Better", "Funny soon") : r)) }));
      expect(values()).toEqual(["Better"]);
      cleanup();
      Element.prototype.scrollIntoView = vi.fn();
      render(kept(mixed, "late"));
      expect(screen.getByDisplayValue("Mine")).toHaveFocus();
      expect(values()).toHaveLength(4);
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    it.each(["schedule", "titles"] as const)("says that nothing matches when the %s list shrinks to one reel the search does not find", (tab) => {
      const at = (data: Posting) => <PostingPage data={data} posting={fake()} tab={tab} known={new Set()} />;
      const { rerender } = render(at(mixed));
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "soon" } });
      rerender(at({ ...mixed, reels: mixed.reels.filter((r) => r.key === "late"), schedule: mixed.schedule.filter((s) => s.key === "late") }));
      expect(screen.getByText("No reel matches")).toBeInTheDocument();
      expect(screen.getByRole("searchbox")).toHaveValue("soon");
      fireEvent.click(screen.getByRole("button", { name: "Show all 1" }));
      expect(screen.queryByText("No reel matches")).toBeNull();
      expect(tab === "titles" ? screen.getByDisplayValue("Mine") : screen.getAllByText("Title late")[0]).toBeInTheDocument();
      expect(screen.queryByRole("searchbox")).toBeNull(); // one reel, nothing narrowed: nothing to find
    });
    it("still offers the way back when the one title left is not of the kind that was picked", () => {
      const at = (data: Posting) => <PostingPage data={data} posting={fake()} tab="titles" known={new Set()} />;
      const { rerender } = render(at(mixed));
      fireEvent.click(screen.getByRole("button", { name: /^Suggested/ }));
      rerender(at({ ...mixed, reels: mixed.reels.filter((r) => r.key === "late") }));
      fireEvent.click(screen.getByRole("button", { name: "Show all 1" }));
      expect(values()).toEqual(["Mine"]);
    });
    it("works with a backend that knows no suggestions", () => {
      page({ ...mixed, reels: [reel("a", undefined, undefined), reel("b", undefined, undefined, "Mine")] }, "titles");
      expect(filters()).toEqual(["All 2", "No title 1"]);
      expect(card("Mine").getByRole("status")).toHaveTextContent(/^Saved$/);
      expect(screen.queryByText(/Yours|Suggested/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Use the suggestion" })).toBeNull();
    });
    it("is one tap away from every slot, and from Home when the backend posts", () => {
      page({ ...mixed, schedule: [...mixed.schedule, { at: 3e9, key: null, title: null, game: null, youtube_title: null }] }, "schedule");
      expect(screen.getAllByRole("link", { name: /^Change title/ }).map((a) => a.getAttribute("href"))).toEqual(["#/posting/titles/soon", "#/posting/titles/late"]);
      const { rerender } = render(<OwnerHome home={HOME} tab="todo" posts />);
      expect(screen.getByRole("link", { name: "Titles and schedule" })).toHaveAttribute("href", "#/posting/titles");
      rerender(<OwnerHome home={HOME} tab="todo" posts={false} />);
      expect(screen.queryByRole("link", { name: "Titles and schedule" })).toBeNull();
    });
    it("lands in the box the link asked for", () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      render(<PostingPage data={mixed} posting={fake()} tab="titles" titleKey="late" known={new Set()} />);
      expect(screen.getByDisplayValue("Mine")).toHaveFocus();
      expect(scroll).toHaveBeenCalled();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
  });
  it("saves the hashtags that are shown, also those of a game the unsaved text does not know", () => {
    const data = { ...POSTING, texts: { description: "d", hashtags: { valorant: ["a"], gta_6: ["b"] }, default_hashtags: [] } } as unknown as Posting;
    const texts = { description: "new", hashtags: { valorant: "#a" }, default_hashtags: "" };
    const saveTexts = vi.fn(async () => {});
    page(data, "texts", fake({ drafts: { titles: {}, texts }, typeTexts: vi.fn(), saveTexts }));
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(saveTexts).toHaveBeenCalledWith(expect.objectContaining({ description: "new", hashtags: expect.objectContaining({ valorant: "#a", gta_6: "#b" }) }));
  });
  it("has one line of hashtags per game, whatever its capitals", () => {
    const form = textsForm({ description: "d", hashtags: { Valorant: ["a", "b"] }, default_hashtags: ["x"] }, ["valorant", "gta_6", "GTA_6", ""]);
    expect(form).toEqual({ description: "d", hashtags: { Valorant: "#a #b", GTA_6: "" }, default_hashtags: "#x" });
  });
  it("keeps the blank lines inside the description when it is shown, edited and saved", async () => {
    const description = `Top${"\n".repeat(17)}Bottom`; // 16 blank lines
    const data = { ...POSTING, texts: { description, hashtags: {}, default_hashtags: [] } };
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!url.endsWith("/posting/texts")) return new Response(JSON.stringify(sent[0] ? { ...data, texts: JSON.parse(sent[0]) } : data));
      sent.push(String(init?.body));
      return new Response(sent[0]);
    });
    const hub = { me: { state: "admin", username: "aryan" }, ended: false, refresh: vi.fn() } as unknown as ReelsHub;
    function Live() {
      const posting = useReelPosting(hub, true, "");
      return posting.data && posting.data !== "old" ? <PostingPage data={posting.data} posting={posting} tab="texts" known={new Set()} /> : null;
    }
    try {
      render(<Live />);
      const box = await screen.findByRole("textbox", { name: /^Description/ });
      expect(box).toHaveValue(description);
      fireEvent.change(box, { target: { value: `${description}!` } });
      expect(box).toHaveValue(`${description}!`);
      fireEvent.click(screen.getByRole("button", { name: /Save/ }));
      expect(await screen.findByText("Saved")).toBeInTheDocument();
      expect(JSON.parse(sent[0]).description).toBe(`${description}!`);
      expect(box).toHaveValue(`${description}!`);
    } finally {
      vi.unstubAllGlobals();
      localStorage.clear();
    }
  });
});
