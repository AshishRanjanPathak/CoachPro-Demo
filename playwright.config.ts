import { defineConfig } from "@playwright/test";

const externalServer = process.env.PW_EXTERNAL_SERVER === "1";
const baseURL = process.env.PW_BASE_URL || "http://127.0.0.1:3106";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL,
    channel: "chrome",
    headless: true,
    trace: "off",
  },
  webServer: externalServer
    ? undefined
    : {
        command: "node node_modules/next/dist/bin/next start -p 3106",
        url: "http://127.0.0.1:3106/api/health",
        reuseExistingServer: false,
        timeout: 60_000,
        env: {
          SEED_DEMO_ACCOUNTS: "true",
          DATABASE_URL: "",
          DATABASE_URL_POOLED: "",
        },
      },
});
