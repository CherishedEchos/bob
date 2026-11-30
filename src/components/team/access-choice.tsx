"use client";

/**
 * The four access levels, as one simple radio list (phone-first). Owners see
 * all four; admins see My work only and Site team. The server enforces the
 * same rule, so this only decides what's offered.
 */
import { cn } from "@/lib/utils";

export type AccessLevel = "worker" | "staff" | "office" | "owner";

export const ACCESS_OPTIONS: { value: AccessLevel; label: string; hint: string; ownerOnly?: boolean }[] = [
  { value: "worker", label: "My work only", hint: "Their own bookings, site details and tasks" },
  { value: "staff", label: "Site team", hint: "My work, plus adding tasks and materials on their jobs. No money." },
  { value: "office", label: "Admin", hint: "The whole business, except Settings", ownerOnly: true },
  { value: "owner", label: "Owner", hint: "Everything, including Settings. Same as you.", ownerOnly: true },
];

export const ACCESS_NAME: Record<string, string> = { worker: "My work only", staff: "Site team", office: "Admin", owner: "Owner" };

export function AccessChoice({ value, onChange, isOwner, name, legend = "What they can see" }: { value: AccessLevel; onChange: (v: AccessLevel) => void; isOwner: boolean; name: string; legend?: string }) {
  return (
    <fieldset>
      <legend className="text-[15px] font-semibold">{legend}</legend>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
        {ACCESS_OPTIONS.filter((o) => isOwner || !o.ownerOnly).map((o) => (
          <label key={o.value} className={cn("flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 ring-1", value === o.value ? "bg-selected ring-accent/40" : "ring-line hover:bg-surface-2")}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-1 accent-[var(--color-accent)]" />
            <span>
              <span className="block text-[15px] font-medium">{o.label}</span>
              <span className="block text-[14px] text-muted-foreground">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {value === "owner" ? <p className="mt-2 text-[14px] text-warn-fg">Owners can change Settings, manage everyone&apos;s access and remove other owners. Only choose this for a business partner.</p> : null}
    </fieldset>
  );
}
