/**
 * Role-based permissions. Enforced on the SERVER for every operation and every
 * Bob tool; the UI only uses this to hide controls a user can't use.
 *
 * Customers see two roles:
 *  - owner ("Admin"): everything — money, settings, the team and permissions.
 *  - staff ("Staff"): the operational side — overview, the whole diary, jobs,
 *            enquiries, customers, tasks, materials, documents, photos and Ask
 *            Bob. No money or commercially sensitive information (job values,
 *            quotes, invoices, payments, costs, margins, prices), no settings,
 *            no team or permission management.
 * Older roles are converted on start-up (office → owner, worker → staff); they
 * stay defined here only so nothing breaks mid-upgrade.
 *  - office: same as owner.
 *  - worker: only their own booked work (My work).
 */
import type { Role } from "@/lib/types";

export type Permission =
  | "records.read"
  | "finance.read"
  | "enquiries.write"
  | "customers.write"
  | "jobs.write"
  | "notes.write"
  | "tasks.write"
  | "expenses.write"
  | "quotes.write"
  | "invoices.draft"
  | "invoices.send"
  | "payments.record"
  | "email.send"
  | "activity.read"
  | "settings.manage"
  | "integrations.manage"
  | "data.delete"
  /** Plan the company schedule: add/move/reassign bookings. */
  | "schedule.manage"
  /** See the whole company schedule. */
  | "schedule.read"
  /** Add people, invite them, archive or revoke access. */
  | "team.manage"
  /** Job materials / order lists. */
  | "materials.write"
  /** Only their own assigned work (workers). */
  | "mywork.read"
  /** Add/edit/archive merchants and see trade account references and access links. */
  | "merchants.manage";

const ALL: Permission[] = [
  "records.read", "finance.read", "enquiries.write", "customers.write", "jobs.write", "notes.write", "tasks.write",
  "expenses.write", "quotes.write", "invoices.draft", "invoices.send", "payments.record", "email.send",
  "activity.read", "settings.manage", "integrations.manage", "data.delete",
  "schedule.manage", "schedule.read", "team.manage", "materials.write", "mywork.read", "merchants.manage",
];

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set<Permission>(ALL),
  office: new Set<Permission>(ALL),
  staff: new Set<Permission>(["records.read", "enquiries.write", "customers.write", "jobs.write", "notes.write", "tasks.write", "materials.write", "schedule.read", "schedule.manage", "mywork.read"]),
  worker: new Set<Permission>(["mywork.read"]),
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

/** Internal project notes are office-only (Admin): never sent to Staff, never in handovers. */
export function canSeeInternalNotes(role: Role): boolean {
  return role === "owner" || role === "office";
}

export const ROLE_LABEL: Record<Role, string> = { owner: "Admin", office: "Admin", staff: "Staff", worker: "Staff" };
