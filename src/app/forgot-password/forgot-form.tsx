"use client";

import * as React from "react";
import { ArrowLeft, Loader2, Mail } from "lucide-react";
import { BobLogo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function ForgotForm({ emailOn }: { emailOn: boolean }) {
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter the email address you sign in with.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim() }) });
      if (!res.ok) throw new Error();
      setDone(true);
    } catch {
      setError("Couldn't reach Bob. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center bg-background px-4 pb-10 pt-[max(2rem,env(safe-area-inset-top))]">
      <BobLogo height={28} tone="dark" />
      <div className="panel mt-8 w-full max-w-md p-5 sm:p-6">
        <h1 className="text-[22px] font-bold leading-tight tracking-tight">Reset your password</h1>
        {!emailOn ? (
          <>
            <p className="t-meta mt-2">Password reset emails aren&apos;t switched on for Bob yet. Contact Cresaro and we&apos;ll send you a secure link to choose a new password.</p>
            <Button asChild variant="secondary" className="mt-5">
              <a href="/login"><ArrowLeft /> Back to sign in</a>
            </Button>
          </>
        ) : done ? (
          <div role="status">
            <p className="mt-3 flex items-start gap-2 text-[15.5px]">
              <Mail className="mt-0.5 size-[18px] shrink-0 text-accent" aria-hidden />
              <span>If <strong>{email.trim()}</strong> has a Bob login, we&apos;ve emailed it a link to choose a new password. The link works once, for 60 minutes.</span>
            </p>
            <p className="t-meta mt-3">Nothing there after a few minutes? Check your spam or junk folder, and that you typed the email you sign in with.</p>
            <Button asChild variant="secondary" className="mt-5">
              <a href="/login"><ArrowLeft /> Back to sign in</a>
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-2 space-y-4">
            <p className="t-meta">Enter the email you sign in with and we&apos;ll email you a link to choose a new password.</p>
            <Field label="Email" htmlFor="fp-email">
              <Input id="fp-email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error} />
            </Field>
            {error ? (
              <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-[15px] text-danger-fg ring-1 ring-red-500/25">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Mail />} {busy ? "Sending…" : "Email me a reset link"}
            </Button>
            <p className="text-center">
              <a href="/login" className="text-[14px] font-medium text-muted-foreground hover:text-foreground">Back to sign in</a>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
