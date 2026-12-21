/**
 * Task 158: the next version uploads without opening v1. On a tape's project page and on its
 * edit page the drop zone sits above the versions, for the editor, at 1440 and 390.
 * Screenshots land in the test's output folder.
 */
import { test as base, expect, type Locator } from "@playwright/test";
import { OUT } from "./global-setup";
import { startBackend, startDrive, type Backend } from "./mocks";

const TAPE = { projectId: 3, editId: 30, iterationId: 300, fileId: "T1", filename: "reel.mp4", size: 1000, kind: "tape" as const };

const test = base.extend<{ backend: Backend }>({
  backend: async ({}, provide) => {
    const drive = await startDrive({});
    const backend = await startBackend(OUT, drive, [TAPE]);
    backend.role = "editor";
    await provide(backend);
    await backend.close();
    await drive.close();
  },
});

const top = async (l: Locator) => (await l.boundingBox())!.y;

for (const width of [1440, 390]) {
  test(`upload above the versions at ${width}`, async ({ page, backend }) => {
    await page.setViewportSize({ width, height: 900 });

    await page.goto(`${backend.origin}/editor#/p/${TAPE.projectId}`);
    const drop = page.getByText(/Drop a new version here/);
    const item = page.getByRole("link", { name: "Tape reel" });
    await expect(drop).toBeVisible();
    await expect(item).toBeVisible();
    expect(await top(drop)).toBeLessThan(await top(item));
    await expect(drop).toBeInViewport();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: test.info().outputPath(`project-${width}.png`), fullPage: true });

    await item.click();
    const drop2 = page.getByText(/Drop a new version here/);
    const v1 = page.getByText("v1", { exact: true }).first();
    await expect(drop2).toBeVisible();
    await expect(v1).toBeVisible();
    expect(await top(drop2)).toBeLessThan(await top(v1));
    await page.waitForTimeout(1000);
    await page.screenshot({ path: test.info().outputPath(`edit-${width}.png`), fullPage: true });
  });
}
