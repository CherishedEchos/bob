"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Flag, Inbox, Plus, RefreshCw, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { pageActionClass } from "@/components/common/bits";
import { toast } from "@/components/ui/toaster";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { useMediaQuery } from "@/lib/use-media";
import { ENQUIRY_SOURCES, ENQUIRY_STATUSES, ENQUIRY_STATUS_LABEL, SOURCE_LABEL, followUpDue, isOpenEnquiry, needsReply, needsWrittenReply, sortEnquiries, wantsCallback } from "@/lib/derive";
import type { Enquiry, EnquirySource, EnquiryStatus } from "@/lib/types";
import { cn, timeAgo } from "@/lib/utils";
import { EmptyState, StatusText } from "@/components/common/bits";
import { enquiryState } from "@/components/common/status";
import { EnquiryDetail } from "@/components/enquiries/enquiry-sheet";
import { Input, NativeSelect } from "@/components/ui/input";

/**
 * Enquiries as a familiar email inbox: three folders (Inbox, In progress,
 * All), a search box, and the less-used filters behind one Filters menu.
 * Rows show who, what, status and when — nothing else.
 */
type Tab = "inbox" | "progress" | "all";
type Stage = "any" | "visit" | "quote" | "sent" | "follow";

/** Replied, not quoting, but a follow-up date is set. */
const needsFollowUp = (e: Enquiry) => !needsReply(e) && isOpenEnquiry(e) && e.status !== "site_visit" && e.status !== "quote_required" && e.status !== "quoted" && (followUpDue(e) || !!e.followUpDate);

const TABS: { value: Tab; label: string; test: (e: Enquiry) => boolean }[] = [
  // Waiting for your reply.
  { value: "inbox", label: "Inbox", test: needsReply },
  // Replied and still open: site visit, to quote, quote sent, following up.
  { value: "progress", label: "In progress", test: (e) => !needsReply(e) && isOpenEnquiry(e) },
  { value: "all", label: "All", test: () => true },
];
const STAGES: { value: Exclude<Stage, "any">; label: string; test: (e: Enquiry) => boolean }[] = [
  { value: "visit", label: "Site visit", test: (e) => e.status === "site_visit" },
  { value: "quote", label: "To quote", test: (e) => e.status === "quote_required" },
  { value: "sent", label: "Quote sent", test: (e) => e.status === "quoted" },
  { value: "follow", label: "Follow up", test: needsFollowUp },
];
/** Older links (?tab=reply, ?tab=quote …) still land in the right place. */
function fromParam(t: string | null): { tab: Tab; stage: Stage } {
  if (t === "inbox" || t === "reply") return { tab: "inbox", stage: "any" };
  if (t === "progress") return { tab: "progress", stage: "any" };
  if (t === "all") return { tab: "all", stage: "any" };
  if (t === "visit" || t === "quote" || t === "sent" || t === "follow") return { tab: "progress", stage: t };
  return { tab: "inbox", stage: "any" };
}

