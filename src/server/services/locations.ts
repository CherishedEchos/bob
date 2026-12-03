import "server-only";
/**
 * Locations — where work happens, for a customer.
 *
 *   A customer is who you work for. A location is where you work. A project
 *   is the work you deliver.
 *
 *  - A customer can have many locations; a location can have many projects
 *    (and enquiries/tenders).
 *  - Picking a location fills the record's site address, what3words and (on a
 *    project) access note — copied, so the project keeps its own history.
 *  - Editing a location never silently rewrites projects: the caller can opt in
 *    to updating LIVE projects at that site; completed ones are never touched.
 *  - A customer's contact address is never assumed to be a site.
 *  - Same permission as editing customers (customers.write).
 */
import { z } from "zod";
import type { Customer, Enquiry, Job, Location } from "@/lib/types";
import { can } from "@/lib/auth/permissions";
import { uid } from "@/lib/utils";
import { normaliseW3w } from "@/lib/validation";
import { scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { audit } from "./records";

const input = z.object({
  id: z.string().max(80).optional(),
  customerId: z.string().min(1, "Choose the customer").max(80),
  name: z.string().trim().max(120).optional(),
  address: z.string().trim().min(5, "Enter the site address").max(300),
  what3words: z.string().trim().max(80).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  accessNotes: z.string().trim().max(1000).optional(),
  /** When editing: also update the site details on this location's live projects. */
  applyToLive: z.boolean().optional(),
});

/** Same site, ignoring case, punctuation and spacing. */
export const sameAddress = (a: string, b: string) => {
  const n = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return n(a) === n(b);
};

export function listLocations(ctx: Ctx): Location[] {
  return scoped(ctx).list<Location>("locations", { where: "archived_at IS NULL", order: "name" });
}

export function getLocation(ctx: Ctx, id: string): Location | undefined {
  const l = scoped(ctx).get<Location>("locations", id);
  return l && !l.archivedAt ? l : undefined;
}

export function saveLocation(ctx: Ctx, raw: unknown): Result<Location & { updatedProjects?: number }> {
  const no = denied(ctx, "customers.write");
  if (no) return no;
  const p = input.safeParse(raw);
  if (!p.success) {
    const fe: Record<string, string> = {};
    for (const i of p.error.issues) fe[String(i.path[0])] ??= i.message;
    return fail("invalid", "Check the location.", fe);
  }
  const v = p.data;
  if (!scoped(ctx).get<Customer>("customers", v.customerId)) return fail("not_found", "Customer not found", { customerId: "Choose the customer" });
  let w3w: string | undefined;
  if (v.what3words) {
    w3w = normaliseW3w(v.what3words) ?? undefined;
    if (!w3w) return fail("invalid", "Check the what3words address.", { what3words: "Three words with dots, e.g. filled.count.soap" });
  }
  const existing = v.id ? getLocation(ctx, v.id) : undefined;
  if (v.id && !existing) return fail("not_found", "Location not found");
  const loc: Location = {
    id: existing?.id ?? uid("loc"),
    customerId: v.customerId,
    name: v.name || v.address.split(",")[0].trim(),
    address: v.address,
    what3words: w3w,
    contactName: v.contactName || undefined,
    contactPhone: v.contactPhone || undefined,
    accessNotes: v.accessNotes || undefined,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    createdBy: existing?.createdBy ?? ctx.userName,
  };
  let updatedProjects = 0;
  tx(() => {
    const db = scoped(ctx);
    const clear = (x?: string) => x ?? (null as unknown as undefined);
    if (existing) db.update<Location>("locations", loc.id, { ...loc, what3words: clear(loc.what3words), contactName: clear(loc.contactName), contactPhone: clear(loc.contactPhone), accessNotes: clear(loc.accessNotes) });
    else db.insert("locations", loc);
    // Opt-in only, and only live projects: history stays as it was.
    if (existing && v.applyToLive) {
      for (const j of db.list<Job>("jobs", { where: "location_id = ? AND deleted_at IS NULL AND status NOT IN ('completed','lost')", params: [loc.id] })) {
        db.update<Job>("jobs", j.id, { siteAddress: loc.address, what3words: loc.what3words ?? "", ...(loc.accessNotes ? { accessNote: loc.accessNotes } : {}) });
        updatedProjects++;
      }
    }
    audit(ctx, existing ? "location.updated" : "location.created", `${existing ? "Location updated" : "Location added"}: ${loc.name}${updatedProjects ? ` (and ${updatedProjects} live project${updatedProjects === 1 ? "" : "s"})` : ""}`, "customer", loc.customerId);
  });
  return ok({ ...loc, updatedProjects });
}

export function archiveLocation(ctx: Ctx, id: string): Result<true> {
  const no = denied(ctx, "customers.write");
  if (no) return no;
  const l = getLocation(ctx, id);
  if (!l) return fail("not_found", "Location not found");
  tx(() => {
    scoped(ctx).update<Location>("locations", id, { archivedAt: new Date().toISOString() });
    audit(ctx, "location.archived", `Location removed from the list: ${l.name} (its projects keep their site details)`, "customer", l.customerId);
  });
  return ok(true as const);
}

/**
 * The site details a new enquiry, tender or project should copy from a chosen
 * location — or a new location to create first (inline "+ New location").
 * Returns nothing when no location was chosen (the site can be unknown).
 */
export function resolveSite(
  ctx: Ctx,
  customerId: string | undefined,
  args: { locationId?: unknown; newLocation?: unknown; siteAddress?: unknown; what3words?: unknown },
): Result<{ locationId: string; siteAddress: string; what3words?: string; accessNote?: string } | null> {
  if (typeof args.locationId === "string" && args.locationId) {
    const l = getLocation(ctx, args.locationId);
    if (!l) return fail("not_found", "That location isn't available", { locationId: "Choose a location" });
    if (customerId && l.customerId !== customerId) return fail("invalid", "That location belongs to another customer.", { locationId: "Choose one of this customer's locations" });
    return ok({ locationId: l.id, siteAddress: l.address, what3words: l.what3words, accessNote: l.accessNotes });
  }
  if (args.newLocation && typeof args.newLocation === "object" && customerId) {
    const r = saveLocation(ctx, { ...(args.newLocation as object), customerId });
    if (!r.ok) return r;
    return ok({ locationId: r.value.id, siteAddress: r.value.address, what3words: r.value.what3words, accessNote: r.value.accessNotes });
  }
  // A site address typed by hand: link it to this customer's saved location at
  // that address, or save it as a new location — so it's never lost and never duplicated.
  const typed = typeof args.siteAddress === "string" ? args.siteAddress.trim() : "";
  if (typed.length >= 5 && customerId && can(ctx.role, "customers.write")) {
    const match = listLocations(ctx).find((l) => l.customerId === customerId && sameAddress(l.address, typed));
    if (match) return ok({ locationId: match.id, siteAddress: match.address, what3words: match.what3words, accessNote: match.accessNotes });
    const w = typeof args.what3words === "string" ? normaliseW3w(args.what3words) ?? undefined : undefined;
    const r = saveLocation(ctx, { customerId, address: typed, what3words: w });
    if (r.ok) return ok({ locationId: r.value.id, siteAddress: r.value.address, what3words: r.value.what3words });
  }
  return ok(null);
}

/** Projects and enquiries/tenders at a location (for the location's detail view). */
export function locationUsage(ctx: Ctx, id: string): { jobs: Job[]; enquiries: Enquiry[] } {
  return {
    jobs: scoped(ctx).list<Job>("jobs", { where: "location_id = ? AND deleted_at IS NULL", params: [id] }),
    enquiries: scoped(ctx).list<Enquiry>("enquiries", { where: "location_id = ? AND deleted_at IS NULL", params: [id] }),
  };
}
