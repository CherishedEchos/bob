/**
 * FICTIONAL SAMPLE DATA — Kestrel Build Co (a construction workspace for the isolated preview).
 *
 * Every business, person, address, phone number and email below is invented. Phone numbers use
 * Ofcom's drama ranges (07700 900xxx / 01632 960xxx), emails use reserved example domains, and
 * street names are made up. Nothing here is copied from any real customer — in particular, no
 * Ninety3 data. It exists so the shared project page can be judged on a general-construction
 * business (long projects, larger teams and contracts, staged payments, no delivery/collection
 * feature) alongside the Oakline flooring workspace. Dates are relative to "now".
 *
 * Seeded only alongside Oakline (BOB_DEMO_ORGS includes "oakline" or "kestrel"): the flooring
 * preview service. Production and the general demo never get it.
 */
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Booking, Customer, Job, JobFile, JobUpdate, Material, OrgConfig, Payment, Person, Role, Task, Variation } from "@/lib/types";
import { DEFAULT_TIME_ZONE, addDays, dateKeyIn, weekStart } from "@/lib/dates";
import type { TableName } from "./index";

type InsertFn = (db: DatabaseSync, table: TableName, orgId: string, obj: { id: string }) => void;

const K = "kes";
const H = 3_600_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const daysAgo = (d: number) => iso(d * 24 * H);

export const KESTREL_ORG: OrgConfig = {
  id: "org_kestrel_demo",
  slug: "kestrel-demo",
  name: "Kestrel Build Co",
  shortName: "Kestrel",
  tradeType: "Construction",
  accent: "#E98232",
  services: ["Extensions", "Loft conversions", "Renovations", "Kitchens", "Bathrooms"],
  serviceArea: ["Reigate", "Redhill", "Dorking", "Horley"],
  workingHours: { days: "Mon–Fri", start: "08:00", end: "17:00" },
  contact: { phone: "01632 960 720", email: "hello@kestrel-build.example", website: "kestrel-build.example" },
  assistant: { name: "Bob", signOff: "Thanks,\nHannah — Kestrel Build Co", tone: "friendly", readAloudDefault: true },
  ai: { monthlyLimitUsd: 15, warnAtPercent: 80 },
  // No optional features: delivery and waste collection are off for this business.
  features: {},
  finance: { vatRegistered: true, vatRate: 20, defaultPaymentTermsDays: 14, pricesAre: "exclusive" },
  dataMode: "sample",
  isDemo: true,
  retention: { closedEnquiryMonths: 24, conversationDays: 90 },
  timeZone: "Europe/London",
};

export const KESTREL_USERS: { id: string; name: string; email: string; role: Role }[] = [
  { id: "usr_kes_hannah", name: "Hannah Reid", email: "hannah@kestrel-build.example", role: "owner" },
  { id: "usr_kes_tom", name: "Tom Avery", email: "tom@kestrel-build.example", role: "staff" },
];

