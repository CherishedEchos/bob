"use client";

/**
 * Locations — where work happens, for a customer.
 *  - LocationForm: add / edit a location (form host "location").
 *  - LocationCard: name, address, what3words and site contact, with Directions
 *    and what3words buttons; the projects at that site.
 *  - LocationPicker: in project / tender forms — pick one of the customer's
 *    saved locations, add a new one, or leave the site for later.
 */
import * as React from "react";
import { MapPin, Navigation, Pencil, Phone, Plus } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import type { Job, Location } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";

export const mapsHref = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
export const w3wHref = (w: string) => `https://what3words.com/${encodeURIComponent(w.replace(/^\/+/, ""))}`;

/** Directions + what3words, big enough to tap on site. */
export function SiteLinks({ address, what3words, className }: { address?: string; what3words?: string; className?: string }) {
  if (!address && !what3words) return null;
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {address ? (
        <Button asChild size="sm" variant="secondary">
          <a href={mapsHref(address)} target="_blank" rel="noopener noreferrer">
            <Navigation /> Directions
          </a>
        </Button>
      ) : null}
      {what3words ? (
        <Button asChild size="sm" variant="secondary">
          <a href={w3wHref(what3words)} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#c8161d]">
            {"///"}
            {what3words}
          </a>
        </Button>
      ) : null}
    </div>
  );
}

/**
 * A project's site, the same everywhere (diary details, Resources, allocations): the saved
 * location's name, the address, Directions and what3words.
 */
export function ProjectSite({ job, className }: { job: Pick<Job, "locationId" | "siteAddress" | "location" | "what3words">; className?: string }) {
  const { data } = useStore();
  const l = job.locationId ? (data.locations ?? []).find((x) => x.id === job.locationId) : undefined;
  const address = job.siteAddress || l?.address || "";
  const w3w = job.what3words || l?.what3words;
  return (
    <div className={cn("text-[15px]", className)} data-testid="project-site">
      <p className="flex items-start gap-1.5">
        <MapPin className="mt-0.5 size-4 shrink-0 text-subtle" aria-hidden />
        <span className="min-w-0">
          <span className="block font-semibold text-heading">{l?.name || job.location || "Site"}</span>
          {address ? <span className="block break-words text-muted-foreground">{address}</span> : <span className="block text-muted-foreground">No site address recorded</span>}
        </span>
      </p>
      <SiteLinks address={address || undefined} what3words={w3w} className="mt-2" />
    </div>
  );
}

