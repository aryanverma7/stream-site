import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GoogleSignIn } from "./GoogleSignIn";
import { SCOPE, dropToken, resetForTests, withToken } from "@/lib/googleToken";
import { linkSource } from "@/lib/fastDownload";
import type { EditorMe } from "@/lib/useEditorMe";
import { asFetchMock } from "@/lib/testUtils";

const me: EditorMe = { username: "cutter", role: "editor", brand_kit_url: null, google_client_id: "cid", editor_google_email: "cutter@example.com" };
const own = { url: "https://drive/F", auth: "own_google" as const };
type Config = { client_id: string; login_hint: string; callback(r: object): void; error_callback(e: object): void };
let config: Config;
const request = vi.fn();

const grant = (access_token = "t1", expires_in = 3600, scope = SCOPE) => act(async () => config.callback({ access_token, expires_in, scope }));
const account = (emailAddress: string) => {
  global.fetch = asFetchMock(vi.fn(async () => ({ ok: true, json: async () => ({ user: { emailAddress } }) })));
};
async function clickSignIn() {
  const b = screen.getByRole("button") as HTMLButtonElement;
  await waitFor(() => expect(b.disabled).toBe(false));
  fireEvent.click(b);
}

beforeEach(() => {
  resetForTests();
  request.mockClear();
  account("Cutter@example.com");
  vi.stubGlobal("google", {
    accounts: {
      oauth2: {
        initTokenClient: (c: Config) => {
          config = c;
          return { requestAccessToken: request };
        },
      },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GoogleSignIn", () => {
  it("completes a waiting own_google link after the click, then hides", async () => {
    render(<GoogleSignIn me={me} />);
    const waiting = withToken(own);
    await clickSignIn();
    expect(config).toMatchObject({ client_id: "cid", login_hint: "cutter@example.com" });
    expect(request).toHaveBeenCalledWith({ prompt: "" });
    await grant();
    expect(await waiting).toMatchObject({ url: own.url, access_token: "t1" });
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("shows nothing to the admin or with an older backend, and says when it is not set up", () => {
    const { rerender, container } = render(<GoogleSignIn me={{ ...me, role: "admin" }} />);
    expect(container.innerHTML).toBe("");
    rerender(<GoogleSignIn me={{ ...me, google_client_id: undefined }} />);
    expect(container.innerHTML).toBe("");
    rerender(<GoogleSignIn me={{ ...me, google_client_id: "" }} />);
    expect(container.textContent).toContain("not set up yet");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("refuses another Google account and lets the person choose again", async () => {
    account("other@example.com");
    render(<GoogleSignIn me={me} />);
    await clickSignIn();
    await grant();
    expect(screen.getByRole("alert").textContent).toContain("You signed in as other@example.com");
    await clickSignIn();
    expect(request).toHaveBeenLastCalledWith({ prompt: "select_account" });
  });

  it("says when Drive access was not allowed or the popup was blocked", async () => {
    render(<GoogleSignIn me={me} />);
    await clickSignIn();
    await grant("t1", 3600, "openid");
    expect(screen.getByRole("alert").textContent).toContain("was not allowed");
    act(() => config.error_callback({ type: "popup_failed_to_open" }));
    expect(screen.getByRole("alert").textContent).toContain("blocked");
  });

  it("comes back ten minutes before the end, and asks again at the end", async () => {
    render(<GoogleSignIn me={me} />);
    await clickSignIn();
    vi.useFakeTimers();
    await grant();
    expect(screen.queryByRole("region")).toBeNull();
    act(() => void vi.advanceTimersByTime(51 * 60_000));
    expect(screen.getByRole("button").textContent).toBe("Continue with Google");
    expect((await withToken(own) as { access_token?: string }).access_token).toBe("t1");
    act(() => void vi.advanceTimersByTime(8 * 60_000));
    expect(screen.getByRole("button").textContent).toBe("Sign in with Google");
  });
});

describe("own-Google links", () => {
  it("leaves a backend link alone", async () => {
    const l = { url: "u", access_token: "b", expires_in: 5, auth: "backend" };
    expect(await withToken(l)).toBe(l);
  });

  it("a refused token is dropped, but only that one", async () => {
    render(<GoogleSignIn me={me} />);
    await clickSignIn();
    await grant();
    act(() => dropToken("someone-else"));
    expect(screen.queryByRole("region")).toBeNull();
    act(() => dropToken("t1"));
    expect(screen.getByRole("region")).toBeTruthy();
  });

  it("the fast download waits for the sign-in and for a new token after a 401", async () => {
    render(<GoogleSignIn me={me} />);
    await clickSignIn();
    const get = linkSource(1, Date.now, async () => ({ ...own }) as never);
    const first = get();
    await grant("t1");
    expect((await first).access_token).toBe("t1");
    act(() => dropToken("t1"));
    const second = get("t1");
    await grant("t2");
    expect((await second).access_token).toBe("t2");
  });
});
