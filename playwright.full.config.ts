import { defineConfig, devices } from "@playwright/test";
// VS Code installed via Snap can inject incompatible GTK/GIO libraries into WebKit.
// Remove only Snap library overrides from the test browser, preserving app/test env.
const webkitEnv = { ...process.env };
for (const key of [
  "LD_LIBRARY_PATH",
  "LD_PRELOAD",
  "GTK_PATH",
  "GIO_EXTRA_MODULES",
  "GI_TYPELIB_PATH",
  "GDK_PIXBUF_MODULEDIR",
  "GDK_PIXBUF_MODULE_FILE",
  "GIO_MODULE_DIR",
  "GSETTINGS_SCHEMA_DIR",
  "GTK_EXE_PREFIX",
  "GTK_IM_MODULE_FILE",
  "LOCPATH",
])
  if (webkitEnv[key]?.includes("/snap/")) delete webkitEnv[key];
export default defineConfig({
  testDir: "tests/full",
  timeout: 60000,
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/full",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/full", open: "never" }],
  ],
  use: {
    baseURL: process.env.TEST_BASE_URL || "http://localhost:3100",
    actionTimeout: 15000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "scanner-webkit",
      testMatch: ["**/scanner.spec.ts"],
      use: {
        ...devices["iPhone 13"],
        browserName: "webkit",
        channel: undefined,
        launchOptions: { env: webkitEnv as Record<string, string> },
      },
    },
    {
      name: "visual",
      testMatch: ["**/visual.spec.ts", "**/keyboard.spec.ts"],
      use: {
        channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
        viewport: { width: 1366, height: 768 },
      },
    },
    {
      name: "firefox",
      testMatch: [
        "**/dashboard.spec.ts",
        "**/camera.spec.ts",
        "**/stock.spec.ts",
        "**/inventory.spec.ts",
        "**/parts.spec.ts",
        "**/scanner.spec.ts",
        "**/tools.spec.ts",
        "**/components.spec.ts",
        "**/part-tracking.spec.ts",
        "**/work-order-report.spec.ts",
      ],
      use: {
        browserName: "firefox",
        channel: undefined,
        viewport: { width: 1366, height: 900 },
      },
    },
    {
      name: "functional-api",
      testMatch: ["**/functional.spec.ts", "**/security.spec.ts"],
    },
    {
      name: "desktop",
      testMatch: [
        "**/dashboard.spec.ts",
        "**/camera.spec.ts",
        "**/stock.spec.ts",
        "**/inventory.spec.ts",
        "**/parts.spec.ts",
        "**/scanner.spec.ts",
        "**/tools.spec.ts",
        "**/components.spec.ts",
        "**/part-tracking.spec.ts",
        "**/work-order-report.spec.ts",
      ],
      use: {
        channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
        viewport: { width: 1440, height: 1000 },
      },
    },
    {
      name: "mobile",
      testMatch: [
        "**/dashboard.spec.ts",
        "**/camera.spec.ts",
        "**/stock.spec.ts",
        "**/inventory.spec.ts",
        "**/parts.spec.ts",
        "**/scanner.spec.ts",
        "**/tools.spec.ts",
        "**/components.spec.ts",
        "**/part-tracking.spec.ts",
        "**/work-order-report.spec.ts",
      ],
      use: {
        ...devices["Pixel 7"],
        channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
