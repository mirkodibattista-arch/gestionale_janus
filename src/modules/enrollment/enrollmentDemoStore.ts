import { demoEnrollmentKey, demoOnline } from "../demo-online/storage";
import { createApplication, statusLabels, type Application } from "./enrollmentModel";
import { orientationRequests, seededApplications } from "./enrollmentFixtures";

const legacyKey = "janus.enrollment.demo.v1:demo-03";
const migrationKey = legacyKey + ":migration";
export const enrollmentStorageKey = demoOnline ? demoEnrollmentKey : "janus.enrollment.demo.v2:demo-03";

type SavedDemo = { applications: Application[]; restoreLegacy: boolean };
type Snapshot = { applications: Application[]; warning?: string };
const conflictWarning = "Alcune pratiche della vecchia scheda hanno uno storico diverso. La copia di questa scheda è ancora disponibile nei dati di sessione.";
const storageWarning = "Archivio demo locale non disponibile. Conserva la scheda e verifica le impostazioni di archiviazione del browser.";

function parseApplications(value: unknown): Application[] {
  if (!Array.isArray(value) ||
      !value.every(item => item && typeof item.id === "string" && Object.hasOwn(statusLabels, item.status) &&
        item.draft && item.review && item.activation && Array.isArray(item.revisions) && Array.isArray(item.events)) ||
      new Set(value.map(item => item.id)).size !== value.length) {
    throw new Error(storageWarning);
  }
  return value;
}

function readSaved(): SavedDemo | undefined {
  const raw = localStorage.getItem(enrollmentStorageKey);
  if (raw === null) return undefined;
  const saved = JSON.parse(raw);
  if (!saved || typeof saved.restoreLegacy !== "boolean") throw new Error(storageWarning);
  return { applications: parseApplications(saved.applications), restoreLegacy: saved.restoreLegacy };
}

function readLegacy() {
  if (demoOnline) return undefined;
  const raw = sessionStorage.getItem(legacyKey);
  return raw === null ? undefined : parseApplications(JSON.parse(raw));
}

export function readEnrollment(): Snapshot {
  try {
    const saved = readSaved();
    return {
      applications: saved?.applications ?? readLegacy() ?? seededApplications(),
      warning: !demoOnline && saved?.restoreLegacy !== false && sessionStorage.getItem(migrationKey) === "conflict" ? conflictWarning : undefined,
    };
  } catch {
    let applications = seededApplications();
    try { applications = readLegacy() ?? applications; } catch { /* Keep both stored copies untouched. */ }
    return { applications, warning: storageWarning };
  }
}

function mergeLegacy(current: Application[], legacy: Application[]) {
  const seeds = new Map(seededApplications().map(item => [item.id, JSON.stringify(item)]));
  const merged = new Map(current.map(item => [item.id, item]));
  let changed = false;
  let conflict = false;
  for (const item of legacy) {
    const existing = merged.get(item.id);
    const incoming = JSON.stringify(item);
    const seed = seeds.get(item.id);
    if (incoming === seed || incoming === JSON.stringify(existing)) continue;
    if (!existing || JSON.stringify(existing) === seed) {
      merged.set(item.id, item);
      changed = true;
    } else {
      conflict = true;
    }
  }
  return { applications: changed ? [...merged.values()] : current, conflict };
}

export function updateEnrollment(change?: (current: Application[]) => Application[], reset = false): Promise<Snapshot> {
  const update = () => {
    const saved = readSaved();
    const migration = demoOnline ? null : sessionStorage.getItem(migrationKey);
    let applications = saved?.applications ?? seededApplications();
    let conflict = saved?.restoreLegacy !== false && migration === "conflict";
    let imported = false;
    const legacy = !reset && saved?.restoreLegacy !== false && !migration ? readLegacy() : undefined;
    if (legacy) {
      const merged = saved ? mergeLegacy(applications, legacy) : { applications: legacy, conflict: false };
      applications = merged.applications;
      conflict = merged.conflict;
      imported = !saved || applications !== saved.applications;
    }
    const updated = change?.(applications) ?? applications;
    const next = reset ? seededApplications() : updated;
    if (reset || imported || next !== applications) {
      localStorage.setItem(enrollmentStorageKey, JSON.stringify({ applications: next, restoreLegacy: !demoOnline && !reset && (saved?.restoreLegacy ?? true) }));
    }
    if (!demoOnline && (legacy || reset)) {
      try {
        sessionStorage.setItem(migrationKey, conflict && !reset ? "conflict" : "done");
      } catch {
        // The durable copy is already saved. Leave the legacy value intact.
      }
    }
    return { applications: next, warning: conflict && !reset ? conflictWarning : undefined };
  };
  if (!navigator.locks) return Promise.resolve().then(update);
  // Serialize tabs. Return errors from the lock callback so Firefox reports them only to the caller.
  return navigator.locks.request(enrollmentStorageKey, () => {
    try { return { snapshot: update() }; }
    catch (error) { return { error }; }
  }).then(result => {
    if ("error" in result) throw result.error;
    return result.snapshot;
  });
}

export function newApplication(applications: Application[], source?: string) {
  const existing = source ? applications.find((item) => item.origin === source) : undefined;
  if (existing) return existing;
  const request = source ? orientationRequests.find((item) => item.id === source && item.suitable) : undefined;
  if (source && !request) return undefined;
  return createApplication("demo-" + crypto.randomUUID(), request?.draft, request?.id);
}
