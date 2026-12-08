import { Flag, Mail, Phone, Globe, PenLine } from "lucide-react";
import { Badge, type BadgeTone, type BadgeVariant } from "@/components/ui/badge";
import {
  ENQUIRY_STATUS_LABEL,
  JOB_STATUS_LABEL,
  PRIORITY_LABEL,
  SOURCE_LABEL,
} from "@/lib/derive";
import type { EnquirySource, EnquiryStatus, JobStatus, Priority } from "@/lib/types";
import { cn } from "@/lib/utils";

const ENQUIRY_TONE: Record<EnquiryStatus, BadgeTone> = {
  new: "copper",
  awaiting_reply: "amber",
  replied: "blue",
  site_visit: "blue",
  quote_required: "violet",
  quoted: "neutral",
  won: "green",
  lost: "neutral",
};

/** One colour story for project status across Bob: amber in progress, blue booked in, green completed, grey not started. */
export const JOB_TONE: Record<JobStatus, BadgeTone> = {
  quoted: "neutral",
  awaiting_deposit: "pending",
  scheduled: "blue",
  in_progress: "amber",
  snagging: "violet",
  completed: "green",
  lost: "closed",
};

/** The status dot on its own (for controls such as the project status picker). */
export const STATUS_DOT: Record<BadgeTone, string> = {
  neutral: "bg-status-grey",
  copper: "bg-status-orange",
  green: "bg-status-green",
  amber: "bg-status-amber",
  pending: "ring-[1.5px] ring-inset ring-status-amber",
  red: "bg-status-red",
  blue: "bg-status-blue",
  violet: "bg-status-violet",
  closed: "ring-[1.5px] ring-inset ring-status-grey",
};

export function EnquiryStatusBadge({ status, className }: { status: EnquiryStatus; className?: string }) {
  return (
    <Badge tone={ENQUIRY_TONE[status]} className={className}>
      {ENQUIRY_STATUS_LABEL[status]}
    </Badge>
  );
}

export function JobStatusBadge({ status, className, variant }: { status: JobStatus; className?: string; variant?: BadgeVariant }) {
  return (
    <Badge tone={JOB_TONE[status]} variant={variant} className={className}>
      {JOB_STATUS_LABEL[status]}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  if (priority !== "high") return <Badge tone="neutral">{PRIORITY_LABEL[priority]}</Badge>;
  return (
<HighPriority />
  );
}

export function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.3" cy="6.7" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

const SOURCE_ICON = { email: Mail, instagram: InstagramGlyph, phone: Phone, website: Globe, manual: PenLine } as const;

/** Solid, recognisable tiles so the channel reads at a glance. */
const SOURCE_STYLE: Record<EnquirySource, { bg: string; fg: string; chip: string }> = {
  instagram: {
    bg: "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285aeb 90%)",
    fg: "#fff",
    chip: "bg-pink-500/10 text-pink-700 ring-pink-500/25",
  },
  email: { bg: "linear-gradient(160deg, #4f8ff7, #1f5fd6)", fg: "#fff", chip: "bg-sky-500/10 text-sky-700 ring-sky-500/25" },
  phone: { bg: "linear-gradient(160deg, #3fd37e, #17944c)", fg: "#fff", chip: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25" },
  website: { bg: "linear-gradient(160deg, #9b7bff, #5b3fd6)", fg: "#fff", chip: "bg-violet-500/10 text-violet-700 ring-violet-500/25" },
  manual: { bg: "linear-gradient(160deg, #4a4540, #2f2b28)", fg: "#e9e4de", chip: "bg-surface-3 text-muted-foreground ring-line-strong" },
};

/** Restrained channel marks: a neutral tile with the channel's colour on the glyph only. */
const SOURCE_GLYPH: Record<EnquirySource, string> = { instagram: "#c1357f", email: "#3768c9", phone: "#1f8a55", website: "#6a4fc9", manual: "#6e6e73" };

function GmailMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M2 6.5v11A1.5 1.5 0 0 0 3.5 19H6V9.8L2 6.5z" fill="#4285F4" />
      <path d="M18 19h2.5a1.5 1.5 0 0 0 1.5-1.5v-11L18 9.8V19z" fill="#34A853" />
      <path d="M18 5.2v4.6l4-3.3V5.6c0-1.3-1.5-2-2.5-1.2L18 5.2z" fill="#FBBC04" />
      <path d="M6 9.8V5.2l6 4.5 6-4.5v4.6l-6 4.5-6-4.5z" fill="#EA4335" />
      <path d="M2 5.6v.9l4 3.3V5.2l-1.5-.8C3.5 3.6 2 4.3 2 5.6z" fill="#C5221F" />
    </svg>
  );
}

/** Channel mark: a white glyph on the channel's colour, recognisable at a glance. */
export function SourceIcon({ source, provider, className }: { source: EnquirySource; provider?: string; className?: string }) {
  const gmail = source === "email" && provider === "gmail";
  const Icon = SOURCE_ICON[source];
  const label = gmail ? "Gmail" : SOURCE_LABEL[source];
  return (
    <span title={`Came in by ${label}`} style={{ color: SOURCE_GLYPH[source] }} className={cn("relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#f3f1ed] ring-1 ring-inset ring-black/[0.05]", className)}>
      {gmail ? <GmailMark className="relative size-[52%]" /> : <Icon className="relative size-[46%]" aria-hidden />}
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Small labelled pill: logo + channel name. */
export function SourceChip({ source, className }: { source: EnquirySource; className?: string }) {
  const Icon = SOURCE_ICON[source];
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-[13.5px] font-medium ring-1", SOURCE_STYLE[source].chip, className)}>
      <Icon className="size-3.5" aria-hidden />
      {source === "manual" ? "Manual" : SOURCE_LABEL[source]}
    </span>
  );
}

/**
 * One wording and colour for an enquiry's state, used in the inbox list and the
 * detail pane alike. Colour is an extra cue; the words always show.
 */
export function enquiryState(e: { status: EnquiryStatus; draftReply?: string; priority: Priority; followUpDate?: string }, followUpDue: boolean) {
  const waiting = e.status === "new" || e.status === "awaiting_reply";
  const open = e.status !== "won" && e.status !== "lost";
  const main: { label: string; tone: "amber" | "green" | "neutral" } = waiting
    ? e.draftReply
      ? { label: "Draft saved", tone: "green" }
      : { label: "Needs your reply", tone: "amber" }
    : followUpDue
      ? { label: "Follow-up due", tone: "amber" }
      : { label: ENQUIRY_STATUS_LABEL[e.status], tone: e.status === "won" ? "green" : "neutral" };
  return { main, high: open && e.priority === "high" };
}

/** "High priority": a small flag and the word. Red is kept for overdue money. */
export function HighPriority({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-[14.5px] font-medium text-foreground", className)}>
      <Flag className="size-3.5 fill-current text-accent-icon" aria-hidden /> High priority
    </span>
  );
}
