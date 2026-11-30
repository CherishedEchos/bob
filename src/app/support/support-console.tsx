"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Loader2, LogOut, ShieldCheck, UserMinus } from "lucide-react";
import { BobLogo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/input";

interface Workspace { id: string; name: string; live: boolean; owners: number; pendingOwners: number; members: number; youAreMember: boolean; yourRole?: string }
interface LogRow { id: string; who: string; email: string; workspace: string; reason: string; startedAt: string; endedAt?: string; endReason?: string }

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

async function post(url: string, body: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && json.ok !== false, error: json.error };
  } catch {
    return { ok: false, error: "Couldn't reach Bob. Check your connection and try again." };
  }
}

export function SupportConsole({ user, hours, current, workspaces, log }: { user: { name: string; email: string }; hours: number; current: { orgId: string; name: string } | null; workspaces: Workspace[]; log: LogRow[] }) {
  const [orgId, setOrgId] = React.useState(workspaces.find((w) => w.live)?.id ?? workspaces[0]?.id ?? "");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const memberOf = workspaces.filter((w) => w.youAreMember);

  const enter = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("enter");
    setError(null);
    const r = await post("/api/support/enter", { orgId, reason });
    if (r.ok) return void (window.location.href = "/");
    setError(r.error ?? "Couldn't open the workspace.");
    setBusy(null);
  };
  const leave = async (w: Workspace) => {
    if (!window.confirm(`Leave ${w.name}'s team? You'll disappear from their team, diary and lists. You can still open the workspace for support, and each visit is logged in their Activity.`)) return;
    setBusy(w.id);
    setError(null);
    const r = await post("/api/support/leave", { orgId: w.id });
    if (r.ok) return void window.location.reload();
    setError(r.error ?? "Couldn't leave the team.");
    setBusy(null);
  };
  const signOut = async () => {
    await post("/api/auth/logout", {});
    window.location.href = "/login";
  };
  const exit = async () => {
    setBusy("exit");
    await post("/api/support/exit", {});
    setNotice("Support session ended.");
    window.location.reload();
  };

  return (
    <main className="min-h-dvh bg-background px-4 pb-12 pt-[max(2rem,env(safe-area-inset-top))]">
      <div className="mx-auto w-full max-w-2xl">
        <div className="flex items-center justify-between gap-3">
          <BobLogo height={26} tone="dark" />
          <Button variant="ghost" size="sm" onClick={() => void signOut()}><LogOut /> Sign out</Button>
        </div>
        <h1 className="mt-8 flex items-center gap-2 text-[24px] font-bold tracking-tight"><ShieldCheck className="size-6 text-copper-500" aria-hidden /> Cresaro support</h1>
        <p className="t-meta mt-1">Signed in as {user.name} ({user.email}), a Cresaro platform administrator.</p>

        {current ? (
          <div role="status" className="panel mt-5 flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-[15px]">You have support access to <strong>{current.name}</strong> open in this browser.</p>
            <div className="flex gap-2">
              <Button size="sm" asChild><Link href="/home">Back to {current.name}</Link></Button>
              <Button size="sm" variant="secondary" disabled={busy === "exit"} onClick={() => void exit()}>End support session</Button>
            </div>
          </div>
        ) : null}
        {notice ? <p role="status" className="mt-3 text-[15px]">{notice}</p> : null}

        <form onSubmit={enter} className="panel mt-5 space-y-4 p-5">
          <div>
            <h2 className="t-section">Open a workspace for support</h2>
            <p className="t-meta mt-1">You won&apos;t be added to their team. The visit lasts up to {hours} hours, you act with owner permissions, and the visit, its reason and everything you change are recorded in the business&apos;s Activity, which its owners can see.</p>
          </div>
          <Field label="Workspace" htmlFor="sup-org">
            <NativeSelect id="sup-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>{w.name}{w.live ? "" : " (demo)"} · {w.owners} owner{w.owners === 1 ? "" : "s"} signed up{w.pendingOwners ? `, ${w.pendingOwners} still to set up` : ""}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Reason" htmlFor="sup-reason" hint="For example: “Luke asked for help setting up prices (call, 3 Dec)”. Shown to the business's owners.">
            <Input id="sup-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error ? <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-[15px] text-danger-fg ring-1 ring-red-500/25">{error}</p> : null}
          <Button type="submit" disabled={!!busy || reason.trim().length < 5 || !orgId}>
            {busy === "enter" ? <Loader2 className="animate-spin" /> : <ArrowRight />} Open for support
          </Button>
        </form>

        {memberOf.length ? (
          <section className="panel mt-5 p-5">
            <h2 className="t-section">Businesses where you&apos;re on the team</h2>
            <p className="t-meta mt-1">Cresaro staff shouldn&apos;t normally be team members: members show in the diary, availability and assignment lists. Leave the team and use support access instead.</p>
            <ul className="mt-3 divide-y divide-line">
              {memberOf.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="text-[15px]"><strong>{w.name}</strong> · you&apos;re {w.yourRole === "owner" ? "an owner" : w.yourRole === "office" ? "an admin" : "a member"}{w.yourRole === "owner" && w.owners < 2 && !w.pendingOwners ? " (its only owner, so you can't leave yet)" : w.yourRole === "owner" && w.owners < 2 ? ` (its other owner${w.pendingOwners === 1 ? " hasn't" : "s haven't"} set up their login yet; their link stays valid)` : ""}</span>
                  <Button size="sm" variant="secondary" disabled={!!busy || (w.yourRole === "owner" && w.owners < 2 && !w.pendingOwners)} onClick={() => void leave(w)}>
                    {busy === w.id ? <Loader2 className="animate-spin" /> : <UserMinus />} Leave team, keep support access
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="panel mt-5 p-5">
          <h2 className="t-section">Recent support access</h2>
          {log.length ? (
            <ul className="mt-3 divide-y divide-line">
              {log.map((l) => (
                <li key={l.id} className="py-2.5 text-[14.5px]">
                  <p><strong>{l.who}</strong> · {l.workspace} · {when(l.startedAt)}{l.endedAt ? ` – ${when(l.endedAt)}` : " (open or timed out)"}</p>
                  <p className="text-muted-foreground">{l.reason}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t-meta mt-2">No support visits yet.</p>
          )}
        </section>
      </div>
    </main>
  );
}
