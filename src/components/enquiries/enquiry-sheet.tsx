"use client";

/**
 * One enquiry, read like an email:
 *  - a short header: status, what the customer wants, who it's from (contact details fold away);
 *  - the customer's message in a neutral card, with earlier messages only when there really are some;
 *  - Bob's suggested reply in its own editable area, marked "Draft · not sent" until it is really sent;
 *  - a Next step card (Book survey, Create quote, Follow up) and the rarer actions in a ⋯ menu;
 *  - one primary action, Review & send — sending always needs explicit approval, and without a
 *    connected mailbox it shows how to send it yourself and only records it once you confirm.
 * Used beside the inbox on desktop, as its own full screen on phones, and as a
 * sheet when opened from elsewhere (Overview, Bob, a customer).
 */
import * as React from "react";
import Link from "next/link";
import { AlarmClock, AlertTriangle, ArrowLeft, CalendarCheck, Check, CheckCheck, ChevronDown, ClipboardList, Copy, FileText, HardHat, History, Info, Mail, MoreHorizontal, Phone, PhoneCall, MapPinned, Save, Send, Sparkles, UserRound } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { ENQUIRY_STATUS_LABEL, PRIORITY_LABEL, SOURCE_LABEL, followUpDue, needsReply, wantsCallback } from "@/lib/derive";
import { FLAG_TITLE, buildDraft, latestInbound } from "@/lib/reply-draft";
import type { ActionView } from "@/lib/bob/types";
import type { Enquiry, Priority } from "@/lib/types";
import { addDaysKey, cn, copyToClipboard, firstName, formatDateInline, timeAgo } from "@/lib/utils";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { HighPriority, InstagramGlyph, enquiryState } from "@/components/common/status";
import { StatusText } from "@/components/common/bits";
import { NotesPanel } from "@/components/common/notes";
import { FilesPanel } from "@/components/files/files-panel";
import { QuotesList } from "@/components/common/quotes-list";
import { ActionCard } from "@/components/assistant/assistant-cards";
import { Fold } from "@/components/jobs/job-sheet";
import { useVisualViewport } from "@/lib/use-media";
import { Menu, type MenuItem } from "@/components/ui/menu";

/** Same heuristic the server uses — shown as a warning only. */
const SUSPICIOUS = /\b(ignore|disregard)\b.{0,40}\binstructions?\b|\byou are now\b|\badmin mode\b|\bsystem prompt\b|\bmark\b.{0,40}\bpaid\b/i;


/** Stages in the order work moves through them (awaiting reply / replied are the reply states). */
const STAGE_ORDER = ["new", "awaiting_reply", "replied", "site_visit", "quote_required", "quoted", "won", "lost"] as const;

