import { defineConfig } from "@playwright/test";

// A throwaway backend (e2e/server.py) serves the built app on its own port, with a temporary
// database and no Google connection. Build first: npm run build.
const port = Number(process.env.E2E_PORT ?? 8791);
const python = process.env.E2E_PYTHON ?? "python";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1, // one shared database, so tests use their own unique names
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // Locally the installed Edge is used (E2E_CHANNEL=msedge); CI installs Chromium.
    channel: process.env.E2E_CHANNEL || undefined,
    trace: "off", // a trace could capture page contents; nothing here needs one
    screenshot: "off",
    video: "off",
  },
  webServer: {
    command: `"${python}" e2e/server.py`,
    url: `http://127.0.0.1:${port}/`,
    env: { E2E_PORT: String(port), PYTHONUTF8: "1" },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
