"use client";

import { cn } from "@/lib/utils";
import { initials } from "@/lib/schedule";
import type { Person } from "@/lib/types";

/**
 * Project colours: a muted, professional palette. Each project keeps the same
 * colour everywhere (Calendar team, projects and combined views, Overview) so
 * people learn to recognise it. Text colours are dark enough to read on their
 * tint (WCAG AA or better); the name is always written too — colour is a
 * second cue, never the only one.
 */
export const JOB_TONES = [
  { card: "bg-[#ecf0f8] ring-[#d3dcee] hover:ring-[#a9badd]", bar: "bg-[#4f6fa8]", text: "text-[#223a66]", dot: "bg-[#4f6fa8]" }, // slate blue
  { card: "bg-[#ecf4ee] ring-[#cfe3d5] hover:ring-[#a3c9ae]", bar: "bg-[#4f8a62]", text: "text-[#1f4a2c]", dot: "bg-[#4f8a62]" }, // sage
  { card: "bg-[#f8eee6] ring-[#ecd5c3] hover:ring-[#ddb394]", bar: "bg-[#bf6c38]", text: "text-[#6b3410]", dot: "bg-[#bf6c38]" }, // clay
  { card: "bg-[#f4edf4] ring-[#e3d1e3] hover:ring-[#cbabcb]", bar: "bg-[#8a5a8c]", text: "text-[#4c2850]", dot: "bg-[#8a5a8c]" }, // plum
  { card: "bg-[#e8f3f3] ring-[#c9e2e3] hover:ring-[#9ccbcd]", bar: "bg-[#3a878b]", text: "text-[#174a4d]", dot: "bg-[#3a878b]" }, // teal
  { card: "bg-[#f7f1e1] ring-[#e8dab3] hover:ring-[#d5bd7c]", bar: "bg-[#b0872a]", text: "text-[#5a420d]", dot: "bg-[#b0872a]" }, // ochre
  { card: "bg-[#f8ecee] ring-[#ebd0d5] hover:ring-[#d9a8b1]", bar: "bg-[#b5586a]", text: "text-[#6a2432]", dot: "bg-[#b5586a]" }, // rose
  { card: "bg-[#eeeef8] ring-[#d7d8ee] hover:ring-[#b2b4de]", bar: "bg-[#6064a8]", text: "text-[#2d2f6e]", dot: "bg-[#6064a8]" }, // indigo
  { card: "bg-[#f1f3e5] ring-[#dde1bf] hover:ring-[#bfc78a]", bar: "bg-[#7b8735]", text: "text-[#404812]", dot: "bg-[#7b8735]" }, // olive
  { card: "bg-[#ecf0f2] ring-[#d2dce1] hover:ring-[#aabcc6]", bar: "bg-[#5a7484]", text: "text-[#283b46]", dot: "bg-[#5a7484]" }, // steel
] as const;

export type JobTone = (typeof JOB_TONES)[number];

const hashId = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
};

/** Project → palette slot, so projects running at the same time don't share a colour (set from the loaded data). */
let toneSlots = new Map<string, number>();

/**
 * Give every open project its own colour while there are enough to go round:
 * oldest first, each takes its usual colour unless an older open project
 * already has it, then the next free one. Finished or lost projects keep their
 * usual colour. Pure presentation — nothing is stored.
 */
export function assignJobTones(jobs: { id: string; createdAt?: string; status?: string }[]) {
  const n = JOB_TONES.length;
  const open = jobs.filter((j) => j.status !== "completed" && j.status !== "lost").sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id));
  const used = new Set<number>();
  const next = new Map<string, number>();
  for (const j of open) {
    let slot = hashId(j.id) % n;
    for (let k = 0; k < n && used.has(slot) && used.size < n; k++) slot = (slot + 1) % n;
    used.add(slot);
    next.set(j.id, slot);
  }
  toneSlots = next;
}

export function jobTone(jobId: string | undefined): JobTone {
  if (!jobId) return JOB_TONES[0];
  return JOB_TONES[toneSlots.get(jobId) ?? hashId(jobId) % JOB_TONES.length];
}

const AVATAR_TONES = ["bg-[#e9e4dc] text-[#5b4a36]", "bg-[#dfe7ef] text-[#34506b]", "bg-[#e1ece4] text-[#2f5a3f]", "bg-[#ece2ea] text-[#6a3d5f]", "bg-[#efe6d8] text-[#6b5223]", "bg-[#e0e8ea] text-[#2f5560]"];

function avatarTone(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 17 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

/** A person's initials in a soft circle; subcontractors get a dashed ring so they're told apart at a glance. */
export function PersonAvatar({ person, name, size = 24, className }: { person?: Pick<Person, "name" | "kind">; name?: string; size?: number; className?: string }) {
  const n = person?.name ?? name ?? "?";
  const sub = person?.kind === "subcontractor";
  return (
    <span
      title={`${n}${sub ? " (subcontractor)" : ""}`}
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold ring-2 ring-card", avatarTone(n), sub && "border border-dashed border-black/25", className)}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)) }}
    >
      {initials(n)}
    </span>
  );
}

/** Overlapping avatars with a "+N". */
export function PeopleStack({ people, max = 3, size = 24, className }: { people: Pick<Person, "name" | "kind" | "id">[]; max?: number; size?: number; className?: string }) {
  if (!people.length) return null;
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className={cn("flex items-center", className)} aria-label={people.map((p) => p.name).join(", ")}>
      {shown.map((p, i) => (
        <PersonAvatar key={p.id} person={p} size={size} className={i ? "-ml-1" : undefined} />
      ))}
      {rest > 0 ? (
        <span className="-ml-1 grid place-items-center rounded-full bg-surface-3 font-semibold text-muted-foreground ring-2 ring-card" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
          +{rest}
        </span>
      ) : null}
    </span>
  );
}