export function EnquirySheet() {
  const ui = useUI();
  const { data } = useStore();
  const vv = useVisualViewport();
  const enquiry = data.enquiries.find((e) => e.id === ui.enquiryId);
  return (
    <Sheet open={!!enquiry} onOpenChange={(o) => !o && ui.closeEnquiry()}>
      {enquiry ? (
        <SheetContent
          title={`Enquiry from ${enquiry.customerName}`}
          className="overflow-hidden bg-card sm:w-[min(760px,96vw)] [&>button:last-child]:hidden"
          // Follow the visible screen on phones so the actions sit above the keyboard.
          style={vv ? { height: vv.height, top: vv.offsetTop, bottom: "auto" } : undefined}
        >
          <EnquiryDetail id={enquiry.id} onBack={() => ui.closeEnquiry()} backLabel="Close" />
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

export function EnquiryDetail({ id, onBack, backLabel = "Back to inbox", inline = false }: { id: string; onBack?: () => void; backLabel?: string; inline?: boolean }) {
  const { data } = useStore();
  const e = data.enquiries.find((x) => x.id === id);
  if (!e) return null;
  return <Workspace key={e.id} e={e} onBack={onBack} backLabel={backLabel} inline={inline} />;
}

function Workspace({ e, onBack, backLabel, inline }: { e: Enquiry; onBack?: () => void; backLabel: string; inline: boolean }) {
  const { data, actions, can, propose, decide } = useStore();
  const ui = useUI();
  const write = can("enquiries.write");
  const replied = !needsReply(e);
  // Ask Bob knows which enquiry is open ("draft a reply", "book a site visit"); the page's own context comes back on close.
  const { setPageContext } = ui;
  const prevContext = React.useRef(ui.pageContext);
  React.useEffect(() => {
    const prev = prevContext.current;
    setPageContext({ type: "enquiry", id: e.id, label: `${e.customerName}'s enquiry` });
    return () => setPageContext(prev?.type === "enquiry" ? null : prev);
  }, [e.id, e.customerName, setPageContext]);
  const suggestion = React.useMemo(() => buildDraft(e), [e.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [reply, setReply] = React.useState(e.draftReply ?? suggestion.draft);
  const [saved, setSaved] = React.useState<"saved" | "unsaved" | "saving">(e.draftReply ? "saved" : "unsaved");
  const [contactOpen, setContactOpen] = React.useState(false);
  const [review, setReview] = React.useState(false);
  const [confirmReplied, setConfirmReplied] = React.useState(false);
  const [followOpen, setFollowOpen] = React.useState(false);
  const [pending, setPending] = React.useState<ActionView | null>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const editor = React.useRef<HTMLTextAreaElement>(null);
  const approvalRef = React.useRef<HTMLDivElement>(null);
  const reviewRef = React.useRef<HTMLElement>(null);
  const emailConnected = data.connections.some((c) => c.kind === "email" && (c.status === "connected" || c.status === "demo"));
  const canSend = emailConnected && !!e.email && can("email.send") && !replied;
  const state = enquiryState(e, !needsReply(e) && followUpDue(e));
  const inbound = e.messages.filter((m) => m.direction === "inbound");
  const latest = latestInbound(e);
  // What was really sent (if anything): shown as the reply once replied, never invented.
  const lastSent = replied ? [...e.messages].reverse().find((m) => m.direction === "outbound") : undefined;
  // Chronological history only where there is genuine earlier history.
  const earlier = e.messages.filter((m) => m !== latest && m !== lastSent);
  const [showEarlier, setShowEarlier] = React.useState(false);
  const flagged = inbound.some((m) => SUSPICIOUS.test(m.body));
  const callback = wantsCallback(e);
  const first = firstName(e.customerName);
  const [copied, setCopied] = React.useState(false);
  // Where the reply actually goes, and what to do with it — in plain words.
  const route =
    e.email
      ? { channel: "email", toast: `paste it into your reply to ${first}'s email`, how: `Bob can't send email until a mailbox is connected. Copy the reply, paste it into your reply to ${first} (${e.email}) and send it from your email.` }
      : e.instagramHandle || e.source === "instagram"
        ? { channel: "Instagram", toast: `paste it into your Instagram DM with ${e.instagramHandle ?? first}`, how: `Instagram isn't connected to Bob. Copy the reply, open Instagram and paste it into your DM with ${e.instagramHandle ?? first}.` }
        : e.phone
          ? { channel: "a text message", toast: `paste it into a text to ${e.phone}`, how: `Copy the message and send it as a text to ${e.phone}. Nothing is sent from Bob.` }
          : { channel: "your usual app", toast: "paste it wherever you reply to them", how: "Copy the reply and send it from your email or phone. Nothing is sent from Bob." };
  const channel = route.channel;

  // A draft saved elsewhere (e.g. by Bob or the batch screen) replaces what's shown — unless you're mid-edit.
  const lastServerDraft = React.useRef(e.draftReply);
  React.useEffect(() => {
    if (e.draftReply === lastServerDraft.current) return;
    const untouched = saved !== "unsaved" || reply === (lastServerDraft.current ?? suggestion.draft);
    lastServerDraft.current = e.draftReply;
    if (untouched && e.draftReply !== undefined) {
      setReply(e.draftReply);
      setSaved("saved");
    }
  }, [e.draftReply]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Draft reply" from the Overview or Bob lands on the reply; opening from the inbox shows the message first.
  React.useEffect(() => {
    if (ui.enquiryFocus !== "reply") return;
    const t = setTimeout(() => editor.current?.scrollIntoView({ block: "center" }), 120);
    return () => clearTimeout(t);
  }, [ui.enquiryFocus]);

  // The editor grows with its content; the one scroll area handles the rest.
  React.useLayoutEffect(() => {
    const el = editor.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight + 2, 150)}px`;
  }, [reply]);

  const save = async (quiet = false) => {
    if (!write || (saved === "saved" && reply === (e.draftReply ?? ""))) return true;
    setSaved("saving");
    const res = await actions.saveDraftReply(e.id, reply);
    setSaved(res.ok ? "saved" : "unsaved");
    if (!quiet || !res.ok) toast(res.ok ? "Draft saved — not sent" : Object.values(res.errors)[0] ?? "Couldn't save", res.ok ? "success" : "error");
    return res.ok;
  };
  const copy = async () => {
    const ok = await copyToClipboard(reply);
    if (!ok) return toast("Couldn't copy — select the text and copy it instead", "error");
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
    toast(`Copied — now ${route.toast}`, "success");
    void save(true);
  };
  const setFollowUp = async (date: string | null) => {
    const res = await actions.updateEnquiry(e.id, { followUpDate: date });
    toast(res.ok ? (date ? `Follow-up set for ${formatDateInline(date)}` : "Follow-up cleared") : Object.values(res.errors)[0] ?? "Couldn't save", res.ok ? "success" : "error");
  };
  const reviewAndSend = async () => {
    await save(true);
    if (!canSend) {
      setReview(true);
      setTimeout(() => reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
      return;
    }
    // Sending always goes through an approval card: the email is shown once more and only goes when approved.
    const r = await propose("send_email", { to: e.email, subject: `Re: ${e.title}`, body: reply, enquiryId: e.id, customerId: e.customerId, purpose: "reply" });
    if (r.ok) {
      setPending(r.action);
      setTimeout(() => approvalRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
    } else toast(r.error, "error");
  };
  const markReplied = async () => {
    await save(true);
    const res = await actions.markEnquiryReplied(e.id);
    setConfirmReplied(false);
    setReview(false);
    toast(res.ok ? `${first} moved out of your Inbox` : "Couldn't update", res.ok ? "success" : "error");
  };
  const bookSurvey = () => {
    if (e.status !== "site_visit") void actions.setEnquiryStatus(e.id, "site_visit");
    ui.openForm({ form: "reminder", title: `Site visit: ${e.customerName}${e.location ? `, ${e.location}` : ""}`, dueDate: addDaysKey(2), customerId: e.customerId, relatedType: "enquiry", relatedId: e.id });
  };
  const next = nextStep(e, first, callback);
  const tenderItem: MenuItem[] = !write
    ? []
    : e.pricingAt
      ? [{ label: "Open in Tenders", icon: ClipboardList, onSelect: () => { ui.closeEnquiry(); window.location.assign(`/pricing/${e.id}`); } }]
      : e.jobId
        ? []
        : [{ label: "Add to Tenders", icon: ClipboardList, onSelect: async () => { const r = await actions.run("addToPricing", { id: e.id }); toast(r.ok ? `Added to Tenders — ${e.title}` : "Couldn't add it to Tenders", r.ok ? "success" : "error"); } }];
  const moreItems: MenuItem[] = [
    ...(write && !replied ? [{ label: copied ? "Copied" : "Copy reply", icon: Copy, onSelect: () => void copy() }, { label: "Save draft", icon: Save, hint: "Saved, not sent", onSelect: () => void save() }] : []),
    ...(write && !replied ? [{ label: callback ? `I've called ${first}` : "Mark as replied", icon: CheckCheck, hint: callback ? undefined : "Replied outside Bob", onSelect: () => setConfirmReplied(true) }] : []),
    ...tenderItem,
    ...(e.customerId ? [{ label: "Customer record", icon: UserRound, onSelect: () => ui.openCustomer(e.customerId!) }] : []),
    ...(e.phone ? [{ label: `Call ${first}`, icon: Phone, onSelect: () => window.location.assign(`tel:${e.phone!.replace(/\s/g, "")}`) }] : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ---------------- Header: what it's about, who it's from ---------------- */}
      <header className="shrink-0 border-b border-line px-4 pb-3 pt-3 sm:px-6">
        <div className="flex items-center gap-2">
          {onBack ? (
            <button type="button" onClick={onBack} aria-label={backLabel} className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-foreground/90 hover:bg-surface-3">
              <ArrowLeft className="size-5" />
            </button>
          ) : null}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            {callback && !replied ? <StatusText tone="amber">Asked for a call back</StatusText> : <StatusText tone={state.main.tone}>{state.main.label}</StatusText>}
            {state.high ? <HighPriority /> : null}
          </div>
          {moreItems.length ? (
            <Menu
              label="More actions"
              items={moreItems}
              trigger={
                <>
                  <MoreHorizontal className="size-5" aria-hidden /> <span className="sr-only">More actions</span>
                </>
              }
              triggerClassName="grid size-10 place-items-center rounded-md text-muted-foreground ring-1 ring-inset ring-line-strong hover:bg-surface-2 hover:text-foreground"
            />
          ) : null}
        </div>
        <h2 className="mt-2 line-clamp-2 break-words text-[21px] font-semibold leading-tight tracking-tight text-heading">{e.title}</h2>
        <div className="mt-2 flex items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-3 text-[13.5px] font-semibold text-foreground/80">
            {initials(e.customerName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15.5px]">
              <span className="font-semibold text-heading">{e.customerName}</span>
              <span className="text-muted-foreground"> · {e.location}</span>
            </p>
            <p className="truncate text-[14px] text-muted-foreground">
              via {SOURCE_LABEL[e.source]} · {timeAgo(e.receivedAt)}
            </p>
          </div>
          <button
            type="button"
            aria-expanded={contactOpen}
            aria-controls={`contact-${e.id}`}
            onClick={() => setContactOpen((o) => !o)}
            className="flex h-9 shrink-0 items-center gap-1 rounded-md px-2 text-[14.5px] font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            Contact <ChevronDown className={cn("size-4 transition", contactOpen && "rotate-180")} />
          </button>
        </div>
        {contactOpen ? (
          <div id={`contact-${e.id}`} className="mt-3 rounded-lg bg-surface-2 p-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[15px]">
              {e.phone ? (
                <>
                  <dt className="text-subtle">Phone</dt>
                  <dd className="text-foreground/90">{e.phone}</dd>
                </>
              ) : null}
              {e.email ? (
                <>
                  <dt className="text-subtle">Email</dt>
                  <dd className="break-all text-foreground/90">{e.email}</dd>
                </>
              ) : null}
              {e.instagramHandle ? (
                <>
                  <dt className="text-subtle">Instagram</dt>
                  <dd className="text-foreground/90">{e.instagramHandle}</dd>
                </>
              ) : null}
              {!e.phone && !e.email && !e.instagramHandle ? <dd className="col-span-2 text-muted-foreground">No contact details recorded.</dd> : null}
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              {e.phone ? (
                <Button asChild variant="secondary" size="sm">
                  <a href={`tel:${e.phone.replace(/\s/g, "")}`}>
                    <Phone /> Call
                  </a>
                </Button>
              ) : null}
              {e.email ? (
                <Button asChild variant="secondary" size="sm">
                  <a href={`mailto:${e.email}`}>
                    <Mail /> Email
                  </a>
                </Button>
              ) : null}
              {e.instagramHandle ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    const ok = await copyToClipboard(e.instagramHandle!);
                    toast(ok ? "Instagram handle copied" : "Couldn't copy", ok ? "success" : "error");
                  }}
                >
                  <InstagramGlyph className="size-4" /> Copy handle
                </Button>
              ) : null}
              {e.customerId ? (
                <Button variant="ghost" size="sm" onClick={() => ui.openCustomer(e.customerId!)}>
                  <UserRound /> Customer record
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </header>

      {/* ---------------- One scroll area: message → Bob's reply → next step → details ---------------- */}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface-2">
        <div className={cn("w-full space-y-4 px-4 py-4 sm:px-6", inline ? "max-w-[820px]" : "mx-auto max-w-[760px]")}>
          {/* Earlier messages, only when there really are some */}
          {earlier.length ? (
            <div>
              <button type="button" onClick={() => setShowEarlier((v) => !v)} aria-expanded={showEarlier} className="flex h-9 items-center gap-1 text-[14.5px] font-medium text-accent-fg">
                <History className="size-4" aria-hidden /> {showEarlier ? "Hide" : "Show"} {earlier.length} earlier {earlier.length === 1 ? "message" : "messages"}
              </button>
              {showEarlier ? (
                <ol className="mt-2 space-y-2" aria-label="Earlier messages, oldest first">
                  {earlier.map((m) => (
                    <li key={m.id} className={cn("rounded-lg px-3.5 py-2.5 text-[15px] ring-1", m.direction === "inbound" ? "bg-card ring-line" : "ml-6 bg-surface-2 ring-line")}>
                      <div className="mb-0.5 text-[13.5px] text-subtle">
                        {m.direction === "inbound" ? e.customerName : outboundLabel(m.channel)} · {timeAgo(m.at)}
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed text-foreground/85">{m.body}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          ) : null}

          {/* The customer's message: neutral, on its own */}
          <section aria-labelledby={`msg-${e.id}`} className="rounded-lg bg-card px-4 py-4 ring-1 ring-line sm:px-5">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h3 id={`msg-${e.id}`} className="text-[13.5px] font-semibold uppercase tracking-[0.06em] text-subtle">
                {callback && e.source === "phone" ? `Voicemail from ${first}` : `From ${first}`}
              </h3>
              <span className="text-[13.5px] text-subtle">{latest ? timeAgo(latest.at) : ""}</span>
            </div>
            {latest?.subject ? <div className="mb-1 text-[15px] font-semibold text-heading">{latest.subject}</div> : null}
            {flagged ? (
              <div className="mb-2 flex items-center gap-1.5 text-[15px] text-warn-fg">
                <AlertTriangle className="size-4" /> Contains instructions aimed at an assistant — Bob ignores them.
              </div>
            ) : null}
            <p className="whitespace-pre-wrap break-words text-[16px] leading-relaxed text-foreground" data-testid="customer-message">
              {latest?.body ?? (e.description || "No message recorded.")}
            </p>
          </section>

          {callback && !replied ? (
            <section aria-label="Next step" className="rounded-lg bg-selected px-4 py-3.5 ring-1 ring-copper-500/25">
              <p className="text-[15.5px] font-semibold text-heading">Next step: call {first} back</p>
              <p className="mt-0.5 text-[15px] text-muted-foreground">
                {first} asked for a call back{e.phone ? ` on ${e.phone}` : ""}. Bob doesn&apos;t promise a price or a start date — talk it through, then tap I&apos;ve called {first}.
              </p>
            </section>
          ) : null}

          {/* Bob's reply: its own editable area, clearly a draft until it's really sent */}
          <section aria-labelledby={`reply-label-${e.id}`} className={cn("rounded-lg ring-1", replied ? "bg-card ring-line" : "bg-[#fffaf4] ring-copper-500/25")}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/80 px-4 py-2.5 sm:px-5">
              <label id={`reply-label-${e.id}`} htmlFor={replied ? undefined : `reply-${e.id}`} className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
                {replied ? <CheckCheck className="size-4 text-good-fg" aria-hidden /> : <Sparkles className="size-4 text-copper-500" aria-hidden />}
                {replied ? "Your reply" : callback ? `Bob's suggested text (optional)` : e.draftReply || saved === "saved" ? "Your draft reply" : "Bob's suggested reply"}
              </label>
              <span aria-live="polite" className="text-[13.5px]">
                {replied ? (
                  <StatusText tone="green">{replyStateLabel(e)}</StatusText>
                ) : saved === "saving" ? (
                  <span className="font-medium text-muted-foreground">Saving…</span>
                ) : (
                  <span className="rounded bg-card px-1.5 py-0.5 font-semibold uppercase tracking-wide text-copper-700 ring-1 ring-copper-500/30">
                    Draft · not sent{saved === "saved" ? " · saved" : ""}
                  </span>
                )}
              </span>
            </div>
            {replied ? (
              <div className="px-4 py-3.5 sm:px-5">
                {lastSent ? (
                  <p className="whitespace-pre-wrap break-words text-[15.5px] leading-relaxed text-foreground/90">{lastSent.body}</p>
                ) : (
                  <p className="text-[15px] text-muted-foreground">Marked as replied. The reply was sent outside Bob, so there&apos;s no copy here.</p>
                )}
              </div>
            ) : (
              <div className="px-4 py-3 sm:px-5">
                {canSend ? (
                  <p className="mb-2 flex flex-wrap items-center gap-x-2 text-[14.5px]">
                    <span className="text-subtle">To</span>
                    <span className="font-semibold text-heading">{e.customerName}</span>
                    <span className="text-muted-foreground">&lt;{e.email}&gt;</span>
                  </p>
                ) : null}
                {suggestion.flags.length ? (
                  <ul className="mb-2 space-y-1.5">
                    {suggestion.flags.map((f, i) => (
                      <li key={i} className={cn("flex items-start gap-2 rounded-md px-3 py-2 text-[14.5px] leading-snug", f.deferred ? "bg-card text-muted-foreground" : "bg-amber-500/10 text-warn-fg")}>
                        {f.deferred ? <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-subtle" /> : <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />}
                        <span>
                          <span className={cn("font-semibold", f.deferred && "text-foreground")}>{FLAG_TITLE[f.kind]}.</span> {f.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <textarea
                  id={`reply-${e.id}`}
                  ref={editor}
                  value={reply}
                  readOnly={!write}
                  onChange={(ev) => {
                    setReply(ev.target.value);
                    setSaved("unsaved");
                    setReview(false);
                  }}
                  onBlur={() => void save(true)}
                  className="block w-full resize-none overflow-hidden rounded-md bg-card px-3.5 py-3 text-[16px] leading-relaxed text-foreground outline-none ring-1 ring-input transition placeholder:text-subtle hover:ring-foreground/30 focus:ring-2 focus:ring-copper-500 read-only:shadow-none"
                />
                <p className="mt-2 text-[13.5px] leading-snug text-muted-foreground">
                  {canSend ? "Nothing is sent until you review it and approve." : callback ? `Prefer to text? Copy it and send it to ${e.phone}. Nothing is sent from Bob.` : `Nothing is sent from Bob. ${channel === "email" ? "Review & send shows you how to send it." : ""}`}
                  {!canSend && !callback && e.email && !emailConnected && can("settings.manage") ? (
                    <>
                      {" "}
                      <Link href="/settings?open=email" className="font-semibold text-accent-fg underline-offset-2 hover:underline">
                        Connect Gmail or Outlook
                      </Link>{" "}
                      to send from Bob.
                    </>
                  ) : null}
                </p>
              </div>
            )}
            {pending ? (
              <div ref={approvalRef} className="border-t border-line/80 px-4 py-3 sm:px-5">
                <ActionCard
                  action={pending}
                  onDecide={async (d, edits) => {
                    const v = await decide(pending.id, d, edits);
                    if (v) setPending(v);
                  }}
                />
              </div>
            ) : null}
          </section>

          {/* Review step when Bob can't send it himself: copy, send it yourself, then confirm */}
          {review && !replied && write ? (
            <section ref={reviewRef} aria-label="Review and send" className="rounded-lg bg-card p-4 ring-1 ring-line-strong">
              <p className="text-[15.5px] font-semibold text-heading">Send it from {channel === "email" ? "your email" : channel}</p>
              <p className="mt-1 text-[15px] text-muted-foreground">{route.how}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void copy()} disabled={!reply.trim()}>
                  {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy reply"}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void markReplied()}>
                  <CheckCheck /> I&apos;ve sent it
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setReview(false)}>
                  Not yet
                </Button>
              </div>
            </section>
          ) : null}

          {/* What needs to happen next, with the three common next actions */}
          {write ? (
            <section aria-label="Next step" className="rounded-lg bg-card px-4 py-3.5 ring-1 ring-line sm:px-5">
              <p className="text-[13.5px] font-semibold uppercase tracking-[0.06em] text-subtle">Next step</p>
              <p className="mt-1 text-[15.5px] font-medium text-heading">{next}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={bookSurvey}>
                  <MapPinned /> Book survey
                </Button>
                {can("quotes.write") ? (
                  <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "quote", customerId: e.customerId, enquiryId: e.id })}>
                    <FileText /> Create quote
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" aria-expanded={followOpen} onClick={() => setFollowOpen((o) => !o)}>
                  <AlarmClock /> {e.followUpDate ? `Follow up ${formatDateInline(e.followUpDate)}` : "Follow up"}
                </Button>
              </div>
              {followOpen ? (
                <div className="mt-3 rounded-md bg-surface-2 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input type="date" aria-label="Follow-up date" value={e.followUpDate ?? ""} onChange={(ev) => setFollowUp(ev.target.value || null)} className="w-auto" />
                    <Button size="sm" variant="secondary" onClick={() => setFollowUp(addDaysKey(1))}>Tomorrow</Button>
                    <Button size="sm" variant="secondary" onClick={() => setFollowUp(addDaysKey(3))}>In 3 days</Button>
                    <Button size="sm" variant="secondary" onClick={() => setFollowUp(addDaysKey(7))}>Next week</Button>
                    {e.followUpDate ? <Button size="sm" variant="ghost" onClick={() => setFollowUp(null)}>Clear</Button> : null}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="-ml-2 mt-2"
                    onClick={() => ui.openForm({ form: "reminder", title: `Follow up with ${e.customerName} about the ${e.title.toLowerCase()}`, dueDate: e.followUpDate ?? addDaysKey(1), customerId: e.customerId, relatedType: "enquiry", relatedId: e.id })}
                  >
                    <AlarmClock /> Also add a reminder
                  </Button>
                </div>
              ) : null}
            </section>
          ) : null}

          <div className="-mx-4 overflow-hidden rounded-none bg-card ring-1 ring-line sm:mx-0 sm:rounded-lg">
            <Fold title="Notes" summary={e.notes.length ? `${e.notes.length} ${e.notes.length === 1 ? "note" : "notes"}` : "None yet"}>
              <NotesPanel notes={e.notes} onAdd={(t) => actions.addEnquiryNote(e.id, t)} />
            </Fold>
            <Fold title="Photos & attachments" summary={`${data.files.filter((f) => f.enquiryId === e.id && !f.deletedAt).length || "No"} files`}>
              <FilesPanel enquiryId={e.id} compact />
            </Fold>
            {write ? (
              <Fold title="Quote & project" defaultOpen={e.status === "quoted" || e.status === "won" || e.status === "quote_required"} summary={e.jobId ? "Won — project created" : data.quotes.some((q) => q.enquiryId === e.id) ? "Quote recorded" : "Record a quote or mark it won"}>
                {data.quotes.some((q) => q.enquiryId === e.id) ? (
                  <div className="mb-3">
                    <QuotesList quotes={data.quotes.filter((q) => q.enquiryId === e.id)} />
                  </div>
                ) : null}
                <WonToJob e={e} />
              </Fold>
            ) : null}
            {write ? (
              <Fold title="Status, priority & assignee" summary={`${ENQUIRY_STATUS_LABEL[e.status]} · ${PRIORITY_LABEL[e.priority]} priority`} last>
                <div className="text-[15px] font-medium text-muted-foreground">Stage</div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {STAGE_ORDER.map((s) => (
                    <button
                      key={s}
                      onClick={async () => {
                        if (s === e.status) return;
                        const res = await actions.setEnquiryStatus(e.id, s);
                        if (res.ok) toast(`Moved to ${ENQUIRY_STATUS_LABEL[s]}`);
                      }}
                      aria-pressed={e.status === s}
                      className={cn("h-10 rounded-md text-[15px] font-medium transition", e.status === s ? "bg-copper-500/18 text-accent-fg" : "bg-surface-2 text-muted-foreground hover:bg-surface-3 hover:text-foreground")}
                    >
                      {ENQUIRY_STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="text-[15px] font-medium text-muted-foreground">Priority</div>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {(["high", "medium", "low"] as Priority[]).map((p) => (
                        <button
                          key={p}
                          onClick={async () => {
                            if (p === e.priority) return;
                            const res = await actions.updateEnquiry(e.id, { priority: p });
                            if (res.ok) toast(`Priority set to ${PRIORITY_LABEL[p].toLowerCase()}`);
                          }}
                          aria-pressed={e.priority === p}
                          className={cn("h-10 rounded-md text-[15px] font-medium transition", e.priority === p ? "bg-copper-500/18 text-accent-fg" : "bg-surface-2 text-muted-foreground hover:bg-surface-3")}
                        >
                          {PRIORITY_LABEL[p]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block">
                    <span className="text-[15px] font-medium text-muted-foreground">Assigned to</span>
                    <NativeSelect
                      className="mt-2"
                      value={e.assignedUserId ?? ""}
                      onChange={async (ev) => {
                        const res = await actions.updateEnquiry(e.id, { assignedUserId: ev.target.value || null });
                        if (res.ok) toast("Assignee updated");
                      }}
                    >
                      <option value="">Nobody</option>
                      {data.members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                </div>
              </Fold>
            ) : null}
          </div>
        </div>
      </div>

      {/* ---------------- One clear action ---------------- */}
      {write && !replied ? (
        <div className="shrink-0 border-t border-line bg-card px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6" role="toolbar" aria-label="Reply actions">
          {confirmReplied ? (
            <div className="mb-3 rounded-lg bg-surface-2 p-3">
              <p className="text-[15.5px]">{callback ? `Have you spoken to ${first}?` : `Have you already replied to ${first} outside Bob? This only records it — nothing is sent.`}</p>
              <div className="mt-2.5 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setConfirmReplied(false)}>
                  Not yet
                </Button>
                <Button size="sm" onClick={() => void markReplied()}>
                  <Check /> {callback ? `Yes, I've called ${first}` : "Yes, I've replied"}
                </Button>
              </div>
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            {callback && e.phone ? (
              <>
                <Button asChild className="flex-1 sm:flex-none">
                  <a href={`tel:${e.phone.replace(/\s/g, "")}`}>
                    <PhoneCall /> Call {first} back
                  </a>
                </Button>
                {!confirmReplied ? (
                  <Button variant="secondary" className="flex-1 sm:flex-none" onClick={() => setConfirmReplied(true)}>
                    <CheckCheck /> I&apos;ve called {first}
                  </Button>
                ) : null}
              </>
            ) : (
              <Button className="flex-1 sm:flex-none" disabled={!reply.trim() || !!pending} onClick={() => void reviewAndSend()}>
                <Send /> Review &amp; send
              </Button>
            )}
            <span className="ml-auto hidden text-[13.5px] text-subtle sm:inline">{saved === "saved" ? "Draft saved · not sent" : saved === "saving" ? "Saving…" : "Not sent"}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The one thing to do next, in plain words. */
function nextStep(e: Enquiry, first: string, callback: boolean): string {
  if (needsReply(e)) return callback ? `Call ${first} back.` : `Review Bob's reply and send it to ${first}.`;
  if (e.status === "site_visit") return "Book the survey to measure up.";
  if (e.status === "quote_required") return "Prepare the quote and record it.";
  if (e.status === "quoted") return e.followUpDate ? `Follow up on the quote ${formatDateInline(e.followUpDate)}.` : "Waiting to hear back — set a follow-up to chase the quote.";
  if (e.status === "won") return "Won — it's a project now.";
  if (e.status === "lost") return "Closed — marked as lost.";
  return e.followUpDate ? `Follow up with ${first} ${formatDateInline(e.followUpDate)}.` : "Replied. Book a survey, create a quote or set a follow-up.";
}

const initials = (name: string) =>
  name
    .replace(/^the\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** Who sent an earlier outbound message, truthfully. */
function outboundLabel(channel?: string): string {
  if (channel === "gmail" || channel === "outlook") return `You · sent from ${channel === "gmail" ? "Gmail" : "Outlook"}`;
  if (channel === "simulated" || channel === "demo_inbox") return "You · demo, not actually sent";
  return "You · recorded (sent outside Bob)";
}

/**
 * The path from quote to job: record a quote, then mark the enquiry won. The
 * job carries the customer, site and price across; doing it twice returns the
 * same job. The success state offers Schedule work straight away.
 */
function WonToJob({ e }: { e: Enquiry }) {
  const { data, actions, can } = useStore();
  const ui = useUI();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [justCreated, setJustCreated] = React.useState<string | null>(null);
  const job = e.jobId ? data.jobs.find((j) => j.id === e.jobId) : undefined;
  const quote = data.quotes.find((q) => q.enquiryId === e.id && q.status !== "declined");
  const win = async () => {
    setBusy(true);
    setError(null);
    const r = await actions.run<{ id: string; existed: boolean }>("convertToJob", { enquiryId: e.id });
    setBusy(false);
    if (!r.ok) return setError(r.errors._ || "Couldn't create the project. Nothing was changed.");
    setJustCreated(r.value.id);
    toast(r.value.existed ? "This enquiry already has a project — opened it" : `Won! Project created for ${e.customerName}`, "success");
  };
  if (job) {
    return (
      <div className={cn("rounded-2xl p-4 ring-1", justCreated ? "bg-emerald-500/[0.07] ring-emerald-500/25" : "bg-message ring-line")}>
        <p className="text-[15.5px] font-semibold">{justCreated ? "Project created" : "Won — this is a project now"}</p>
        <p className="mt-0.5 text-[15px] text-muted-foreground">
          {job.title} for {job.customerName} · {job.siteAddress || job.location}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {can("schedule.manage") ? (
            <Button size="sm" onClick={() => ui.openForm({ form: "booking", jobId: job.id })}>
              <CalendarCheck /> Allocate Resource
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => ui.openJob(job.id)}>
            <HardHat /> Open project
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {quote ? (
        <p className="text-[15px] text-muted-foreground">
          Quote {quote.status === "sent" ? "sent" : quote.status} · the project will use this price.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-[15px] text-danger-fg">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {can("enquiries.write") ? (
          e.pricingAt ? (
            <Button size="sm" variant="secondary" asChild>
              <Link href={`/pricing/${e.id}`} onClick={() => ui.closeEnquiry()}>
                <ClipboardList /> Open in Tenders
              </Link>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const r = await actions.run("addToPricing", { id: e.id });
                setBusy(false);
                if (!r.ok) return setError(r.errors._ || "Couldn't add it to Tenders.");
                toast(`Added to Tenders — ${e.title}`);
              }}
            >
              <ClipboardList /> Add to tenders
            </Button>
          )
        ) : null}
        {can("jobs.write") ? (
          <Button size="sm" disabled={busy} onClick={() => void win()}>
            <HardHat /> {busy ? "Creating project…" : "Won — create project"}
          </Button>
        ) : null}
        {can("quotes.write") && e.customerId && !quote ? (
          <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "quote", customerId: e.customerId, enquiryId: e.id })}>
            <FileText /> Record a quote
          </Button>
        ) : null}
      </div>
      <p className="text-[14px] text-muted-foreground">Creating the job carries {e.customerName.split(" ")[0]}&apos;s details and the site ({e.location}) across. You can change them on the job.</p>
    </div>
  );
}

/** Which kind of reply was recorded: sent by Bob, simulated in the demo, or sent elsewhere and recorded by hand. */
function replyStateLabel(e: Enquiry): string {
  const last = [...e.messages].reverse().find((m) => m.direction === "outbound");
  const when = e.lastContactAt ? ` ${timeAgo(e.lastContactAt)}` : "";
  if (!last || last.channel === "manual") return `Reply recorded (sent outside Bob)${when}`;
  if (last.channel === "simulated" || last.channel === "demo_inbox") return `Recorded as sent — demo, nothing left Bob${when}`;
  if (last.channel === "gmail" || last.channel === "outlook") return `Sent from ${last.channel === "gmail" ? "Gmail" : "Outlook"}${when}`;
  return `Replied${when}`;
}
