import { defineConfig, devices } from "@playwright/test";

const port = 3100;

// Run it with `pnpm test:e2e`: scripts/run.ts starts DynamoDB first.
export default defineConfig({
  testDir: "src",
  forbidOnly: process.env["CI"] !== undefined,
  fullyParallel: true,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${String(port)}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    name: "shortener",
    command: "node ../../apps/shortener/src/local.ts",
    env: { PORT: String(port) },
    port,
    reuseExistingServer: false,
  },
});
