/**
 * The admin Settings page keeps the backend's field order (task 150) at three widths.
 * Screenshots land in the test's output folder.
 */
import { test as base, expect } from "@playwright/test";
import { OUT } from "./global-setup";
import { startBackend, startDrive, type Backend } from "./mocks";

const test = base.extend<{ backend: Backend }>({
  backend: async ({}, provide) => {
    const drive = await startDrive({});
    const backend = await startBackend(OUT, drive, []);
    await provide(backend);
    await backend.close();
    await drive.close();
  },
});

const field = (label: string, section: string, type = "text", extra: object = {}) =>
  ({ label, description: `What ${label.toLowerCase()} does.`, section, type, ...extra });

// Deliberately not A-Z within a section, as the backend's FIELDS sends it.
const SCHEMA = {
  sections: ["Editor app", "Discord", "Other"],
  fields: {
    editor_github_username: field("Editor GitHub login", "Editor app", "text", { needed: true }),
    editor_google_email: field("Editor Google email", "Editor app"),
    editor_sick_leaves_per_month: field("Sick leave per month", "Editor app", "number"),
    editor_exam_leaves_per_quarter: field("Exam leave per quarter", "Editor app", "number"),
    discord_notifications_enabled: field("Discord notifications", "Discord", "bool"),
    discord_bot_token: field("Discord bot token", "Discord", "secret"),
    editor_discord_user_id: field("Editor's Discord user id", "Discord"),
    zulu_custom: { label: "zulu_custom", description: "", section: "Other", type: "text" },
    alpha_custom: { label: "alpha_custom", description: "", section: "Other", type: "number" },
  },
};
const CONFIG = {
  editor_github_username: "",
  editor_google_email: "ed@example.com",
  editor_sick_leaves_per_month: 2,
  editor_exam_leaves_per_quarter: 4,
  discord_notifications_enabled: true,
  discord_bot_token: "••••••••",
  editor_discord_user_id: "123",
  zulu_custom: "z",
  alpha_custom: 1,
};

for (const width of [2560, 1440, 390]) {
  test(`settings keep schema order at ${width}`, async ({ page, backend }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
    await page.route("**/api/config", (r) => r.fulfill({ json: CONFIG }));
    await page.route("**/api/config/schema", (r) => r.fulfill({ json: SCHEMA }));
    await page.goto(backend.origin + "/admin");
    await page.getByRole("button", { name: /Config/ }).first().click();
    await expect(page.locator(".slab-alert")).toContainText("Editor GitHub login");

    // One section is shown at a time: each one's fields in schema order (custom keys A-Z).
    const order: Record<string, string[]> = {
      "Editor app": ["editor_github_username", "editor_google_email", "editor_sick_leaves_per_month", "editor_exam_leaves_per_quarter"],
      Discord: ["discord_notifications_enabled", "discord_bot_token", "editor_discord_user_id"],
      Other: ["alpha_custom", "zulu_custom"],
    };
    for (const [section, keys] of Object.entries(order)) {
      await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: new RegExp(`^${section}`) }).click();
      await expect(page.getByRole("heading", { level: 4, name: section })).toBeVisible();
      await expect(page.locator("main code")).toHaveText(keys);
      await page.waitForTimeout(1500); // the section switch's slash wipe
      await page.screenshot({ path: test.info().outputPath(`settings-order-${width}-${section.replace(" ", "-")}.png`), fullPage: true, animations: "disabled" });
    }
  });
}
