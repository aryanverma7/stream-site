import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices, webkit } from "@playwright/test";

// WebKit's system libraries, unpacked without sudo (see the README); a machine that has them needs nothing.
const LIBS = path.join(__dirname, ".media", "webkit-root", "usr", "lib", "x86_64-linux-gnu");
const webkitLaunch = existsSync(LIBS)
  ? {
      executablePath: path.join(__dirname, "webkit.sh"),
      env: {
        ...(process.env as Record<string, string>),
        WEBKIT_DIR: path.dirname(webkit.executablePath()),
        WEBKIT_LIBS: [LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
        GST_PLUGIN_SYSTEM_PATH_1_0: path.join(LIBS, "gstreamer-1.0"),
        GST_REGISTRY_1_0: path.join(__dirname, ".media", "gst-registry.bin"),
      },
    }
  : {};

/**
 * Browser checks for the review player: the built site (out/) in real
 * Chromium and Firefox against the mock backend and mock Drive in mocks.ts.
 * Run `npm run test:e2e` (it builds first). See the README for the WSL libs.
 */
export default defineConfig({
  testDir: ".",
  globalSetup: "./global-setup.ts",
  outputDir: "../test-results",
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // no audio track, but autoplay must not depend on a pref the streamer's Firefox may have
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
        launchOptions: {
          firefoxUserPrefs: {
            "media.autoplay.default": 0,
            // answer the fast download's navigator.storage.persist() prompt with Allow
            "dom.storageManager.prompt.testing": true,
            "dom.storageManager.prompt.testing.allow": true,
          },
        },
      },
    },
    // Safari's engine, for the page friends open on their phones (the other specs were not written for it)
    { name: "webkit", testMatch: /reels\.spec/, use: { ...devices["Desktop Safari"], launchOptions: webkitLaunch } },
  ],
});
