import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:".",
  testMatch:process.env.JANUS_M5_AFTER_RESTART==="1"?"restart.browser.spec.ts":"campus.spec.ts",
  fullyParallel:false,
  workers:1,
  retries:0,
  timeout:150_000,
  use:{baseURL:"http://127.0.0.1:5174",trace:"retain-on-failure"},
  projects:[
    {name:"chromium",use:{browserName:"chromium",launchOptions:{executablePath:process.env.JANUS_M5_CHROMIUM}}},
    {name:"firefox",use:{browserName:"firefox",launchOptions:{executablePath:process.env.JANUS_M5_FIREFOX}}},
  ],
});