export function LocationCard({ location: l, onEdit, showCustomer }: { location: Location; onEdit?: () => void; showCustomer?: boolean }) {
  const { data } = useStore();
  const ui = useUI();
  const jobs = data.jobs.filter((j) => j.locationId === l.id);
  const tenders = data.enquiries.filter((e) => e.locationId === l.id && !e.jobId && e.status !== "won");
  const customer = data.customers.find((c) => c.id === l.customerId);
  return (
    <section className="rounded-2xl bg-card p-4 ring-1 ring-line" aria-label={l.name}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-3 text-subtle">
          <MapPin className="size-[18px]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-semibold text-heading">{l.name}</h3>
          <p className="text-[14.5px] text-muted-foreground">{l.address}</p>
          {showCustomer && customer ? (
            <button type="button" onClick={() => ui.openCustomer(customer.id)} className="text-[14px] font-medium text-accent-fg">
              {customer.name}
            </button>
          ) : null}
        </div>
        {onEdit ? (
          <button type="button" onClick={onEdit} aria-label={`Edit ${l.name}`} className="grid size-10 place-items-center rounded-lg text-subtle hover:bg-surface-2">
            <Pencil className="size-4" />
          </button>
        ) : null}
      </div>
      <SiteLinks address={l.address} what3words={l.what3words} className="mt-3" />
      {l.contactName || l.contactPhone ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[14.5px]">
          <span className="text-subtle">Site contact</span> {l.contactName}
          {l.contactPhone ? (
            <a href={`tel:${l.contactPhone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 font-medium text-accent-fg">
              <Phone className="size-3.5" aria-hidden /> {l.contactPhone}
            </a>
          ) : null}
        </p>
      ) : null}
      {l.accessNotes ? <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-[14.5px]">{l.accessNotes}</p> : null}
      <div className="mt-3 border-t border-line pt-2">
        <h4 className="text-[12px] font-medium uppercase tracking-[0.08em] text-subtle">Projects here</h4>
        {jobs.length || tenders.length ? (
          <ul className="mt-1 divide-y divide-line">
            {jobs.map((j) => (
              <li key={j.id}>
                <button type="button" onClick={() => ui.openJob(j.id)} className="flex w-full items-center justify-between gap-2 py-2 text-left text-[15px] hover:text-accent-fg">
                  <span className="truncate font-medium">{j.title}</span>
                  <span className="shrink-0 text-[13.5px] text-subtle">{j.status === "completed" ? "Completed" : "Live"}</span>
                </button>
              </li>
            ))}
            {tenders.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 py-2 text-[15px]">
                <span className="truncate">{e.title}</span>
                <span className="shrink-0 text-[13.5px] text-subtle">Tender</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[14.5px] text-muted-foreground">No projects here yet.</p>
        )}
      </div>
    </section>
  );
}

export function LocationForm({ customerId, locationId }: { customerId?: string; locationId?: string }) {
  const { data, actions } = useStore();
  const ui = useUI();
  const existing = locationId ? (data.locations ?? []).find((l) => l.id === locationId) : undefined;
  const [v, setV] = React.useState({
    customerId: existing?.customerId ?? customerId ?? "",
    name: existing?.name ?? "",
    address: existing?.address ?? "",
    what3words: existing?.what3words ?? "",
    contactName: existing?.contactName ?? "",
    contactPhone: existing?.contactPhone ?? "",
    accessNotes: existing?.accessNotes ?? "",
  });
  const [applyToLive, setApplyToLive] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const liveHere = existing ? data.jobs.filter((j) => j.locationId === existing.id && !["completed", "lost"].includes(j.status)).length : 0;
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    const r = await actions.run<Location & { updatedProjects?: number }>("saveLocation", { input: { ...v, id: existing?.id, applyToLive } });
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    toast(`${existing ? "Location saved" : "Location added"}: ${r.value.name}${r.value.updatedProjects ? ` — ${r.value.updatedProjects} live project${r.value.updatedProjects === 1 ? "" : "s"} updated` : ""}`, "success");
    ui.closeForm();
  };
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {!customerId && !existing ? (
        <Field label="Customer" htmlFor="loc-cust" error={errors.customerId}>
          <NativeSelect id="loc-cust" value={v.customerId} onChange={set("customerId")}>
            <option value="">Choose the customer…</option>
            {data.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <Field label="Site address" htmlFor="loc-addr" error={errors.address}>
        <Input id="loc-addr" value={v.address} onChange={set("address")} placeholder="House, street, town, postcode" autoFocus={!existing} />
      </Field>
      <Field label="Site name (optional)" htmlFor="loc-name" hint="e.g. Oak Road, Head office. Leave blank to use the first line of the address.">
        <Input id="loc-name" value={v.name} onChange={set("name")} />
      </Field>
      <Field label="what3words (optional)" htmlFor="loc-w3w" error={errors.what3words}>
        <Input id="loc-w3w" value={v.what3words} onChange={set("what3words")} placeholder="filled.count.soap" autoCapitalize="none" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Site contact (optional)" htmlFor="loc-cn">
          <Input id="loc-cn" value={v.contactName} onChange={set("contactName")} />
        </Field>
        <Field label="Site contact phone (optional)" htmlFor="loc-cp">
          <Input id="loc-cp" type="tel" inputMode="tel" value={v.contactPhone} onChange={set("contactPhone")} />
        </Field>
      </div>
      <Field label="Access instructions (optional)" htmlFor="loc-acc" hint="Parking, gate, keys — never door or alarm codes.">
        <Textarea id="loc-acc" value={v.accessNotes} onChange={set("accessNotes")} className="min-h-20" />
      </Field>
      {liveHere ? (
        <label className="flex items-start gap-2 rounded-xl bg-surface-2 p-3 text-[14.5px]">
          <input type="checkbox" checked={applyToLive} onChange={(e) => setApplyToLive(e.target.checked)} className="mt-1 size-4 accent-[#d26f20]" />
          <span>
            Also update the site details on the {liveHere} live project{liveHere === 1 ? "" : "s"} here. Completed projects always keep their original details.
          </span>
        </label>
      ) : null}
      {errors._ ? <p role="alert" className="text-[14.5px] text-danger-fg">{errors._}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} className="h-12 flex-1 lg:h-10">
          {busy ? "Saving…" : existing ? "Save location" : "Add location"}
        </Button>
        <Button type="button" variant="ghost" className="h-12 lg:h-10" onClick={ui.closeForm}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** What a project / tender form sends: a saved location, a new one, or nothing (site not known yet). */
export type SiteChoice = { locationId: string } | { newLocation: { address: string; name?: string; what3words?: string } } | null;

export function LocationPicker({ customerId, value, onChange }: { customerId?: string; value: SiteChoice; onChange: (v: SiteChoice) => void }) {
  const { data } = useStore();
  const mine = customerId ? (data.locations ?? []).filter((l) => l.customerId === customerId) : [];
  const adding = !!value && "newLocation" in value;
  const chosen = value && "locationId" in value ? (data.locations ?? []).find((l) => l.id === value.locationId) : undefined;
  const nl = value && "newLocation" in value ? value.newLocation : { address: "", name: "", what3words: "" };
  if (!customerId) return null;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-[15px] font-medium text-foreground/90">Site location (optional)</legend>
      {!adding ? (
        <NativeSelect
          aria-label="Site location"
          value={chosen?.id ?? ""}
          onChange={(e) => (e.target.value === "__new" ? onChange({ newLocation: { address: "" } }) : onChange(e.target.value ? { locationId: e.target.value } : null))}
        >
          <option value="">{mine.length ? "Choose a saved location…" : "Not known yet"}</option>
          {mine.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} — {l.address}
            </option>
          ))}
          <option value="__new">+ New location…</option>
        </NativeSelect>
      ) : (
        <div className="space-y-2 rounded-xl bg-surface-2 p-3">
          <Input aria-label="New site address" value={nl.address} onChange={(e) => onChange({ newLocation: { ...nl, address: e.target.value } })} placeholder="Site address — house, street, town, postcode" autoFocus />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input aria-label="Site name" value={nl.name ?? ""} onChange={(e) => onChange({ newLocation: { ...nl, name: e.target.value } })} placeholder="Site name (optional)" />
            <Input aria-label="what3words" value={nl.what3words ?? ""} onChange={(e) => onChange({ newLocation: { ...nl, what3words: e.target.value } })} placeholder="what3words (optional)" autoCapitalize="none" />
          </div>
          <button type="button" className="text-[14px] font-semibold text-accent-fg" onClick={() => onChange(null)}>
            Use a saved location instead
          </button>
        </div>
      )}
      {chosen ? (
        <p className="text-[14px] text-muted-foreground">
          {chosen.address}
          {chosen.what3words ? ` · ///${chosen.what3words}` : ""}
        </p>
      ) : null}
    </fieldset>
  );
}

/** "+ Add location" for a customer. */
export function AddLocationButton({ customerId }: { customerId: string }) {
  const ui = useUI();
  const { can } = useStore();
  if (!can("customers.write")) return null;
  return (
    <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "location", customerId })}>
      <Plus /> Add location
    </Button>
  );
}