export function buildKestrelScenario(timeZone = DEFAULT_TIME_ZONE) {
  const now = new Date().toISOString();
  const today = dateKeyIn(timeZone);
  const mon = weekStart(today);
  const owner = KESTREL_USERS[0].name;
  const job = (key: string) => `${K}_job_${key}`;
  const cus = (key: string) => `${K}_cus_${key}`;
  const per = (key: string) => `${K}_per_${key}`;

  /* ------------------------------ Customers ------------------------------ */
  let phoneN = 720;
  const phone = () => `07700 900${String(phoneN++ % 1000).padStart(3, "0")}`;
  const customers: Customer[] = [];
  const addCustomer = (key: string, name: string, town: string, address: string | undefined, age: number) => {
    const first = name.split(" ")[0].toLowerCase();
    const last = name.split(" ").slice(-1)[0].toLowerCase();
    customers.push({ id: cus(key), name, kind: "domestic", email: `${first}.${last}@example.com`, phone: phone(), town, address, notes: [], createdAt: daysAgo(age) });
  };
  addCustomer("halden", "Catherine Halden", "Reigate", "Larchmont, 9 Wrayfield Rise, Reigate, RH2 9ZQ", 120);
  addCustomer("osei", "Kwame Osei", "Redhill", "27 Bramber Walk, Redhill, RH1 9ZF", 30);
  addCustomer("finch", "Laura Finch", "Dorking", undefined, 0);
  addCustomer("whitmore", "Peter Whitmore", "Horley", "4 Coldharbour Mews, Horley, RH6 9ZN", 160);
  addCustomer("ashby", "Nadia Ashby", "Banstead", "12 Larkfield Close, Banstead, SM7 9ZT", 21);

  /* -------------------------------- Jobs -------------------------------- */
  // The large project: thirteen weeks, Monday of the week five weeks ago to a Friday in week 13.
  const bigStart = addDays(mon, -35);
  const bigEnd = addDays(bigStart, 12 * 7 + 4);
  const bathStart = addDays(mon, -7);
  const bathEnd = addDays(mon, 4);
  const kitchenStart = addDays(mon, -98);
  const kitchenEnd = addDays(mon, -26);
  const ensuiteStart = addDays(mon, 7);
  const ensuiteEnd = addDays(mon, 18);
  const jobs: Omit<Job, "customerName" | "customerPhone" | "customerEmail">[] = [
    {
      id: job("halden"), customerId: cus("halden"), kind: "extension", title: "Two-storey rear extension & loft conversion", location: "Reigate",
      description: "Two-storey rear extension with open-plan kitchen, plus a dormer loft conversion with en-suite. Structural steels, new roof, full first fix and second fix.",
      quotedValue: 118000, depositRequired: 14160, status: "in_progress", startDate: bigStart, endDate: bigEnd, createdAt: daysAgo(110),
      // Office-only internal note: Admin sees it in Activity; Staff never receive it.
      notes: [{ id: `${K}_note_halden`, text: "Catherine asked for stage invoices to go to her accountant as well. Final account to be agreed before the kitchen fit.", author: "Hannah Reid", createdAt: daysAgo(12) }],
      nextAction: "Book the building control inspection for the loft steels",
    },
    {
      id: job("osei"), customerId: cus("osei"), kind: "bathroom", title: "Family bathroom refurbishment", location: "Redhill",
      description: "Strip out, replumb, walk-in shower, tiling floor to ceiling, new extractor and lighting.",
      quotedValue: 8400, depositRequired: 2520, status: "in_progress", startDate: bathStart, endDate: bathEnd, notes: [], createdAt: daysAgo(28),
    },
    {
      // Created today from a phone call: no dates, no price, no team yet.
      id: job("finch"), customerId: cus("finch"), kind: "general", title: "Garden office", location: "Dorking",
      description: "", quotedValue: 0, depositRequired: 0, status: "scheduled", notes: [], createdAt: daysAgo(0),
    },
    {
      id: job("whitmore"), customerId: cus("whitmore"), kind: "kitchen", title: "Single-storey kitchen extension", location: "Horley",
      description: "Single-storey rear extension with roof lantern and bi-fold doors; kitchen fitted by the customer's supplier.",
      quotedValue: 46000, depositRequired: 5520, status: "completed", startDate: kitchenStart, endDate: kitchenEnd, completedOn: kitchenEnd, notes: [], createdAt: daysAgo(150),
    },
    {
      // Missing-information case: dates booked and extras agreed, but the original contract value was never recorded,
      // no team allocated yet and no updates from site. Bob must say "Not recorded" / "Not confirmed", never £0.
      id: job("ashby"), customerId: cus("ashby"), kind: "bathroom", title: "En-suite and cloakroom refit", location: "Banstead",
      description: "Strip out and refit the en-suite and ground-floor cloakroom.", quotedValue: 0, depositRequired: 0, status: "scheduled", startDate: ensuiteStart, endDate: ensuiteEnd, notes: [], createdAt: daysAgo(20),
    },
  ];
  const sites: Record<string, string> = {
    halden: "Larchmont, 9 Wrayfield Rise, Reigate, RH2 9ZQ",
    osei: "27 Bramber Walk, Redhill, RH1 9ZF",
    whitmore: "4 Coldharbour Mews, Horley, RH6 9ZN",
    ashby: "12 Larkfield Close, Banstead, SM7 9ZT",
  };

  /* -------------------------------- Team -------------------------------- */
  const team: { key: string; name: string; kind: Person["kind"]; trade: string; company?: string; userId?: string }[] = [
    { key: "hannah", name: "Hannah Reid", kind: "employee", trade: "Director · project manager", userId: "usr_kes_hannah" },
    { key: "tom", name: "Tom Avery", kind: "employee", trade: "Site manager", userId: "usr_kes_tom" },
    { key: "callum", name: "Callum Price", kind: "employee", trade: "Carpenter" },
    { key: "sean", name: "Sean Doyle", kind: "employee", trade: "Labourer" },
    { key: "dev", name: "Dev Patel", kind: "employee", trade: "Groundworker" },
    { key: "marek", name: "Marek Nowak", kind: "employee", trade: "Bricklayer" },
    { key: "ellie", name: "Ellie Shaw", kind: "employee", trade: "Apprentice carpenter" },
    { key: "ravi", name: "Ravi Kumar", kind: "subcontractor", trade: "Electrician", company: "RK Electrical" },
    { key: "kit", name: "Kit Fraser", kind: "subcontractor", trade: "Roofer", company: "Fraser Roofing" },
    { key: "leon", name: "Leon Hart", kind: "subcontractor", trade: "Plumber", company: "Hart Plumbing & Heating" },
    { key: "ama", name: "Ama Owusu", kind: "subcontractor", trade: "Plasterer", company: "Owusu Plastering" },
  ];
  let teamPhone = 740;
  const people: Person[] = team.map((p) => ({
    id: per(p.key), name: p.name, kind: p.kind, trade: p.trade, company: p.company,
    email: `${p.name.split(" ")[0].toLowerCase()}@kestrel-build.example`,
    phone: `07700 900${String(teamPhone++ % 1000).padStart(3, "0")}`, userId: p.userId, createdAt: now,
  }));

  // Allocations are ordinary bookings, one per run of working days (Mon–Fri), as the team editor saves them.
  const bookings: Booking[] = [];
  let n = 0;
  const allocate = (jobKey: string, who: string, from: string, to: string, notes?: string) => {
    for (let wk = weekStart(from); wk <= to; wk = addDays(wk, 7)) {
      const s = wk < from ? from : wk;
      const e = addDays(wk, 4) > to ? to : addDays(wk, 4);
      if (s > e) continue;
      bookings.push({ id: `${K}_bk_${++n}`, jobId: job(jobKey), date: s, endDate: e !== s ? e : undefined, startTime: "08:00", endTime: "17:00", personIds: [per(who)], notes, createdAt: now, updatedAt: now, createdBy: owner });
    }
  };
  const wk = (i: number) => addDays(bigStart, (i - 1) * 7); // Monday of week i of the big project
  allocate("halden", "tom", bigStart, bigEnd);
  allocate("halden", "callum", bigStart, bigEnd);
  allocate("halden", "sean", bigStart, bigEnd);
  allocate("halden", "dev", wk(1), addDays(wk(4), 4), "Groundworks, drainage and footings.");
  allocate("halden", "marek", wk(3), addDays(wk(7), 4), "Blockwork and brick to first floor.");
  allocate("halden", "ellie", wk(5), bigEnd);
  allocate("halden", "kit", wk(7), addDays(wk(8), 4), "Roof covering and dormer.");
  allocate("halden", "ravi", wk(6), addDays(wk(6), 4), "First fix electrics.");
  allocate("halden", "ravi", wk(11), addDays(wk(11), 4), "Second fix electrics.");
  allocate("osei", "leon", bathStart, bathEnd);
  allocate("osei", "callum", addDays(bathStart, 1), addDays(bathStart, 2), "Boxing in and studwork.");
  allocate("whitmore", "callum", kitchenStart, kitchenEnd);
  allocate("whitmore", "marek", kitchenStart, addDays(kitchenStart, 32));

  /* -------------------------- Extras and payments -------------------------- */
  const variation = (key: string, jobKey: string, description: string, amount: number, status: Variation["status"], age: number): Variation => ({
    id: `${K}_var_${key}`, jobId: job(jobKey), description, amount, amountsAre: "exclusive", status, createdAt: daysAgo(age + 2), createdBy: owner,
    ...(status !== "proposed" ? { approvedAt: daysAgo(age), decidedBy: owner, decidedAt: daysAgo(age), approvalVia: "email" as const } : {}),
  });
  const variations: Variation[] = [
    variation("bifold", "halden", "Upgrade to aluminium bi-fold doors (4.8m)", 3400, "approved", 30),
    variation("steel", "halden", "Revised steel beam specification from the structural engineer", 2900, "approved", 21),
    variation("ufh", "halden", "Wet underfloor heating to the extension", 4200, "approved", 9),
    variation("rooflight", "halden", "Two additional conservation rooflights", 1850, "proposed", 2),
    variation("lantern", "whitmore", "Larger roof lantern (2m x 1.5m)", 1600, "approved", 80),
    variation("niche", "ashby", "Recessed shower niche with LED strip", 640, "approved", 12),
    variation("towel", "ashby", "Upgrade to electric towel rail", 380, "approved", 8),
    { ...variation("basin", "ashby", "Customer-supplied basin fitted (labour only, no VAT)", 260, "approved", 5), amountsAre: "no_vat" },
  ];
  const pay = (key: string, jobKey: string, amount: number, type: Payment["type"], d: number): Payment => ({
    id: `${K}_pay_${key}`, jobId: job(jobKey), amount, type, method: "bank_transfer", receivedAt: addDays(today, -d), recordedBy: owner, recordedAt: daysAgo(d),
  });
  const payments: Payment[] = [
    pay("h1", "halden", 14160, "deposit", 60),
    pay("h2", "halden", 35000, "stage", 30),
    pay("h3", "halden", 30000, "stage", 9),
    pay("o1", "osei", 2520, "deposit", 14),
    pay("w1", "whitmore", 5520, "deposit", 110),
    pay("w2", "whitmore", 25000, "stage", 60),
    pay("w3", "whitmore", (46000 + 1600) * 1.2 - 30520, "final", 20),
  ];

  /* ------------------------------- Tasks ------------------------------- */
  const t = (key: string, title: string, due: number, jobKey: string, assignee: string): Task => ({
    id: `${K}_task_${key}`, title, dueDate: addDays(today, due), done: false, relatedType: "job", relatedId: job(jobKey),
    customerId: jobs.find((j) => j.id === job(jobKey))?.customerId, assignedPersonId: per(assignee), createdAt: daysAgo(4), createdBy: owner,
  });
  const tasks: Task[] = [
    t("bc", "Book building control inspection for the loft steels", -3, "halden", "hannah"),
    t("scaffold", "Confirm scaffold adaption for the dormer", -1, "halden", "tom"),
    t("kitchen", "Confirm kitchen supplier's delivery window", 4, "halden", "hannah"),
    t("tiles", "Collect wall tiles from the merchant", 1, "osei", "tom"),
    t("value", "Confirm the agreed price with Nadia and record it", 2, "ashby", "hannah"),
    t("survey", "Measure up the cloakroom", 5, "ashby", "tom"),
  ];

  /* ------------------------------ Materials ------------------------------ */
  const mat = (key: string, jobKey: string, item: string, quantity: string, unit: string, supplier: string, neededIn: number, status: Material["status"], orderRef?: string): Material => ({
    id: `${K}_mat_${key}`, jobId: job(jobKey), item, quantity, unit, supplier, neededBy: addDays(today, neededIn), status, orderRef, createdAt: daysAgo(6), updatedAt: daysAgo(2),
  });
  const materials: Material[] = [
    mat("steel", "halden", "Dormer steels (203x133 UB)", "3", "lengths", "Surrey Structural Steel Fabrications Ltd", 2, "ordered", "SSF-20418"),
    mat("osb", "halden", "OSB3 18mm boards", "42", "sheets", "Reigate Timber & Builders Merchants", 6, "to_order"),
    mat("ins", "halden", "PIR insulation 100mm", "30", "boards", "Insulation Direct", 12, "to_order"),
    mat("tray", "ashby", "Low-profile shower tray 1200x800", "1", "", "Banstead Bathroom Centre", 6, "to_order"),
    mat("tiles", "ashby", "Porcelain wall tiles 600x300", "18", "m²", "Tile & Stone Warehouse", 6, "ordered", "TSW-7731"),
  ];

  return { customers, jobs, people, bookings, variations, payments, tasks, materials, sites, job, per };
}

