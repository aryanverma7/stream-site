/**
 * Fast download (lib/fastDownload.ts) from editor Home in a real browser:
 * parallel 32 MiB ranges from the mock Drive. Chromium takes the direct path
 * (showSaveFilePicker, stubbed with an OPFS file so the test can read it
 * back); Firefox has no picker and takes the staged path (OPFS chunks, then
 * one Blob of them handed to the browser's download manager; the chunks stay
 * after Close, since nothing says when the browser finished writing).
 * Either way the saved bytes must hash the same as the source.
 */
import { test as base, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { MEDIA, OUT } from "./global-setup";
import { fakeGoogle, startBackend, startDrive, type Backend, type Drive, type Fixture } from "./mocks";

const CHUNK = 32 * 1024 * 1024;
const VOD: Fixture = { projectId: 1, editId: 10, iterationId: 100, fileId: "bigfile", filename: "big.webm", get size() { return statSync(path.join(MEDIA, "big.webm")).size; }, kind: "vod" };
const SAVED = "fast-download-saved.webm"; // the stub picker's OPFS file
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

// fixtures name their callback `provide`, not `use`: the React hooks lint rule reads `use` as a hook
const test = base.extend<{ drive: Drive; backend: Backend }>({
  drive: async ({}, provide) => {
    const drive = await startDrive({ ["vod-" + VOD.fileId]: path.join(MEDIA, VOD.filename) });
    await provide(drive);
    await drive.close().catch(() => {});
  },
  backend: async ({ drive }, provide) => {
    const backend = await startBackend(OUT, drive, [VOD]);
    await provide(backend);
    await backend.close();
  },
});

/** Names in the OPFS root. */
const opfs = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for await (const n of (await navigator.storage.getDirectory() as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(n);
    return out.sort();
  });

test("Fast download saves the whole VOD, byte for byte", async ({ page, backend, drive, browserName }) => {
  expect(VOD.size).toBeGreaterThan(2 * CHUNK);
  const source = sha256(readFileSync(path.join(MEDIA, VOD.filename)));
  if (browserName === "chromium") {
    // the real picker is a native dialog; hand back an OPFS file instead
    await page.addInitScript((name) => {
      (window as unknown as { showSaveFilePicker: () => Promise<FileSystemFileHandle> }).showSaveFilePicker = async () =>
        (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
    }, SAVED);
  }
  drive.rate = 3_000_000; // per range, so the progress row is on screen long enough to see
  backend.role = "editor"; // the review player's checks run as the admin
  await fakeGoogle(page);
  await page.goto(backend.origin + "/editor#/home");
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect(page.getByRole("region", { name: "Google sign-in" })).toBeHidden();
  const downloading = browserName === "firefox" ? page.waitForEvent("download", { timeout: 60_000 }) : null;
  await page.getByRole("button", { name: "Fast download" }).click();

  const progress = page.getByRole("status", { name: "Fast download" });
  await expect(progress.getByText(/MB\/s/)).toBeVisible();
  expect(backend.log).not.toContain("POST /api/editor/projects/1/download"); // recorded only once saved
  if (browserName === "chromium") await page.screenshot({ path: path.join(__dirname, "..", "screenshots", "fast-download-progress.png") });
  await expect(progress.getByText(browserName === "chromium" ? "Saved." : "Handed to your browser: check Downloads.")).toBeVisible({ timeout: 60_000 });

  // every range once, all with the token in the header, six at most at once
  const ranges = drive.log.filter((r) => r.id === "vod-" + VOD.fileId);
  expect(ranges.map((r) => r.start).sort((a, b) => a - b)).toEqual([0, CHUNK, 2 * CHUNK]);
  expect(ranges.every((r) => r.auth && r.status === 206)).toBe(true);
  expect(backend.log).toContain("GET /api/editor/projects/1/media-link");
  expect(backend.log).toContain("POST /api/editor/projects/1/download");

  if (browserName === "chromium") {
    await page.screenshot({ path: path.join(__dirname, "..", "screenshots", "fast-download-done.png") });
    const hex = await page.evaluate(async (name) => {
      const f = await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile();
      const d = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
      return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
    }, SAVED);
    expect(hex).toBe(source);
  } else {
    const download = await downloading!;
    expect(download.suggestedFilename()).toBe(VOD.filename);
    expect(sha256(readFileSync(await download.path()))).toBe(source);
    // Close only hides the row: the chunks stay until cleared (the browser may still be reading them)
    await progress.getByRole("button", { name: "Close" }).click();
    await expect(progress).toBeHidden();
    expect(await opfs(page)).toEqual(["dl-1-vod-bigfile"]);
  }
});
