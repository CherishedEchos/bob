import "server-only";
/**
 * Read-only schedule questions Bob answers from the workspace's own records:
 *  - "Who's on the kitchen job tomorrow?" / "Who's working tomorrow?"
 *  - "What still needs ordering this week?"
 *  - "Who's delivering tomorrow?" / "Which collections are this week?" / "Any unassigned deliveries?"
 * Permission-checked: the schedule needs schedule.read, materials records.read.
 */
import type { Chip } from "@/lib/bob/types";
import { can } from "@/lib/auth/permissions";
import { addDays, formatDayLong, formatDayShort, formatTimeRange, weekStart, weekday } from "@/lib/dates";
import { todayKey } from "@/lib/utils";
import type { Ctx } from "@/server/context";
import { listJobs } from "@/server/services/records";
import { listBookings, listMaterials, listPeople } from "@/server/services/team";
import { listNames, plural } from "./compose";

export const WHO_IS_ON = /\bwho('?s| is| are)\b[^?]*\b(working|booked|on site|on the [a-z ]*job|on [a-z' ]+ (tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;
export const NEEDS_ORDERING = /\b(what|anything)\b[^?]*\b(needs? ordering|to order|still to order|needs? to be ordered)\b|\bmaterials?\b[^?]*\b(to order|need ordering|needed)\b/i;

/** Questions about material deliveries / waste collections (not ordering materials, not booking one). */
export const LOGISTICS_Q = /\b(deliver(y|ies|ing)|collections?|collecting|waste|skips?|logistics)\b/i;
export const isLogisticsQuestion = (text: string) =>
  LOGISTICS_Q.test(text) &&
  /\b(who|which|what|when|any|anything|unassigned|scheduled|booked|list|show|how many|is there|are there)\b/i.test(text) &&
  !/^\s*(please\s+)?(can you\s+)?(book|move|change|assign|cancel|add|put|schedule|reassign)\b/i.test(text) &&
  !/\b(to order|ordering|ordered|merchant)\b/i.test(text);

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

function whichDay(lower: string): { day: string; label: string } {
  const today = todayKey();
  if (/\btomorrow\b/.test(lower)) return { day: addDays(today, 1), label: "tomorrow" };
  const d = DAYS.findIndex((n) => new RegExp(`\\b${n}\\b`).test(lower));
  if (d >= 0) {
    let key = addDays(weekStart(today), d);
    if (key < today || /\bnext\b/.test(lower)) key = addDays(key, 7);
    return { day: key, label: `on ${formatDayLong(key)}` };
  }
  return { day: today, label: "today" };
}

type Answer = { text: string; chips?: Chip[] };

export function whoIsOn(ctx: Ctx, lower: string): Answer {
  if (!can(ctx.role, "schedule.read")) return { text: "Your account can't see the company schedule." };
  const { day, label } = whichDay(lower);
  const jobs = listJobs(ctx);
  const people = new Map(listPeople(ctx).map((p) => [p.id, p.name]));
  const onDay = listBookings(ctx).filter((b) => b.date <= day && (b.endDate ?? b.date) >= day);
  const words = lower.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !["whos", "working", "tomorrow", "today", "booked", "job", "site", "this", "week", "there", ...DAYS].includes(w));
  const matches = words.length ? jobs.filter((j) => words.some((w) => `${j.title} ${j.customerName} ${j.location}`.toLowerCase().includes(w))) : [];
  const chipsFor = (ids: string[]): Chip[] => ids.slice(0, 3).map((id) => ({ kind: "open" as const, label: `Open ${jobs.find((j) => j.id === id)?.title ?? "job"}`, record: "job" as const, id }));
  if (matches.length) {
    const booked = onDay.filter((b) => matches.some((j) => j.id === b.jobId));
    if (!booked.length) {
      const names = listNames(matches.map((j) => `${j.title} for ${j.customerName}`), 3);
      return { text: `Nobody is booked on ${names} ${label}.`, chips: [...chipsFor(matches.map((j) => j.id)), { kind: "link", label: "Open calendar", href: "/week" }] };
    }
    const lines = booked.map((b) => {
      const j = jobs.find((x) => x.id === b.jobId)!;
      const who = b.personIds.map((id) => people.get(id) ?? "someone");
      return `${b.kind ? `${b.kind === "delivery" ? "Material delivery" : "Waste collection"} for ` : ""}${j.title} for ${j.customerName} (${formatTimeRange(b.startTime, b.endTime)}): ${who.length ? listNames(who, 5) : "Unassigned"}`;
    });
    return { text: `${label[0].toUpperCase()}${label.slice(1)}: ${lines.join(". ")}.`, chips: chipsFor([...new Set(booked.map((b) => b.jobId))]) };
  }
  if (!onDay.length) return { text: `Nothing is booked ${label}.`, chips: [{ kind: "link", label: "Open calendar", href: "/week" }] };
  const lines = onDay.map((b) => {
    const j = jobs.find((x) => x.id === b.jobId);
    const who = b.personIds.map((id) => people.get(id) ?? "someone");
    const what = b.kind ? `${b.kind === "delivery" ? "the material delivery" : "the waste collection"} for ${j?.title ?? "a project"}` : `${j?.title ?? "a project"}`;
    return `${who.length ? listNames(who, 4) : "Unassigned"} on ${what} in ${j?.location ?? "?"} (${formatTimeRange(b.startTime, b.endTime)})`;
  });
  const unassigned = onDay.filter((b) => !b.personIds.length).length;
  return {
    text: `${label[0].toUpperCase()}${label.slice(1)} there ${onDay.length === 1 ? "is" : "are"} ${plural(onDay.length, "booking")}: ${lines.join("; ")}.${unassigned ? ` ${plural(unassigned, "booking")} ${unassigned === 1 ? "is" : "are"} Unassigned.` : ""}`,
    chips: [{ kind: "link", label: "Open calendar", href: "/week" }],
  };
}

