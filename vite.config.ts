import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { isStagingAuthConfig } from "./src/modules/auth/stagingConfig";

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, ".", "VITE_"), ...process.env };
  if (env.VITE_AUTH_MODE === "supabase"
    && !isStagingAuthConfig(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY)) {
    throw new Error("Il login Supabase richiede l'URL staging JANUS e la relativa chiave pubblicabile.");
  }
  const proxy = env.VITE_AUTH_MODE === "local" ? {
    "/api-janus": {
      target: "http://127.0.0.1:55433",
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api-janus/, ""),
    },
  } : undefined;
  return {
    plugins: [react(), tailwindcss()],
    resolve: env.VITE_AUTH_MODE === "demo-online" ? {
      alias: {
        "../../../lib/supabase": fileURLToPath(new URL("./src/modules/demo-online/orientationClient.ts", import.meta.url)),
      },
    } : undefined,
    server: { proxy, fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.janus-local/**", "**/auth.json", "**/accessi.json"] } },
    preview: { proxy },
  };
});
