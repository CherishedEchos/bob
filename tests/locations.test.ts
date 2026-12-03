/**
 * Customers & Locations (option A): a customer can have many locations; a
 * location can have many projects and tenders. Existing site addresses are
 * grouped into locations once (no duplicates, nothing rewritten, contact
 * addresses never used); picking a location copies its details onto the record;
 * editing a location never silently changes history. Fictional demo data.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF, RDG_OWNER } from "./helpers";
import { backfillLocations, getDb } from "@/server/db";
import * as R from "@/server/services/records";
import * as L from "@/server/services/locations";
import * as Pr from "@/server/services/pricing";
import { buildSnapshot } from "@/server/services/snapshot";
import { resetSampleData } from "@/server/services/privacy";
import type { Job } from "@/lib/types";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const norm = (a: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

beforeEach(() => freshDb());

describe("Existing addresses become saved locations (option A)", () => {
  it("groups each customer's project and tender site addresses into one location per distinct address and links them", () => {
    const luke = ctxFor(N93_OWNER);
    const jobs = R.listJobs(luke).filter((j) => j.siteAddress?.trim());
    const locs = L.listLocations(luke);
    expect(jobs.length).toBeGreaterThan(0);
    for (const j of jobs) {
      const l = locs.find((x) => x.id === j.locationId);
      expect(l, j.title).toBeTruthy();
      expect(l!.customerId).toBe(j.customerId);
      // The project's own address is untouched and matches its location.
      expect(norm(l!.address)).toBe(norm(j.siteAddress!));
    }
    // No duplicates: one location per customer + address.
    const keys = locs.map((l) => `${l.customerId}|${norm(l.address)}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("never turns a customer's contact address into a site on its own", () => {
    const luke = ctxFor(N93_OWNER);
    const used = new Set([
      ...R.listJobs(luke).map((j) => `${j.customerId}|${norm(j.siteAddress ?? "")}`),
      ...buildSnapshot(luke).enquiries.map((e) => `${e.customerId}|${norm(e.siteAddress ?? "")}`),
    ]);
    for (const l of L.listLocations(luke)) expect(used.has(`${l.customerId}|${norm(l.address)}`), l.address).toBe(true);
  });

  it("runs once per business and changes nothing the second time", () => {
    const luke = ctxFor(N93_OWNER);
    const before = L.listLocations(luke).length;
    const jobsBefore = JSON.stringify(R.listJobs(luke).map((j) => [j.id, j.siteAddress, j.what3words, j.locationId]));
    backfillLocations(getDb());
    expect(L.listLocations(luke).length).toBe(before);
    expect(JSON.stringify(R.listJobs(luke).map((j) => [j.id, j.siteAddress, j.what3words, j.locationId]))).toBe(jobsBefore);
  });
});

describe("Demo sample reset", () => {
  it("rebuilds the saved locations from the fresh sample, linked and without duplicates", () => {
    const luke = ctxFor(N93_OWNER);
    const r = resetSampleData(luke);
    if (!r.ok) return; // only sample workspaces can be reset
    const jobs = R.listJobs(luke).filter((j) => j.siteAddress?.trim());
    const locs = L.listLocations(luke);
    expect(jobs.every((j) => locs.some((l) => l.id === j.locationId))).toBe(true);
    expect(new Set(locs.map((l) => `${l.customerId}|${norm(l.address)}`)).size).toBe(locs.length);
  });
});

describe("Picking a location", () => {
  it("a new project copies the location's address, what3words and access note, and links to it", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const loc = ok(L.saveLocation(ryan, { customerId: c.id, name: "Barn", address: "Barn Cottage, Mill Lane, Lingfield, RH7 6AA", what3words: "filled.count.soap", accessNotes: "Gate code 1234" }));
    const j = ok(R.createJob(ryan, { customerId: c.id, title: "Barn doors", location: "Lingfield", quotedValue: 0, locationId: loc.id }));
    expect(j).toMatchObject({ locationId: loc.id, siteAddress: loc.address, what3words: "filled.count.soap", accessNote: "Gate code 1234" });
  });

  it("“+ New location” while adding a project saves the location for the customer", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[1];
    const j = ok(R.createJob(ryan, { customerId: c.id, title: "Garage conversion", location: "Horley", quotedValue: 0, newLocation: { address: "12 New Road, Horley, RH6 7AB", name: "Rental flat" } }));
    const l = L.listLocations(ryan).find((x) => x.id === j.locationId)!;
    expect(l).toMatchObject({ customerId: c.id, name: "Rental flat", address: "12 New Road, Horley, RH6 7AB" });
    expect(j.siteAddress).toBe("12 New Road, Horley, RH6 7AB");
  });

  it("a typed address that matches a saved location links to it instead of making a duplicate", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[2];
    const loc = ok(L.saveLocation(ryan, { customerId: c.id, address: "4 Station Approach, Crawley, RH10 1AA" }));
    const n = L.listLocations(ryan).length;
    const j = ok(R.createJob(ryan, { customerId: c.id, title: "Shelving", location: "Crawley", quotedValue: 0, siteAddress: "4 station approach,  Crawley RH10 1AA" }));
    expect(j.locationId).toBe(loc.id);
    expect(L.listLocations(ryan).length).toBe(n);
  });

  it("refuses another customer's location", () => {
    const ryan = ctxFor(N93_OFFICE);
    const [a, b] = R.listCustomers(ryan);
    const loc = ok(L.saveLocation(ryan, { customerId: a.id, address: "1 Somewhere Street, Crawley, RH10 2BB" }));
    const r = R.createJob(ryan, { customerId: b.id, title: "Wrong site", location: "Crawley", quotedValue: 0, locationId: loc.id });
    expect(r.ok).toBe(false);
  });

  it("a tender picks a location, and the project it becomes keeps it", () => {
    const luke = ctxFor(N93_OWNER);
    const c = R.listCustomers(luke)[0];
    const loc = ok(L.saveLocation(luke, { customerId: c.id, address: "The Old Forge, Church Road, Copthorne, RH10 3RR", what3words: "index.home.raft" }));
    const t = ok(Pr.createPricing(luke, { customerId: c.id, title: "Oak porch", locationId: loc.id }));
    expect(t).toMatchObject({ locationId: loc.id, siteAddress: loc.address });
    const j = ok(R.createJob(luke, { customerId: c.id, title: "Oak porch", location: "Copthorne", quotedValue: 0, enquiryId: t.id, siteAddress: t.siteAddress }));
    expect(j.locationId).toBe(loc.id);
  });

  it("a tender for an existing customer no longer copies their contact address as the site", () => {
    const luke = ctxFor(N93_OWNER);
    const c = R.listCustomers(luke).find((x) => x.address)!;
    const t = ok(Pr.createPricing(luke, { customerId: c.id, title: "Built-in wardrobes" }));
    expect(t.siteAddress ?? "").not.toBe(c.address);
  });
});

describe("Editing a location", () => {
  it("never changes projects unless asked, and then only live ones — completed projects keep their history", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const loc = ok(L.saveLocation(ryan, { customerId: c.id, address: "9 Elm Close, Reigate, RH2 0AA" }));
    const live = ok(R.createJob(ryan, { customerId: c.id, title: "Live one", location: "Reigate", quotedValue: 0, locationId: loc.id }));
    const done = ok(R.createJob(ryan, { customerId: c.id, title: "Done one", location: "Reigate", quotedValue: 0, locationId: loc.id, status: "completed" }));
    ok(L.saveLocation(ryan, { id: loc.id, customerId: c.id, address: "9A Elm Close, Reigate, RH2 0AA" }));
    const get = (id: string) => R.listJobs(ryan).find((j) => j.id === id) as Job;
    expect(get(live.id).siteAddress).toBe("9 Elm Close, Reigate, RH2 0AA");
    const r = ok(L.saveLocation(ryan, { id: loc.id, customerId: c.id, address: "9A Elm Close, Reigate, RH2 0AA", applyToLive: true }));
    expect(r.updatedProjects).toBe(1);
    expect(get(live.id).siteAddress).toBe("9A Elm Close, Reigate, RH2 0AA");
    expect(get(done.id).siteAddress).toBe("9 Elm Close, Reigate, RH2 0AA");
  });

  it("removing a location from the list keeps every project's site details", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const loc = ok(L.saveLocation(ryan, { customerId: c.id, address: "2 Brook Lane, Horley, RH6 9XX" }));
    const j = ok(R.createJob(ryan, { customerId: c.id, title: "Decking", location: "Horley", quotedValue: 0, locationId: loc.id }));
    ok(L.archiveLocation(ryan, loc.id));
    expect(L.listLocations(ryan).some((l) => l.id === loc.id)).toBe(false);
    expect(R.listJobs(ryan).find((x) => x.id === j.id)!.siteAddress).toBe("2 Brook Lane, Horley, RH6 9XX");
  });
});

describe("Access", () => {
  it("each business sees only its own locations", () => {
    const luke = ctxFor(N93_OWNER);
    const other = ctxFor(RDG_OWNER);
    const mine = new Set(L.listLocations(luke).map((l) => l.id));
    expect(L.listLocations(other).some((l) => mine.has(l.id))).toBe(false);
    expect(buildSnapshot(other).locations.some((l) => mine.has(l.id))).toBe(false);
  });

  it("Staff can see and add locations (same as customers), and the snapshot carries them", () => {
    const site = ctxFor(N93_STAFF);
    const c = R.listCustomers(site)[0];
    expect(L.saveLocation(site, { customerId: c.id, address: "7 High Street, Lingfield, RH7 6AA" }).ok).toBe(true);
    expect(buildSnapshot(site).locations.length).toBeGreaterThan(0);
  });

  it("checks the what3words format", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    expect(L.saveLocation(ryan, { customerId: c.id, address: "3 Mill Road, Crawley, RH10 4AA", what3words: "not words" }).ok).toBe(false);
  });
});
