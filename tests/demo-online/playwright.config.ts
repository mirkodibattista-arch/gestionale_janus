import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: "http://127.0.0.1:4273",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4273 --strictPort --outDir dist-demo-online",
    url: "http://127.0.0.1:4273",
  },
});
