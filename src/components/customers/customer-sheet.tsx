"use client";

import * as React from "react";
import { AlarmClock, ChevronRight, HardHat, Mail, MapPin, Phone, ReceiptText, ShieldAlert, Pencil } from "lucide-react";
import { api, useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { invoiceBalance, invoiceStatusLabel } from "@/lib/derive";
import { jobFinancials, projectValue, valueLabel } from "@/lib/job-financials";
import type { Snapshot } from "@/lib/types";
import { addDaysKey, firstName, gbp, timeAgo } from "@/lib/utils";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { EnquiryStatusBadge, JobStatusBadge } from "@/components/common/status";
import { NotesPanel } from "@/components/common/notes";
import { Section } from "@/components/jobs/job-sheet";
import { QuotesList } from "@/components/common/quotes-list";
import { AddLocationButton, LocationCard } from "@/components/locations/locations";
import { cn } from "@/lib/utils";

export function CustomerSheet() {
  const ui = useUI();
  const { data } = useStore();
  const c = data.customers.find((x) => x.id === ui.customerId);
  return (
    <Sheet open={!!c} onOpenChange={(o) => !o && ui.closeCustomer()}>
      {c ? (
        <SheetContent title={`Customer: ${c.name}`}>
          <CustomerDetail id={c.id} />
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

function CustomerDetail({ id }: { id: string }) {
  const { data, actions, can, setSnapshot, org } = useStore();
  const ui = useUI();
  const c = data.customers.find((x) => x.id === id)!;
  const jobs = data.jobs.filter((j) => j.customerId === id);
  const enquiries = data.enquiries.filter((e) => e.customerId === id);
  const invoices = data.invoices.filter((i) => i.customerId === id);
  const owed = invoices.filter((i) => i.status === "sent").reduce((s, i) => s + invoiceBalance(i), 0);
  const [confirmErase, setConfirmErase] = React.useState(false);
  const locations = (data.locations ?? []).filter((l) => l.customerId === id);
  const [tab, setTab] = React.useState<"details" | "locations" | "projects">("details");
  const TABS = [
    { key: "details", label: "Details" },
    { key: "locations", label: `Locations (${locations.length})` },
    { key: "projects", label: `Projects (${jobs.length})` },
  ] as const;

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="px-5 pb-5 pt-6 sm:px-6">
        {c.kind ? <p className="mb-1 text-[12px] font-medium uppercase tracking-[0.08em] text-subtle">{c.kind === "commercial" ? "Commercial customer" : "Domestic customer"}</p> : null}
        <h2 className="pr-12 text-[24px] font-semibold leading-tight tracking-tight">{c.name}</h2>
        {c.kind === "commercial" && c.contactName ? <p className="mt-1 text-[15.5px] text-foreground">Main contact: <span className="font-semibold">{c.contactName}</span></p> : null}
        {c.town || c.address ? (
          <p className="mt-1 flex items-center gap-1 text-[15px] text-muted-foreground">
            <MapPin className="size-3.5 text-accent-icon" /> {c.address ?? c.town}
          </p>
        ) : null}
        <p className="mt-1 text-[14.5px] text-subtle">Customer since {timeAgo(c.createdAt)}</p>
        {/* Everyday actions first: get in touch. */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {c.phone ? (
            <Button asChild size="sm">
              <a href={`tel:${c.phone.replace(/\s/g, "")}`} aria-label={`Call ${c.name} on ${c.phone}`}>
                <Phone /> Call
              </a>
            </Button>
          ) : null}
          {c.email ? (
            <Button asChild variant={c.phone ? "secondary" : "default"} size="sm">
              <a href={`mailto:${c.email}`} aria-label={`Email ${c.name} at ${c.email}`}>
                <Mail /> Email
              </a>
            </Button>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {can("jobs.write") ? (
            <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "job", customerId: c.id, values: { location: c.town ?? "" } })}>
              <HardHat /> New project
            </Button>
          ) : null}
          {can("invoices.draft") ? (
            <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "invoice", customerId: c.id })}>
              <ReceiptText /> Invoice draft
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "reminder", title: `Call ${c.contactName || c.name}`, dueDate: addDaysKey(1), customerId: c.id })}>
            <AlarmClock /> Add task
          </Button>
          {can("customers.write") ? (
            <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "customer", customerId: c.id })}>
              <Pencil /> Edit details
            </Button>
          ) : null}
        </div>
      </div>

      {/* Details / Locations / Projects */}
      <div role="tablist" aria-label="Customer" className="sticky top-0 z-10 flex gap-1 border-b border-line bg-card px-5 sm:px-6">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn("-mb-px h-11 border-b-2 px-3 text-[15px] font-semibold transition-colors", tab === t.key ? "border-copper-500 text-heading" : "border-transparent text-subtle hover:text-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "locations" ? (
        <Section title="Locations">
          <p className="-mt-1 mb-3 text-[14.5px] text-muted-foreground">Where the work happens. The contact address above is never assumed to be a site.</p>
          <AddLocationButton customerId={c.id} />
          {locations.length ? (
            <div className="mt-3 flex flex-col gap-3">
              {locations.map((l) => (
                <LocationCard key={l.id} location={l} onEdit={can("customers.write") ? () => ui.openForm({ form: "location", customerId: c.id, locationId: l.id }) : undefined} />
              ))}
            </div>
          ) : (
            <p className="mt-3 text-[15px] text-muted-foreground">No saved locations yet.</p>
          )}
        </Section>
      ) : null}

      {tab === "details" ? (
        <div className="px-5 sm:px-6">
        <dl className="mt-4 space-y-1 text-[15px] text-muted-foreground">
            {c.phone ? <div>Phone: <span className="text-foreground/90">{c.phone}</span></div> : null}
            {c.email ? <div>Email: <span className="text-foreground/90">{c.email}</span></div> : null}
            {can("finance.read") && owed ? <div>Owes on invoices: <span className="font-semibold text-warn-fg">{gbp(owed)}</span></div> : null}
          </dl>
          {c.kind === "commercial" && c.contacts?.length ? (
            <div className="mt-4">
              <h3 className="mb-2 text-[15px] font-semibold text-heading">Other contacts</h3>
              <ul className="divide-y divide-line rounded-lg ring-1 ring-line">
                {c.contacts.map((x, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[15px]">
                    <span className="min-w-0">
                      <span className="font-semibold text-heading">{x.name}</span>
                      {x.role ? <span className="text-subtle"> · {x.role}</span> : null}
                    </span>
                    <span className="flex gap-3 text-[14.5px]">
                      {x.phone ? <a href={`tel:${x.phone.replace(/\s/g, "")}`} className="font-medium text-accent-fg">{x.phone}</a> : null}
                      {x.email ? <a href={`mailto:${x.email}`} className="font-medium text-accent-fg">Email</a> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "projects" ? (
      <Section title={`Projects (${jobs.length})`}>
        {jobs.length ? (
          <ul className="divide-y divide-line">
            {jobs.map((j) => (
              <li key={j.id}>
                <button onClick={() => ui.openJob(j.id)} className="group flex w-full items-center justify-between gap-2 rounded-lg py-3 text-left transition hover:bg-surface-2 active:bg-surface-3">
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-medium">{j.title}</div>
                    <div className="text-[14.5px] text-muted-foreground">
                      {j.location}
                      {can("finance.read") ? moneyLine(jobFinancials(j, { ...data, finance: org.finance })) : ""}
                    </div>
                  </div>
                  <span className="flex shrink-0 items-center gap-2">
                    <JobStatusBadge status={j.status} />
                    <ChevronRight aria-hidden className="size-[18px] text-subtle group-hover:text-accent-icon" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-muted-foreground">No projects yet.</p>
        )}
      </Section>
      ) : null}

      {tab === "details" ? (
      <>

      <Section title={`Enquiries (${enquiries.length})`}>
        {enquiries.length ? (
          <ul className="divide-y divide-line">
            {enquiries.map((e) => (
              <li key={e.id}>
                <button onClick={() => ui.openEnquiry(e.id)} className="group flex w-full items-center justify-between gap-2 rounded-lg py-3 text-left transition hover:bg-surface-2 active:bg-surface-3">
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-medium">{e.title}</div>
                    <div className="text-[14.5px] text-muted-foreground">{timeAgo(e.receivedAt)}</div>
                  </div>
                  <span className="flex shrink-0 items-center gap-2">
                    <EnquiryStatusBadge status={e.status} />
                    <ChevronRight aria-hidden className="size-[18px] text-subtle group-hover:text-accent-icon" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-muted-foreground">No enquiries linked.</p>
        )}
      </Section>

      {can("finance.read") && invoices.length ? (
        <Section title="Invoices">
          <ul className="divide-y divide-line">
            {invoices.map((i) => (
              <li key={i.id} className="flex items-center justify-between py-3">
                <div>
                  <div className="text-[15px] font-medium">{i.number ?? i.draftRef}</div>
                  <div className="text-[14.5px] text-muted-foreground">{invoiceStatusLabel(i)}</div>
                </div>
                <span className="tabular text-[16px] font-semibold">{gbp(i.total)}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {data.quotes.some((q) => q.customerId === id) ? (
        <Section title="Quotes">
          <QuotesList quotes={data.quotes.filter((q) => q.customerId === id)} />
        </Section>
      ) : null}
      <Section title="Notes">
        <NotesPanel notes={c.notes} onAdd={(t) => actions.addCustomerNote(c.id, t)} />
      </Section>
      </>
      ) : null}

      {can("data.delete") ? (
        <Section title="Privacy" className="pb-10">
          {!confirmErase ? (
            <Button variant="ghost" size="sm" className="-ml-2 text-danger-fg hover:text-danger-fg" onClick={() => setConfirmErase(true)}>
              <ShieldAlert /> Erase {firstName(c.name)}&apos;s personal data
            </Button>
          ) : (
            <div className="rounded-2xl bg-red-500/[0.06] p-3.5 ring-1 ring-red-500/25">
              <p className="text-[15px]">
                This removes {c.name}&apos;s contact details, notes, enquiries and reminders. Invoices and payments are kept but anonymised, because UK tax rules
                require you to keep financial records. This can&apos;t be undone.
              </p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setConfirmErase(false)}>
                  Keep
                </Button>
                <Button
                  size="sm"
                  className="bg-red-600 hover:bg-red-700 active:bg-red-800"
                  onClick={async () => {
                    const r = await api<{ ok?: boolean; error?: string; snapshot?: Snapshot }>("/api/privacy/erase-customer", { json: { customerId: c.id } });
                    if (r.body.snapshot) setSnapshot(r.body.snapshot);
                    toast(r.body.ok ? "Personal data erased" : r.body.error ?? "Couldn't erase", r.body.ok ? "success" : "error");
                    if (r.body.ok) ui.closeCustomer();
                  }}
                >
                  Erase personal data
                </Button>
              </div>
            </div>
          )}
        </Section>
      ) : null}
    </div>
  );
}

/** " · £5,832 · 25% paid", or " · Not confirmed" when the original contract value isn't recorded. */
function moneyLine(f: ReturnType<typeof jobFinancials>) {
  const v = projectValue(f);
  return v === null ? ` · ${valueLabel(v)}` : ` · ${valueLabel(v)} · ${f.paidPercent}% paid`;
}