/**
 * Deliveries and waste collections: who's doing them, when, and which are
 * still Unassigned. Always says which kind each one is, so a delivery is never
 * read as the installation.
 */
export function logisticsAnswer(ctx: Ctx, lower: string): Answer {
  if (!can(ctx.role, "schedule.read")) return { text: "Your account can't see the company schedule." };
  const today = todayKey();
  const wantDelivery = /\bdeliver/.test(lower);
  const wantWaste = /\b(collect|waste|skip)/.test(lower);
  const kind = wantDelivery && !wantWaste ? "delivery" : wantWaste && !wantDelivery ? "waste" : undefined;
  const unassignedOnly = /\b(unassigned|nobody|no one|not assigned|without anyone|still need|needs? (someone|a driver|assigning))\b/.test(lower);
  // Which days: a named day, this/next week, or the next week or two.
  let from = today;
  let to = addDays(today, unassignedOnly ? 13 : 6);
  let label = unassignedOnly ? "in the next two weeks" : "in the next 7 days";
  if (/\bnext week\b/.test(lower)) {
    from = addDays(weekStart(today), 7);
    to = addDays(from, 6);
    label = "next week";
  } else if (/\bthis week\b/.test(lower)) {
    to = addDays(weekStart(today), 6);
    label = "this week";
  } else if (/\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(lower)) {
    const d = whichDay(lower);
    from = to = d.day;
    label = d.label;
  }
  const jobs = new Map(listJobs(ctx).map((j) => [j.id, j]));
  const people = new Map(listPeople(ctx).map((p) => [p.id, p.name]));
  const list = listBookings(ctx)
    .filter((b) => b.kind && (!kind || b.kind === kind) && b.date >= from && b.date <= to && (!unassignedOnly || !b.personIds.length))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  const noun = kind === "delivery" ? "deliveries" : kind === "waste" ? "waste collections" : "deliveries or collections";
  const Label = label[0].toUpperCase() + label.slice(1);
  const calendar: Chip = { kind: "link", label: "Open calendar", href: "/week" };
  if (!list.length) return { text: unassignedOnly ? `Every one of the ${noun} ${label} has someone on it — nothing Unassigned.` : `No ${noun} booked ${label}.`, chips: [calendar] };
  const oneDay = from === to;
  const lines = list.slice(0, 8).map((b) => {
    const j = jobs.get(b.jobId);
    const who = b.personIds.map((id) => people.get(id) ?? "someone");
    const what = `${b.kind === "delivery" ? "Material delivery" : "Waste collection"} for ${j ? `${j.title} (${j.customerName}${j.location ? `, ${j.location}` : ""})` : "a project"}`;
    const when = `${oneDay ? "" : `${formatDayShort(b.date)}, `}${formatTimeRange(b.startTime, b.endTime)}`;
    return `${what} — ${when}: ${who.length ? listNames(who, 4) : "Unassigned"}`;
  });
  const unassigned = list.filter((b) => !b.personIds.length).length;
  const more = list.length > 8 ? ` …and ${list.length - 8} more in the calendar.` : "";
  const head = unassignedOnly
    ? `${plural(list.length, "booking")} still Unassigned ${label}`
    : `${Label}: ${list.length} ${kind === "delivery" ? (list.length === 1 ? "delivery" : "deliveries") : kind === "waste" ? (list.length === 1 ? "waste collection" : "waste collections") : list.length === 1 ? "delivery or collection" : "deliveries and collections"}`;
  const tail = !unassignedOnly && unassigned && list.length > 1 ? ` ${unassigned} ${unassigned === 1 ? "is" : "are"} Unassigned.` : "";
  return {
    text: `${head}. ${lines.join(". ")}.${tail}${more}`,
    chips: [...[...new Set(list.map((b) => b.jobId))].slice(0, 2).map((id) => ({ kind: "open" as const, label: `Open ${jobs.get(id)?.title ?? "project"}`, record: "job" as const, id })), calendar],
  };
}

export function needsOrdering(ctx: Ctx): Answer {
  if (!can(ctx.role, "records.read")) return { text: "Your account can't see the order lists." };
  const today = todayKey();
  const end = addDays(weekStart(today), 6);
  const jobs = new Map(listJobs(ctx).map((j) => [j.id, j]));
  const toOrder = listMaterials(ctx).filter((m) => m.status === "to_order");
  const week = toOrder.filter((m) => !m.neededBy || m.neededBy <= end);
  if (!toOrder.length) return { text: "Nothing is waiting to be ordered.", chips: [{ kind: "link", label: "Open materials", href: "/materials" }] };
  const list = (week.length ? week : toOrder).slice(0, 6).map((m) => `${m.quantity} × ${m.item} for ${jobs.get(m.jobId)?.title ?? "a project"}${m.neededBy ? ` (needed ${formatDayLong(m.neededBy).replace(/ \w+$/, "")})` : ""}${m.supplier ? ` from ${m.supplier}` : ""}`);
  void weekday;
  return {
    text: week.length
      ? `${plural(week.length, "item")} still to order this week: ${list.join("; ")}.${toOrder.length > week.length ? ` ${toOrder.length - week.length} more needed later.` : ""}`
      : `Nothing needed this week. Later: ${list.join("; ")}.`,
    chips: [{ kind: "link", label: "Open materials", href: "/materials" }],
  };
}
