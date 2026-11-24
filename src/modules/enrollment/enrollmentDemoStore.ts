import { createApplication, type Application } from "./enrollmentModel";
import { orientationRequests, seededApplications } from "./enrollmentFixtures";

// Keep the existing Segreteria key so both demo roles see saved work in this tab.
const storageKey = "janus.enrollment.demo.v1:demo-03";

export function readApplications() {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) return JSON.parse(raw) as Application[];
  } catch {
    // A new set of demo fixtures is available if the browser disables storage.
  }
  return seededApplications();
}

export function writeApplications(applications: Application[]) {
  sessionStorage.setItem(storageKey, JSON.stringify(applications));
}

export function resetApplications() {
  const applications = seededApplications();
  writeApplications(applications);
  return applications;
}

export function newApplication(applications: Application[], source?: string) {
  const existing = source ? applications.find((item) => item.origin === source) : undefined;
  if (existing) return existing;
  const request = source ? orientationRequests.find((item) => item.id === source && item.suitable) : undefined;
  if (source && !request) return undefined;
  return createApplication("demo-" + crypto.randomUUID(), request?.draft, request?.id);
}
