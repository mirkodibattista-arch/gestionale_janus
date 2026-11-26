import { setTimeout as delay } from "node:timers/promises";

const { GITHUB_SHA: sha, RENDER_SERVICE_ID: id, RENDER_API_KEY: key, RENDER_BACKEND_URL: backend } = process.env;
if (!/^[0-9a-f]{40}$/.test(sha ?? "") || !/^srv-[a-z0-9]+$/.test(id ?? "") ||
    !key || !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(backend ?? "")) {
  throw new Error("Impostazioni Render Campus mancanti.");
}
async function render(path, options = {}) {
  const response = await fetch(`https://api.render.com/v1/services/${id}${path}`, {
    ...options, redirect: "error",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("API Render HTTP " + response.status);
  return response.json();
}
const service = await render("");
if (service.name !== "janus-campus-staging-api" || service.serviceDetails?.url !== backend) {
  throw new Error("La destinazione Render non corrisponde al servizio Campus.");
}
const release = await render("/deploys", { method: "POST", body: JSON.stringify({ commitId: sha }) });
for (let attempt = 0; attempt < 60; attempt++) {
  const current = await render("/deploys/" + release.id);
  if (current.status === "live") {
    const health = await fetch(backend + "/healthz", { redirect: "error", signal: AbortSignal.timeout(45_000) });
    if (!health.ok || !(await health.json()).dato?.pronto) throw new Error("Health check Campus fallito.");
    console.log("Render Campus pronto su commit " + sha);
    process.exit(0);
  }
  if (["build_failed", "update_failed", "canceled", "deactivated", "pre_deploy_failed"].includes(current.status)) {
    throw new Error("Rilascio Render: " + current.status);
  }
  await delay(10_000);
}
throw new Error("Tempo massimo di rilascio Render superato.");
