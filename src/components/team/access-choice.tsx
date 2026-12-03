"use client";

/**
 * The two access levels customers choose from, as one simple radio list
 * (phone-first). The server enforces the same rules; this only decides what's
 * offered. Internally Admin is "owner" and Staff is "staff".
 */
import { cn } from "@/lib/utils";

export type AccessLevel = "owner" | "staff";

export const ACCESS_OPTIONS: { value: AccessLevel; label: string; hint: string }[] = [
  { value: "staff", label: "Staff", hint: "Calendar, projects, enquiries, customers, tasks, materials, photos and Ask Bob. No money or settings." },
  { value: "owner", label: "Admin", hint: "Everything, including money, settings and the team. Same as you." },
];

/** Older roles read as one of the two. */
export const ACCESS_NAME: Record<string, string> = { owner: "Admin", office: "Admin", staff: "Staff", worker: "Staff" };
export const asAccessLevel = (r: string | undefined): AccessLevel => (r === "owner" || r === "office" ? "owner" : "staff");

export function AccessChoice({ value, onChange, isOwner, name, legend = "Access" }: { value: AccessLevel; onChange: (v: AccessLevel) => void; isOwner: boolean; name: string; legend?: string }) {
  return (
    <fieldset>
      <legend className="text-[15px] font-semibold">{legend}</legend>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
        {ACCESS_OPTIONS.filter((o) => isOwner || o.value === "staff").map((o) => (
          <label key={o.value} className={cn("flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 ring-1", value === o.value ? "bg-selected ring-accent/40" : "ring-line hover:bg-surface-2")}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-1 accent-[var(--color-accent)]" />
            <span>
              <span className="block text-[15px] font-medium">{o.label}</span>
              <span className="block text-[14px] text-muted-foreground">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {value === "owner" ? <p className="mt-2 text-[14px] text-warn-fg">Admins see all the money, change settings and manage everyone&apos;s access. Only choose this for a business partner or manager.</p> : null}
    </fieldset>
  );
}
