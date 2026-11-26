import { createFixtures } from "../modules/campus/fixtures";
import { demoKey } from "../modules/demo-online/storage";
import type { CampusData } from "../modules/campus/types";
// Boundary for the future API adapter. No Supabase client or network in this demo.
export interface CampusRepository {
  load(): CampusData;
}
export const demoCampusRepository: CampusRepository = { load: createFixtures };


export const demoCampusKey = demoKey("campus");

export function readOnlineCampus(): CampusData {
  const raw = localStorage.getItem(demoCampusKey);
  if (raw === null) return createFixtures();
  const saved: CampusData = JSON.parse(raw);
  if (!saved || !Array.isArray(saved.students) || !Array.isArray(saved.tutors) ||
      !Array.isArray(saved.communications) || !Array.isArray(saved.activities) || !Array.isArray(saved.operators)) {
    throw new Error("Archivio demo non valido.");
  }
  return saved;
}

export function writeOnlineCampus(data: CampusData) {
  localStorage.setItem(demoCampusKey, JSON.stringify(data));
}
