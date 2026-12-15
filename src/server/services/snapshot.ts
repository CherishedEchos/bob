import "server-only";
import { isPlatformAdmin } from "@/server/auth/platform";
import { getDb } from "@/server/db";
import { shouldWelcome } from "./welcome";
import { listPhotos } from "@/server/services/photos";
import type { Snapshot } from "@/lib/types";
import { can, canSeeInternalNotes } from "@/lib/auth/permissions";
import { scoped } from "@/server/db";
import type { Ctx } from "@/server/context";
import { usersInOrg } from "@/server/auth/session";
import { listConnections } from "@/server/integrations/registry";
import { activeEngine } from "@/server/bob/conversation";
import { listCustomers, listEnquiries, listExpenses, listJobs, listQuotes, listTasks } from "./records";
import { listInvoices, listPayments } from "./finance";
import { listAccess, listBills, listBookings, listMaterials, listPeople } from "./team";
import { listMerchants } from "./merchants";
import { listMyFeeds } from "./calendar";
import { listFiles } from "./files";
import { listHandovers } from "./handover";
import { listAbsences } from "./absences";
import { listUpdates } from "./updates";
import { listVariations } from "./variations";
import { listLocations } from "./locations";
import { listProjectExtensions } from "./extensions";
import { listRecentlyDeleted } from "./deletion";
import { listReportVersions, listReports } from "./handover-reports";
import { listFollowUps } from "./followups";
import { HttpError } from "@/server/context";
import { storagePersistent } from "@/server/db/backup";
import { mailStatus } from "@/server/mail";

/**
 * Everything the dashboard needs, for the signed-in user's organisation only.
 * Financial records are withheld entirely (not just hidden) from roles
 * without finance access.
 */
export function buildSnapshot(ctx: Ctx): Snapshot {
  // Invited workers never get the company snapshot — only My work (/api/my-work).
  if (!can(ctx.role, "records.read")) throw new HttpError(403, "Your account only shows your own work. Open My work.");
  const finance = can(ctx.role, "finance.read");
  const office = canSeeInternalNotes(ctx.role);
  const jobs = listJobs(ctx).map((j) => (finance ? j : { ...j, quotedValue: 0, depositRequired: 0 })).map((j) => (office ? j : { ...j, notes: [] }));
  // Staff: no prices anywhere — not the price list, not rough estimates on Jobs to price.
  const org = finance ? ctx.org : { ...ctx.org, pricing: undefined };
  const enquiries = finance ? listEnquiries(ctx) : listEnquiries(ctx).map((e) => ({ ...e, estimate: undefined }));
  return {
    org,
    user: { id: ctx.userId, name: ctx.userName, email: (getDb().prepare("SELECT email FROM users WHERE id = ?").get(ctx.userId) as { email?: string } | undefined)?.email ?? "", role: ctx.role },
    members: usersInOrg(ctx.orgId),
    customers: listCustomers(ctx),
    enquiries,
    jobs,
    quotes: finance ? listQuotes(ctx) : [],
    invoices: finance ? listInvoices(ctx) : [],
    payments: finance ? listPayments(ctx) : [],
    expenses: finance ? listExpenses(ctx) : [],
    tasks: listTasks(ctx),
    photos: listPhotos(ctx),
    people: listPeople(ctx),
    access: listAccess(ctx),
    bookings: listBookings(ctx),
    materials: listMaterials(ctx),
    bills: listBills(ctx),
    merchants: listMerchants(ctx),
    feeds: listMyFeeds(ctx),
    files: listFiles(ctx),
    handovers: listHandovers(ctx),
    absences: listAbsences(ctx),
    updates: listUpdates(ctx),
    variations: listVariations(ctx),
    locations: listLocations(ctx),
    projectExtensions: listProjectExtensions(ctx),
    recentlyDeleted: listRecentlyDeleted(ctx),
    reports: listReports(ctx),
    reportVersions: listReportVersions(ctx),
    followUps: listFollowUps(ctx),
    activity: can(ctx.role, "activity.read") ? scoped(ctx).list("activity", { order: "at DESC", limit: 150 }) : [],
    connections: listConnections(ctx),
    mode: {
      database: "local-sqlite",
      aiEngine: activeEngine(),
      platformAdmin: isPlatformAdmin(ctx) || undefined,
      support: ctx.support || undefined,
      welcome: shouldWelcome(ctx) || undefined,
      storageAtRisk: ctx.org.dataMode === "live" && can(ctx.role, "team.manage") && !storagePersistent() ? true : undefined,
      inviteEmail: ctx.org.dataMode === "live" && mailStatus().configured ? true : undefined,
    },
    generatedAt: new Date().toISOString(),
  };
}