/** (Re)populate the Kestrel preview workspace's business records. */
export function seedKestrelData(db: DatabaseSync, insert: InsertFn, orgId: string, timeZone?: string) {
  const s = buildKestrelScenario(timeZone);
  for (const r of s.customers) insert(db, "customers", orgId, r);
  for (const r of s.jobs) insert(db, "jobs", orgId, r as Job);
  for (const r of s.people) insert(db, "people", orgId, r);
  for (const r of s.bookings) insert(db, "bookings", orgId, r);
  for (const r of s.variations) insert(db, "variations", orgId, r);
  for (const r of s.payments) insert(db, "payments", orgId, r);
  for (const r of s.tasks) insert(db, "tasks", orgId, r);
  for (const r of s.materials) insert(db, "materials", orgId, r);

  for (const [jobKey, site] of Object.entries(s.sites)) db.prepare("UPDATE jobs SET site_address = ? WHERE org_id = ? AND id = ?").run(site, orgId, s.job(jobKey));

  // Updates from site, with the team's confirmed progress (fictional). One carries an illustrative photo.
  const ago = (h: number) => new Date(Date.now() - h * H).toISOString();
  type Photo = { img: string; title: string };
  const updates: (Pick<JobUpdate, "note" | "stage" | "progress" | "progressReason"> & { key: string; jobKey: string; by: string; hours: number; photos?: Photo[] })[] = [
    { key: "h0", jobKey: "halden", by: "Tom Avery", hours: 30 * 24, note: "Footings dug and inspected; concrete poured. Drainage run connected to the existing manhole.", stage: "in_progress", progress: "on_track" },
    { key: "h1", jobKey: "halden", by: "Tom Avery", hours: 170, note: "Ground floor slab poured and blockwork up to DPC on all three sides.", progress: "on_track" },
    { key: "h1b", jobKey: "halden", by: "Marek Nowak", hours: 98, note: "Brickwork to first-floor level on the rear elevation. Lintels in over the bi-fold opening.", photos: [{ img: "extension", title: "Rear elevation" }, { img: "staircase", title: "Opening for the new stair" }, { img: "loft", title: "Loft before the dormer" }] },
    { key: "h2", jobKey: "halden", by: "Tom Avery", hours: 26, note: "First-floor joists in and the scaffold raised for the loft. Steels for the dormer arrive Thursday; building control still to confirm the inspection slot.", progress: "at_risk", progressReason: "Waiting on building control to inspect the loft steels", photos: [{ img: "extension", title: "First floor and scaffold" }] },
    { key: "o1", jobKey: "osei", by: "Leon Hart", hours: 30, note: "Old suite out, first fix plumbing done and the shower tray is in.", stage: "in_progress", progress: "on_track" },
  ];
  for (const u of updates) {
    const id = `${K}_upd_${u.key}`;
    insert(db, "job_updates", orgId, { id, jobId: s.job(u.jobKey), note: u.note, stage: u.stage, progress: u.progress, progressReason: u.progressReason, authorName: u.by, createdAt: ago(u.hours), updatedAt: ago(u.hours), entryDate: ago(u.hours).slice(0, 10), clientRef: `seed:${id}` } as JobUpdate & { clientRef: string });
    (u.photos ?? []).forEach((ph, i) => {
      let original: Buffer, thumb: Buffer;
      try {
        original = fs.readFileSync(path.join(process.cwd(), "public", "demo", `${ph.img}.jpg`));
        thumb = fs.readFileSync(path.join(process.cwd(), "public", "demo", `${ph.img}-thumb.jpg`));
      } catch {
        return;
      }
      const fid = `${K}_fil_${u.key}_${i}`;
      insert(db, "job_files", orgId, {
        id: fid, jobId: s.job(u.jobKey), updateId: id, category: "progress", title: ph.title, filename: `${ph.img}-illustration.jpg`, mimeType: "image/jpeg", bytes: original.length,
        description: "Illustrative image — demo only", groupId: fid, visibility: "team", previewable: true, hasThumb: true, width: 1200, height: 800, uploadedBy: u.by, createdAt: ago(u.hours - i * 0.01), clientRef: `seed:${fid}`,
      } as JobFile & { clientRef: string });
      db.prepare("INSERT OR REPLACE INTO file_blobs (file_id, org_id, kind, data, created_at) VALUES (?, ?, 'original', ?, ?)").run(fid, orgId, original, ago(u.hours));
      db.prepare("INSERT OR REPLACE INTO file_blobs (file_id, org_id, kind, data, created_at) VALUES (?, ?, 'thumb', ?, ?)").run(fid, orgId, thumb, ago(u.hours));
    });
  }

  // A project document (a small generated PDF, fictional).
  const pdf = Buffer.from(fictionalPdf("Kestrel Build - Structural calculations (demo only)"));
  const did = `${K}_fil_halden_calcs`;
  insert(db, "job_files", orgId, {
    id: did, jobId: s.job("halden"), category: "drawing", title: "Structural calculations", filename: "structural-calculations.pdf", mimeType: "application/pdf", bytes: pdf.length,
    groupId: did, visibility: "team", previewable: true, hasThumb: false, uploadedBy: "Hannah Reid", createdAt: daysAgo(40), clientRef: `seed:${did}`,
  } as JobFile & { clientRef: string });
  db.prepare("INSERT OR REPLACE INTO file_blobs (file_id, org_id, kind, data, created_at) VALUES (?, ?, 'original', ?, ?)").run(did, orgId, pdf, daysAgo(40));
}

/** A one-page PDF with a line of text — enough to preview and download in the demo. */
function fictionalPdf(text: string): string {
  const safe = text.replace(/[()\\]/g, "");
  const stream = `BT /F1 18 Tf 72 760 Td (${safe}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}
