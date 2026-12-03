"use client";

/**
 * Locations — every saved site, searchable by site name, address, customer or
 * project. Choosing one shows its details (directions, what3words, site
 * contact, access notes) and the projects there.
 */
import * as React from "react";
import { MapPin, Search, X } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { EmptyState, ListRow } from "@/components/common/bits";
import { Input } from "@/components/ui/input";
import { LocationCard } from "@/components/locations/locations";

export default function LocationsPage() {
  const { data, can } = useStore();
  const ui = useUI();
  const [query, setQuery] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const all = data.locations ?? [];
  const customers = new Map(data.customers.map((c) => [c.id, c]));
  const projectsAt = (id: string) => data.jobs.filter((j) => j.locationId === id);
  const q = query.trim().toLowerCase();
  const list = all
    .filter((l) => !q || [l.name, l.address, customers.get(l.customerId)?.name, ...projectsAt(l.id).map((j) => j.title)].some((s) => s?.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const open = all.find((l) => l.id === openId);

  return (
    <div className="grid max-w-[1200px] gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0">
        <div className="mb-4">
          <h1 className="t-page">Locations</h1>
          <p className="t-meta mt-1">
            {all.length} {all.length === 1 ? "site" : "sites"} · add one from a customer&apos;s profile or when you create a tender or project
          </p>
        </div>
        <div className="relative mb-3">
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search site, address, customer or project" aria-label="Search locations" className="pl-10" />
        </div>
        {list.length ? (
          <ul className="panel divide-y divide-line overflow-hidden" aria-label="Locations">
            {list.map((l) => {
              const jobs = projectsAt(l.id);
              const customer = customers.get(l.customerId);
              return (
                <ListRow
                  key={l.id}
                  onOpen={() => setOpenId(l.id)}
                  openLabel={`Open location ${l.name}`}
                  leading={
                    <span className="grid size-10 place-items-center rounded-lg bg-copper-500/10 text-accent-icon">
                      <MapPin className="size-[18px]" aria-hidden />
                    </span>
                  }
                  title={l.name}
                  aside={<span className="text-subtle">{jobs.length ? `${jobs.length} ${jobs.length === 1 ? "project" : "projects"}` : "No projects"}</span>}
                  meta={
                    <span className="block truncate">
                      {l.address}
                      {customer ? ` · ${customer.name}` : ""}
                    </span>
                  }
                />
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={MapPin} title={q ? "No matches" : "No saved locations yet"} body={q ? "Try a different search." : "Add a location from a customer's profile, or pick “New location” when you create a tender or project."} />
        )}
      </div>

      {/* Detail: beside the list on a wide screen, in place of it on a phone. */}
      {open ? (
        <aside aria-label={`Location: ${open.name}`} className="fixed inset-0 z-40 overflow-y-auto bg-background p-4 lg:static lg:z-auto lg:bg-transparent lg:p-0">
          <div className="mb-2 flex items-center justify-between lg:hidden">
            <span className="text-[15px] font-semibold text-subtle">Location</span>
            <button type="button" onClick={() => setOpenId(null)} aria-label="Close location" className="grid size-11 place-items-center rounded-lg hover:bg-surface-2">
              <X className="size-5" />
            </button>
          </div>
          <LocationCard location={open} showCustomer onEdit={can("customers.write") ? () => ui.openForm({ form: "location", customerId: open.customerId, locationId: open.id }) : undefined} />
        </aside>
      ) : (
        <aside className="hidden lg:block">
          <p className="rounded-2xl px-4 py-6 text-center text-[15px] text-muted-foreground ring-1 ring-line">Choose a location to see its details and projects.</p>
        </aside>
      )}
    </div>
  );
}
