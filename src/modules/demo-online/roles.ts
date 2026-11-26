import { demoAccounts } from "../auth/demoAccounts";
import type { AuthSession } from "../auth/types";

export const demoRoles = ["Admin", "Supervisore", "Segreteria", "Didattica", "Amministrazione", "Tutor", "Studente"] as const;
export type DemoRole = typeof demoRoles[number];

export function demoRoleSession(role: unknown): AuthSession | null {
  if (!demoRoles.some(item => item === role)) return null;
  const account = demoAccounts.find(item => item.role === role && item.active);
  if (!account) return null;
  return {
    user: { id: account.id, email: account.email, displayName: account.displayName },
    role: account.role,
    scope: account.scope,
    mode: "demo-online",
    expiresAt: Number.POSITIVE_INFINITY,
  };
}
