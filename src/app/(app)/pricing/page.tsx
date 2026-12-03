"use client";

/**
 * Tenders (formerly "Jobs to price"): work being priced, priced and waiting on
 * a decision, and tenders that were lost. Tabs: All · To price · Priced · Lost.
 * A won tender becomes a live project and leaves this list (it's under Live
 * Projects, linked back to its tender). Projects still at "Quoted" are listed
 * here too (All and Priced, labelled "Quoted project") — not under Live
 * Projects — until marked as won (moves to Live Projects) or lost (Lost tab). Add one straight from a phone call or
 * referral; enquiries come in with "Add to tenders". The URL stays /pricing.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, ClipboardList, Plus } from "lucide-react";
import { useStore } from "@/lib/store/store";
import type { Enquiry, Job } from "@/lib/types";
import { cn, gbp, timeAgo } from "@/lib/utils";
import { toast } from "@/components/ui/toaster";
import { EmptyState, PageHeader, Tabs, pageActionClass } from "@/components/common/bits";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { LocationPicker, type SiteChoice } from "@/components/locations/locations";
import { inTab, isLostTender, onPricingStage, tenderStatusOf, TENDER_LABEL, TENDER_TONE, type TenderStatus, type TenderTab } from "@/components/pricing/stage";

const TABS: TenderTab[] = ["all", "to_price", "priced", "lost"];
const isTab = (v: string | null): v is TenderTab => !!v && (TABS as string[]).includes(v);

export default function TendersPage() {
  return (
    <React.Suspense>
      <Tenders />
    </React.Suspense>
  );
}

function Tenders() {
  const { data, can, actions } = useStore();
  const router = useRouter();
  const params = useSearchParams();
  const tab: TenderTab = isTab(params.get("tab")) ? (params.get("tab") as TenderTab) : "all";
  const setTab = (t: TenderTab) => router.replace(t === "all" ? "/pricing" : `/pricing?tab=${t}`, { scroll: false });
  const [adding, setAdding] = React.useState(false);
  // Open tenders plus lost ones; won tenders are live projects now, so they never appear here.
  const list = data.enquiries
    .filter((e) => onPricingStage(e) || isLostTender(e, data.quotes))
    .map((e) => ({ e, status: tenderStatusOf(e, data.quotes) }));
  // Projects recorded at "Quoted" (priced, waiting on the customer) and projects marked lost. Same records, never copied.
  const projects = data.jobs
    .filter((j) => !j.deletedAt && !j.archivedAt && (j.status === "quoted" || j.status === "lost"))
    .map((j) => ({ j, status: (j.status === "lost" ? "lost" : "priced") as TenderStatus }));
  const shown = [
    ...list.filter((x) => inTab(x.status, tab)).map((x) => ({ kind: "tender" as const, at: x.e.pricingAt ?? x.e.receivedAt, ...x })),
    ...projects.filter((x) => inTab(x.status, tab)).map((x) => ({ kind: "project" as const, at: x.j.createdAt, ...x })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const count = (t: TenderTab) => list.filter((x) => inTab(x.status, t)).length + projects.filter((x) => inTab(x.status, t)).length;
  const write = can("jobs.write") && can("quotes.write"); // Mark as won / lost: Admins only
  const [busy, setBusy] = React.useState<string | null>(null);
  const decide = async (j: Job, outcome: "won" | "lost") => {
    setBusy(j.id);
    const r = await actions.run<Job>("decideQuotedProject", { id: j.id, outcome });
    setBusy(null);
    if (!r.ok) return toast(r.errors._ ?? "Couldn't update the project");
    toast(outcome === "won" ? `${j.title} moved to Live Projects` : `${j.title} moved to Lost`);
  };

  return (
    <div className="flex max-w-[1100px] flex-col gap-4">
      <PageHeader
        title="Tenders"
        subtitle={count("all") ? `${count("to_price")} to price · ${count("priced")} priced · ${count("lost")} lost` : "Work you're pricing, and tenders waiting on a decision"}
        actions={
          can("enquiries.write") ? (
            <button type="button" className={pageActionClass} onClick={() => setAdding(true)}>
              <Plus className="size-[18px]" aria-hidden /> Add tender
            </button>
          ) : null
        }
      />
      <Tabs
        label="Tenders"
        className="self-start"
        value={tab}
        onChange={setTab}
        options={[
          { value: "all", label: "All", count: count("all") || undefined },
          { value: "to_price", label: "To price", count: count("to_price") || undefined },
          { value: "priced", label: "Priced", count: count("priced") || undefined },
          { value: "lost", label: "Lost", count: count("lost") || undefined },
        ]}
      />
      {shown.length ? (
        <ul className="panel divide-y divide-line overflow-hidden" aria-label="Tenders">
          {shown.map((x) =>
            x.kind === "project" ? (
              <li key={x.j.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5", x.status === "lost" && "opacity-80")} data-testid="quoted-project">
                <Link href={`/jobs/${x.j.id}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block text-[16.5px] font-bold leading-snug text-heading">{x.j.title}</span>
                  <span className="block text-[15px] text-muted-foreground">
                    {x.j.customerName}
                    {x.j.siteAddress || x.j.location ? ` · ${x.j.siteAddress || x.j.location}` : ""}
                    {can("finance.read") && x.j.quotedValue > 0 ? ` · ${gbp(x.j.quotedValue)}` : ""}
                  </span>
                </Link>
                {x.status === "priced" && write ? (
                  <span className="flex shrink-0 gap-2">
                    <Button size="sm" disabled={busy === x.j.id} onClick={() => void decide(x.j, "won")}>Mark as won</Button>
                    <Button size="sm" variant="outline" disabled={busy === x.j.id} onClick={() => void decide(x.j, "lost")}>Mark as lost</Button>
                  </span>
                ) : null}
                <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[13.5px] font-semibold", TENDER_TONE[x.status])}>{x.status === "lost" ? "Lost project" : "Quoted project"}</span>
              </li>
            ) : (
            <li key={x.e.id}>
              <Link href={`/pricing/${x.e.id}`} className={cn("flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2 sm:px-5", x.status === "lost" && "opacity-80")}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16.5px] font-bold leading-snug text-heading">{x.e.title}</span>
                  <span className="block text-[15px] text-muted-foreground">
                    {x.e.customerName}
                    {x.e.siteAddress || x.e.location ? ` · ${x.e.siteAddress || x.e.location}` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[13.5px] font-semibold", TENDER_TONE[x.status])}>{TENDER_LABEL[x.status]}</span>
                  <span className="hidden text-[13px] text-subtle sm:block">{timeAgo(x.e.pricingAt ?? x.e.receivedAt)}</span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-subtle" aria-hidden />
              </Link>
            </li>
            ),
          )}
        </ul>
      ) : (
        <EmptyState
          icon={ClipboardList}
          title={tab === "all" ? "No tenders yet" : tab === "to_price" ? "Nothing to price" : tab === "priced" ? "Nothing waiting on a decision" : "No lost tenders"}
          body={
            tab === "lost"
              ? "Tenders you mark as lost are kept here for reference."
              : tab === "priced"
                ? "Tenders you've priced or submitted appear here until you hear back."
                : "Add a tender from a phone call or referral, or open an enquiry and tap Add to tenders."
          }
        />
      )}
      <AddPricing open={adding} onClose={() => setAdding(false)} onCreated={(id) => router.push(`/pricing/${id}`)} />
    </div>
  );
}

/** Straight in from a phone call or referral. Pick an existing customer so nobody is created twice. */
function AddPricing({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { data, actions } = useStore();
  const [v, setV] = React.useState({ customerId: "", customerName: "", phone: "", email: "", title: "", siteAddress: "", how: "phone", note: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  // An existing customer's saved location (or a new one) fills the site; their contact address is never assumed to be the site.
  const [site, setSite] = React.useState<SiteChoice>(null);
  React.useEffect(() => setSite(null), [v.customerId]);
  const chooseSite = (c: SiteChoice) => {
    setSite(c);
    const l = c && "locationId" in c ? (data.locations ?? []).find((x) => x.id === c.locationId) : undefined;
    if (l) setV((x) => ({ ...x, siteAddress: l.address }));
  };
  React.useEffect(() => {
    if (open) {
      setV({ customerId: "", customerName: "", phone: "", email: "", title: "", siteAddress: "", how: "phone", note: "" });
      setErrors({});
    }
  }, [open]);
  const q = v.customerName.trim().toLowerCase();
  const matches = !v.customerId && q.length >= 2 ? data.customers.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 3) : [];
  const chosen = data.customers.find((c) => c.id === v.customerId);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    const r = await actions.run<Enquiry>("createPricing", {
      input: {
        ...v,
        customerId: v.customerId || undefined,
        ...(site && "locationId" in site ? { locationId: site.locationId } : {}),
        ...(site && "newLocation" in site ? { newLocation: site.newLocation, siteAddress: "" } : {}),
      },
    });
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    onClose();
    onCreated(r.value.id);
  };
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent title="Add tender">
        <form
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 pb-8 pt-6 sm:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h2 className="pr-12 text-[22px] font-bold tracking-tight">Add tender</h2>
          {chosen ? (
            <p className="rounded-xl bg-selected px-3 py-2 text-[15px]">
              For <strong>{chosen.name}</strong>.{" "}
              <button type="button" className="font-semibold text-accent-fg" onClick={() => setV((x) => ({ ...x, customerId: "" }))}>
                Change
              </button>
            </p>
          ) : (
            <>
              <Field label="Customer" htmlFor="pr-name" error={errors.customerName}>
                <Input id="pr-name" value={v.customerName} onChange={set("customerName")} autoComplete="off" placeholder="Their name" />
              </Field>
              {matches.length ? (
                <div className="-mt-2 flex flex-col gap-1.5" role="group" aria-label="Existing customers">
                  {matches.map((c) => (
                    <button key={c.id} type="button" onClick={() => setV((x) => ({ ...x, customerId: c.id }))} className="rounded-lg bg-surface-2 px-3 py-2 text-left text-[15px] hover:bg-surface-3">
                      Use existing customer: <strong>{c.name}</strong>
                      {c.town ? ` · ${c.town}` : ""}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Phone" htmlFor="pr-phone" error={errors.phone}>
                  <Input id="pr-phone" type="tel" inputMode="tel" value={v.phone} onChange={set("phone")} />
                </Field>
                <Field label="Email (optional)" htmlFor="pr-email" error={errors.email}>
                  <Input id="pr-email" type="email" inputMode="email" autoCapitalize="none" value={v.email} onChange={set("email")} />
                </Field>
              </div>
            </>
          )}
          <Field label="Tender name" htmlFor="pr-title" error={errors.title} hint="A short name, e.g. Alcove units or Fitted wardrobes">
            <Input id="pr-title" value={v.title} onChange={set("title")} />
          </Field>
          {chosen ? <LocationPicker customerId={chosen.id} value={site} onChange={chooseSite} /> : null}
          {errors.locationId ? <p className="-mt-2 text-[14px] text-danger-fg">{errors.locationId}</p> : null}
          {!(site && "newLocation" in site) ? (
            <Field label="Site address" htmlFor="pr-site" error={errors.siteAddress}>
              <Input id="pr-site" value={v.siteAddress} onChange={set("siteAddress")} placeholder="House, street, town, postcode" />
            </Field>
          ) : null}
          <Field label="How it came in" htmlFor="pr-how">
            <NativeSelect id="pr-how" value={v.how} onChange={set("how")}>
              <option value="phone">Phone call</option>
              <option value="referral">Referral</option>
              <option value="site">Seen on site</option>
              <option value="other">Other</option>
            </NativeSelect>
          </Field>
          <Field label="What they want (optional)" htmlFor="pr-note">
            <Textarea id="pr-note" value={v.note} onChange={set("note")} className="min-h-20" />
          </Field>
          {errors._ ? <p role="alert" className="text-[15px] text-danger-fg">{errors._}</p> : null}
          <Button type="submit" disabled={busy} className="h-12">
            {busy ? "Saving…" : "Add to tenders"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