function EnquiriesInner() {
  const { data, actions, can } = useStore();
  const ui = useUI();
  const params = useSearchParams();
  // Side-by-side inbox only where there is room for both a readable list and a readable message.
  const desktop = useMediaQuery("(min-width: 1280px)");
  const [syncing, setSyncing] = React.useState(false);
  const inbox = data.connections.find((c) => c.kind === "email" && (c.status === "connected" || c.status === "demo"));
  const initial = fromParam(params.get("tab"));
  const [tab, setTab] = React.useState<Tab>(initial.tab);
  const [stage, setStage] = React.useState<Stage>(initial.stage);
  const [source, setSource] = React.useState<EnquirySource | "any">("any");
  const [status, setStatus] = React.useState<EnquiryStatus | "any">("any");
  const [highOnly, setHighOnly] = React.useState(false);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<string | null>(params.get("open"));
  const activeFilters = (source !== "any" ? 1 : 0) + (status !== "any" ? 1 : 0) + (stage !== "any" ? 1 : 0) + (highOnly ? 1 : 0);
  const filtersRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!filtersOpen) return;
    const away = (ev: PointerEvent) => !filtersRef.current?.contains(ev.target as Node) && setFiltersOpen(false);
    const esc = (ev: KeyboardEvent) => ev.key === "Escape" && setFiltersOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [filtersOpen]);

  const test = TABS.find((t) => t.value === tab)!.test;
  const stageTest = STAGES.find((x) => x.value === stage)?.test;
  const q = query.trim().toLowerCase();
  const list = sortEnquiries(
    data.enquiries.filter(
      (e) =>
        test(e) &&
        (!stageTest || stageTest(e)) &&
        (source === "any" || e.source === source) &&
        (status === "any" || e.status === status) &&
        (!highOnly || e.priority === "high") &&
        (!q || [e.customerName, e.title, e.location, e.description, e.email ?? ""].some((x) => x.toLowerCase().includes(q))),
    ),
  );
  const waiting = data.enquiries.filter(needsReply).length;
  const toDraft = data.enquiries.filter(needsWrittenReply).length;
  const caughtUp = tab === "inbox" && !activeFilters && !q;
  // Desktop shows the selected enquiry beside the list (the first one by default).
  // The open enquiry stays open even if a change (e.g. replied) moves it out of this folder.
  const current = desktop ? (list.find((e) => e.id === selected) ?? data.enquiries.find((e) => e.id === selected) ?? list[0]) : undefined;
  // Pin the one shown by default, so sending its reply keeps it on screen (with its
  // "sent" state) instead of jumping to the next enquiry in the folder.
  React.useEffect(() => {
    if (desktop && !selected && current) setSelected(current.id);
  }, [desktop, selected, current]);

  // Phones: the enquiry opens as its own full screen over the inbox (which stays put
  // underneath, so the folder and scroll position are kept). It's a real history
  // entry, so the phone's back gesture returns to the inbox too.
  const mobileId = !desktop ? params.get("open") : null;
  const pushed = React.useRef(false);
  const open = (e: Enquiry) => {
    // Opening from the inbox shows the customer's message first (not the reply box).
    ui.setEnquiryFocus(null);
    if (desktop) return setSelected(e.id);
    pushed.current = true;
    window.history.pushState(null, "", `/enquiries?tab=${tab}&open=${e.id}`);
  };
  const closeMobile = () => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
    } else window.history.replaceState(null, "", `/enquiries?tab=${tab}`);
  };
  const clear = () => {
    setStatus("any");
    setSource("any");
    setStage("any");
    setHighOnly(false);
  };

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="t-page">Enquiries</h1>
          <p className="t-meta mt-0.5">{waiting ? `${waiting} waiting for your reply` : "Nobody is waiting for a reply"}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {inbox && can("enquiries.write") ? (
            <button
              type="button"
              aria-label={inbox.status === "demo" ? "Check demo inbox" : "Check inbox"}
              title={inbox.status === "demo" ? "Check demo inbox" : "Check inbox"}
              className="grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-3 hover:text-foreground disabled:opacity-45 lg:size-9"
              disabled={syncing}
              onClick={async () => {
                setSyncing(true);
                const r = await actions.syncInbox();
                setSyncing(false);
                if (!r.ok) return toast(Object.values(r.errors)[0] ?? "Couldn't check the inbox", "error");
                const n = r.value.created.length;
                toast(`${n ? `${n} new enquir${n === 1 ? "y" : "ies"} imported` : "No new enquiries"}${r.value.flagged.length ? ` · ${r.value.flagged.length} flagged as suspicious` : ""}`);
              }}
            >
              <RefreshCw strokeWidth={1.8} className={cn("size-[18px]", syncing && "animate-spin")} />
            </button>
          ) : null}
          {can("enquiries.write") ? (
            <button type="button" onClick={() => ui.openForm({ form: "enquiry" })} className={pageActionClass}>
              <span className="hidden sm:inline">New enquiry</span>
              <span className="sm:hidden">New</span>
              <Plus aria-hidden strokeWidth={2} className="-mr-0.5 opacity-70" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="xl:grid xl:grid-cols-[minmax(340px,420px)_minmax(0,1fr)] xl:items-start xl:gap-6 2xl:grid-cols-[420px_minmax(0,1000px)]">
        <div className="min-w-0">
          {/* Folders: a simple segmented switch, like an email app */}
          <div role="tablist" aria-label="Enquiry folders" className="mb-3 grid grid-cols-3 rounded-lg bg-surface-3 p-1">
            {TABS.map((t) => {
              const count = data.enquiries.filter(t.test).length;
              const active = tab === t.value;
              return (
                <button
                  key={t.value}
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTab(t.value);
                    if (t.value === "inbox") setStage("any");
                    setSelected(null);
                  }}
                  className={cn(
                    "flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[14.5px] font-medium transition-colors xl:h-9 xl:text-[14px]",
                    active ? "bg-card text-heading shadow-[0_1px_2px_rgb(17_17_17/0.08)]" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  {t.value !== "all" ? <span className={cn("tabular text-[13px]", t.value === "inbox" && count ? "font-semibold text-copper-700" : "font-normal text-subtle")}>{count}</span> : null}
                </button>
              );
            })}
          </div>

          {/* Search, with the detailed filters behind one menu */}
          <div className="mb-3 flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search strokeWidth={1.8} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search enquiries" aria-label="Search enquiries" className="h-11 pl-9 xl:h-10" />
            </div>
            <div ref={filtersRef} className="relative">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={filtersOpen}
                aria-label={`Filters${activeFilters ? ` (${activeFilters} on)` : ""}`}
                onClick={() => setFiltersOpen((o) => !o)}
                className={cn("flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-[14.5px] font-medium ring-1 ring-inset transition-colors xl:h-10", filtersOpen || activeFilters ? "bg-selected text-heading ring-copper-500/50" : "bg-card text-muted-foreground ring-line-strong hover:text-foreground")}
              >
                <SlidersHorizontal className="size-4" strokeWidth={1.8} />
                <span className="hidden sm:inline">Filters</span>
                {activeFilters ? <span className="tabular text-[13.5px] text-accent-fg">{activeFilters}</span> : null}
              </button>
              {filtersOpen ? (
                <div role="dialog" aria-label="Filters" className="absolute right-0 top-full z-30 mt-2 w-[min(320px,calc(100vw-2rem))] rounded-lg bg-popover p-4 shadow-[var(--shadow-lg)] ring-1 ring-line-strong">
                  {tab !== "inbox" ? (
                    <fieldset>
                      <legend className="mb-1.5 text-[13.5px] font-medium text-muted-foreground">Stage</legend>
                      <div className="flex flex-wrap gap-1.5">
                        {([{ value: "any", label: "Any" }, ...STAGES] as { value: Stage; label: string }[]).map((x) => (
                          <button
                            key={x.value}
                            type="button"
                            aria-pressed={stage === x.value}
                            onClick={() => setStage(x.value)}
                            className={cn("h-9 rounded-md px-2.5 text-[14px] font-medium ring-1 ring-inset", stage === x.value ? "bg-selected text-heading ring-copper-500/50" : "bg-card text-muted-foreground ring-line-strong hover:text-foreground")}
                          >
                            {x.label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  ) : null}
                  <div className={cn("grid grid-cols-2 gap-2", tab !== "inbox" && "mt-3")}>
                    <NativeSelect aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as EnquiryStatus | "any")}>
                      <option value="any">Any status</option>
                      {ENQUIRY_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {ENQUIRY_STATUS_LABEL[st]}
                        </option>
                      ))}
                    </NativeSelect>
                    <NativeSelect aria-label="Source" value={source} onChange={(e) => setSource(e.target.value as EnquirySource | "any")}>
                      <option value="any">Any source</option>
                      {ENQUIRY_SOURCES.map((src) => (
                        <option key={src} value={src}>
                          {SOURCE_LABEL[src]}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-[14.5px]">
                    <input type="checkbox" checked={highOnly} onChange={(e) => setHighOnly(e.target.checked)} className="size-4 accent-[var(--color-accent)]" /> High priority only
                  </label>
                  {activeFilters ? (
                    <button type="button" className="mt-3 h-9 text-[14.5px] font-medium text-copper-700" onClick={clear}>
                      Clear filters
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {tab === "inbox" && toDraft > 0 && can("enquiries.write") ? (
            <Link href="/replies" className="mb-3 flex min-h-11 items-center justify-between gap-3 rounded-lg px-1 text-[14.5px] font-medium text-muted-foreground transition-colors hover:text-heading">
              <span className="flex items-center gap-2">
                <Sparkles className="size-4 text-copper-500" aria-hidden /> Let Bob draft {toDraft} {toDraft === 1 ? "reply" : "replies"} at once
              </span>
              <ChevronRight className="size-4 text-subtle" aria-hidden />
            </Link>
          ) : null}

          {list.length ? (
            <ul className="panel divide-y divide-line overflow-hidden" aria-label={`${TABS.find((t) => t.value === tab)!.label}: ${list.length} ${list.length === 1 ? "enquiry" : "enquiries"}`}>
              {list.map((e) => (
                <InboxRow key={e.id} e={e} tab={tab} selected={current?.id === e.id} onOpen={() => open(e)} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={Inbox} title={caughtUp ? "You're all caught up" : "Nothing here"} body={caughtUp ? "Nobody is waiting for a reply." : "No enquiries match."} />
          )}
        </div>

        {desktop ? (
          <aside aria-label="Selected enquiry" className="panel sticky top-0 hidden h-[calc(100dvh-8.5rem)] min-h-[560px] flex-col overflow-hidden xl:flex">
            {current ? (
              <EnquiryDetail key={current.id} id={current.id} inline />
            ) : (
              <div className="grid flex-1 place-items-center p-8 text-center text-[15px] text-muted-foreground">Select an enquiry to read it here.</div>
            )}
          </aside>
        ) : null}
      </div>

      {mobileId && data.enquiries.some((x) => x.id === mobileId) ? (
        <div role="dialog" aria-modal="true" aria-label="Enquiry" className="absolute inset-0 z-40 flex flex-col bg-card xl:hidden">
          <EnquiryDetail id={mobileId} onBack={closeMobile} backLabel="Back to inbox" />
        </div>
      ) : null}
    </>
  );
}

/**
 * One line of the inbox, like an email list: who (bold while it's waiting for
 * you), when, what it's about, a one-line preview, and — outside the Inbox — the
 * status. High priority shows as a small flag.
 */
function InboxRow({ e, tab, selected, onOpen }: { e: Enquiry; tab: Tab; selected: boolean; onOpen: () => void }) {
  const preview = e.messages.filter((m) => m.direction === "inbound").at(-1)?.body ?? e.description;
  const waiting = needsReply(e);
  const callback = wantsCallback(e);
  const state = enquiryState(e, !waiting && followUpDue(e));
  const drafted = waiting && !!e.draftReply;
  const label = callback && waiting ? "Call back requested" : tab === "inbox" ? (drafted ? "Draft saved" : null) : state.main.label;
  return (
    <li className="row-open relative flex items-start gap-3 px-4 py-3.5" data-selected={selected || undefined}>
      <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", waiting ? "bg-copper-500" : "bg-transparent")} />
      <button type="button" onClick={onOpen} aria-current={selected || undefined} className="row-target min-w-0 flex-1 text-left after:absolute after:inset-0 after:content-['']">
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn("truncate text-[15.5px]", waiting ? "font-semibold text-heading" : "font-medium text-foreground")}>
            {e.customerName}
            {waiting ? <span className="sr-only"> (waiting for your reply)</span> : null}
          </span>
          <span className={cn("shrink-0 text-[13.5px] tabular", waiting ? "font-medium text-heading" : "text-muted-foreground")}>{timeAgo(e.receivedAt)}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-1.5">
          {state.high ? <Flag aria-label="High priority" className="size-3.5 shrink-0 fill-current text-accent-icon" /> : null}
          <span className={cn("truncate text-[15px]", waiting ? "text-foreground" : "text-foreground/85")}>{e.title}</span>
        </span>
        <span className="mt-0.5 line-clamp-1 text-[14.5px] text-muted-foreground">{preview}</span>
        {label ? (
          <span className="mt-1.5 flex">
            <StatusText tone={callback && waiting ? "amber" : drafted && tab === "inbox" ? "green" : state.main.tone}>{label}</StatusText>
          </span>
        ) : null}
      </button>
    </li>
  );
}

export default function EnquiriesPage() {
  return (
    <React.Suspense>
      <EnquiriesInner />
    </React.Suspense>
  );
}
