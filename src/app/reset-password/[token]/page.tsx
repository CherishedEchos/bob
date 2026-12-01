"use client";

/** Choose a new password with a reset link (works once, expires after 60 minutes). */
import * as React from "react";
import { useParams } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { BobLogo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export default function ResetPasswordPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = React.useState<{ valid: boolean; email?: string } | null>(null);
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    fetch(`/api/auth/reset?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => setError("Couldn't check this link. Check your connection and reload."));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError("Choose a password of at least 8 characters.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password }) });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; next?: string };
      if (!res.ok || !body.ok) {
        setError(body.error ?? "Couldn't change your password.");
        setBusy(false);
        return;
      }
      window.location.href = body.next === "/support" ? "/support" : "/";
    } catch {
      setError("Couldn't reach Bob. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center bg-background px-4 pb-10 pt-[max(2rem,env(safe-area-inset-top))]">
      <BobLogo height={28} tone="dark" />
      <div className="panel mt-8 w-full max-w-md p-5 sm:p-6">
        {!info && !error ? (
          <p className="flex items-center gap-2 text-muted-foreground" aria-live="polite">
            <Loader2 className="size-4 animate-spin" /> Checking your link…
          </p>
        ) : null}
        {info && !info.valid ? (
          <>
            <h1 className="t-section">This link has expired or has already been used</h1>
            <p className="t-meta mt-1">Reset links work once, for 60 minutes. Ask for a new one.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild><a href="/forgot-password">Get a new link</a></Button>
              <Button asChild variant="secondary"><a href="/login">Go to sign in</a></Button>
            </div>
          </>
        ) : null}
        {info?.valid ? (
          <form onSubmit={submit} noValidate className="space-y-4">
            <div>
              <h1 className="text-[22px] font-bold leading-tight tracking-tight">Choose a new password</h1>
              <p className="t-meta mt-1">You&apos;ll be signed out on any other devices, then signed in here.</p>
            </div>
            <Field label="Email" htmlFor="rp-email">
              <Input id="rp-email" value={info.email ?? ""} readOnly autoComplete="username" className="bg-message" />
            </Field>
            <Field label="New password" htmlFor="rp-pass" hint="At least 8 characters.">
              <Input id="rp-pass" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} />
            </Field>
            {error ? (
              <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-[15px] text-danger-fg ring-1 ring-red-500/25">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />} {busy ? "Saving…" : "Save and sign in"}
            </Button>
          </form>
        ) : null}
        {error && !info ? (
          <p role="alert" className="text-[15px] text-danger-fg">
            {error}
          </p>
        ) : null}
      </div>
    </main>
  );
}
