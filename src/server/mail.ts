import "server-only";
/**
 * System emails from Bob itself (team invitations), as opposed to customer
 * emails, which only ever go through the business's own connected mailbox.
 *
 * Delivery is honest: every attempt is written to the `outbox` table with what
 * really happened, and the UI shows exactly that.
 *  - "sent": the provider accepted it (we never claim more than that).
 *  - "failed": the provider refused it or couldn't be reached; the UI offers a retry.
 *  - "not_configured": no email provider is set up on this server (or it's a
 *    sample workspace), so nothing left Bob. The person who invited copies the
 *    link and sends it themselves.
 *
 * Configuration (server environment):
 *  - BOB_MAIL_TRANSPORT=resend, RESEND_API_KEY, BOB_MAIL_FROM ("Bob <invites@your-domain>")
 *  - BOB_MAIL_ALLOWED_RECIPIENTS (optional, for development and staging): a
 *    comma-separated list of addresses or @domains. Anything else is refused
 *    and recorded as failed, so test invites can never reach a real person.
 *  - RESEND_API_URL (tests only): point at a local stand-in.
 *
 * Message bodies are stored with the invite link removed: the link is a
 * credential and is only ever shown to the person who created it.
 */
import { getDb } from "@/server/db";
import { uid } from "@/lib/utils";

export type MailStatus = "sent" | "failed" | "not_configured";

export interface SystemEmail {
  /** The business the email belongs to; null for Cresaro staff (never recorded against a customer). */
  orgId: string | null;
  /** Sample workspaces never send real email. */
  sample: boolean;
  kind: "invite" | "password_reset";
  refId?: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** The text as stored in the outbox (secrets removed). */
  storedText: string;
  createdBy?: string;
}

export interface MailResult {
  status: MailStatus;
  error?: string;
  outboxId: string;
}

export function mailTransport(): "resend" | null {
  const t = (process.env.BOB_MAIL_TRANSPORT ?? "").trim().toLowerCase();
  if (t === "resend" && process.env.RESEND_API_KEY && process.env.BOB_MAIL_FROM) return "resend";
  return null;
}

/** For Settings and the Cresaro admin: is real email delivery set up, and is it restricted? */
export function mailStatus(): { configured: boolean; transport: string | null; restrictedTo: string[] } {
  return { configured: !!mailTransport(), transport: mailTransport(), restrictedTo: allowList() };
}

function allowList(): string[] {
  return (process.env.BOB_MAIL_ALLOWED_RECIPIENTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function recipientAllowed(to: string, list = allowList()): boolean {
  if (!list.length) return true;
  const addr = to.trim().toLowerCase();
  return list.some((rule) => (rule.startsWith("@") ? addr.endsWith(rule) : addr === rule));
}

function record(m: SystemEmail, transport: string, status: MailStatus, error?: string, providerId?: string): string {
  // Cresaro staff emails (no business) are not stored in any customer's outbox; the server log has the outcome.
  if (!m.orgId) {
    console.log(`[bob] System email (${m.kind}) to ${m.to.replace(/^(.)[^@]*@/, "$1***@")}: ${status}${error ? ` — ${error}` : ""}`);
    return "";
  }
  const id = uid("out");
  getDb()
    .prepare("INSERT INTO outbox (id, org_id, kind, ref_id, to_address, subject, body, transport, status, error, provider_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, m.orgId, m.kind, m.refId ?? null, m.to, m.subject, m.storedText, transport, status, error ?? null, providerId ?? null, m.createdBy ?? null, new Date().toISOString());
  return id;
}

export async function sendSystemEmail(m: SystemEmail): Promise<MailResult> {
  const transport = mailTransport();
  if (m.sample) return { status: "not_configured", error: "Sample workspace: no email is sent.", outboxId: record(m, "none", "not_configured", "Sample workspace") };
  if (!transport) return { status: "not_configured", error: "Email delivery isn't set up on this server.", outboxId: record(m, "none", "not_configured") };
  if (!recipientAllowed(m.to)) {
    const error = "Not sent: this server only emails its test recipients.";
    return { status: "failed", error, outboxId: record(m, transport, "failed", error) };
  }
  try {
    const res = await fetch(process.env.RESEND_API_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.BOB_MAIL_FROM, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      const error = `The email service refused it (${res.status}${body.message ? `: ${String(body.message).slice(0, 160)}` : ""}).`;
      return { status: "failed", error, outboxId: record(m, transport, "failed", error) };
    }
    return { status: "sent", outboxId: record(m, transport, "sent", undefined, body.id) };
  } catch (e) {
    const error = `Couldn't reach the email service${e instanceof Error && e.name === "TimeoutError" ? " (timed out)" : ""}. Try again.`;
    return { status: "failed", error, outboxId: record(m, transport, "failed", error) };
  }
}

/** The latest delivery attempt for each reference (e.g. invite id). */
export function latestDeliveries(orgId: string): Map<string, { status: MailStatus; error?: string; at: string }> {
  const rows = getDb()
    .prepare("SELECT ref_id, status, error, created_at FROM outbox WHERE org_id = ? AND ref_id IS NOT NULL ORDER BY created_at")
    .all(orgId) as { ref_id: string; status: MailStatus; error: string | null; created_at: string }[];
  const out = new Map<string, { status: MailStatus; error?: string; at: string }>();
  for (const r of rows) out.set(r.ref_id, { status: r.status, error: r.error ?? undefined, at: r.created_at });
  return out;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Bob's email layout: Bob's mark and name at the top, one clear button, the
 * link written out underneath (for mail apps that block buttons), and a quiet
 * footer. Inline styles and a PNG logo only, so it looks right in Gmail,
 * Outlook and phone mail apps. Light background, readable in dark mode.
 */
export function brandedEmailHtml(a: { origin: string; preheader: string; paragraphs: string[]; button: { label: string; url: string }; footnote: string; footer: string }): string {
  const logo = `${a.origin.replace(/\/$/, "")}/icons/icon-192.png`;
  const p = (t: string) => `<p style="margin:0 0 16px">${t}</p>`;
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Bob</title></head>
<body style="margin:0;padding:0;background:#f4f2ee">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(a.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ee"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 18px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle"><img src="${esc(logo)}" width="36" height="36" alt="" style="display:block;border:0;border-radius:9px"></td>
<td style="vertical-align:middle;padding-left:10px;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:22px;font-weight:700;letter-spacing:-0.02em;color:#18181b">Bob</td>
</tr></table></td></tr>
<tr><td style="background:#ffffff;border:1px solid #e7e4de;border-radius:14px;padding:28px 28px 8px;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#1d1b19">
${a.paragraphs.map(p).join("\n")}
<p style="margin:8px 0 24px"><a href="${esc(a.button.url)}" style="display:inline-block;background:#e4752f;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;padding:13px 22px;border-radius:10px">${esc(a.button.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#6b6560">Button not working? Copy this link into your browser:<br><a href="${esc(a.button.url)}" style="color:#b85a1f;word-break:break-all">${esc(a.button.url)}</a></p>
<p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:#6b6560">${esc(a.footnote)}</p>
</td></tr>
<tr><td style="padding:16px 4px 0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12.5px;line-height:1.5;color:#8a8a8f">${esc(a.footer)}<br>Bob — you do the work, Bob does the admin. Powered by Cresaro.</td></tr>
</table></td></tr></table></body></html>`;
}

const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
};

/** The invitation email: names the business and who invited them. Plain and short. */
export function inviteEmail(a: { businessName: string; inviterName: string; personName: string; url: string; expiresAt: string; existingAccount: boolean; myWorkOnly: boolean; access?: "staff" | "owner" }): { subject: string; text: string; html: string; storedText: string } {
  const until = new Date(a.expiresAt).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });
  const subject = `${a.inviterName} has invited you to ${a.businessName} on Bob`;
  const what =
    a.access === "staff"
      ? `You'll have staff access to ${a.businessName} in Bob: the calendar, projects, enquiries, customers, tasks, materials, photos and documents, and Ask Bob.`
      : a.access === "owner"
        ? `You'll be an admin of ${a.businessName} in Bob, with full access to the business, including money, settings and the team.`
        : a.myWorkOnly
          ? "You'll see the projects you're booked on: dates, times, the site address, directions and what to know when you arrive. You can add progress photos and updates from your phone."
          : `You'll be able to see and manage ${a.businessName}'s work in Bob.`;
  const how = a.existingAccount ? "You already have a Bob login with this email. Open the link and sign in with your usual password to accept." : "Open the link on your phone and choose a password. That's it.";
  const footnote = `The link works once, only for this email address, until ${until}. If you weren't expecting this, you can ignore it.`;
  const lines = (link: string) => [
    `Hi ${a.personName.split(/\s+/)[0]},`,
    "",
    `${a.inviterName} at ${a.businessName} has invited you to Bob.`,
    "",
    what,
    "",
    how,
    "",
    link,
    "",
    footnote,
    "",
    `${a.businessName}, via Bob`,
  ];
  const text = lines(a.url).join("\n");
  const storedText = lines("[invite link — shown only to the person who sent it]").join("\n");
  const html = brandedEmailHtml({
    origin: originOf(a.url),
    preheader: `${a.inviterName} has invited you to ${a.businessName} on Bob.`,
    paragraphs: [
      `Hi ${esc(a.personName.split(/\s+/)[0])},`,
      `<strong>${esc(a.inviterName)}</strong> at <strong>${esc(a.businessName)}</strong> has invited you to Bob.`,
      esc(what),
      esc(how),
    ],
    button: { label: a.existingAccount ? "Accept the invite" : "Set up your account", url: a.url },
    footnote,
    footer: `Sent by Bob on behalf of ${a.businessName}.`,
  });
  return { subject, text, html, storedText };
}

/** The password reset email. Says nothing about the account beyond the email it was sent to. */
export function passwordResetEmail(a: { name: string; url: string; minutes: number }): { subject: string; text: string; html: string; storedText: string } {
  const subject = "Reset your Bob password";
  const footnote = `The link works once and expires in ${a.minutes} minutes. If you didn't ask to reset your password, ignore this email: your password stays the same.`;
  const lines = (link: string) => [`Hi ${a.name.split(/\s+/)[0]},`, "", "Someone (hopefully you) asked to reset your Bob password. Open this link to choose a new one:", "", link, "", footnote, "", "Bob"];
  return {
    subject,
    text: lines(a.url).join("\n"),
    storedText: lines("[reset link — never stored]").join("\n"),
    html: brandedEmailHtml({
      origin: originOf(a.url),
      preheader: "Choose a new password for Bob.",
      paragraphs: [`Hi ${esc(a.name.split(/\s+/)[0])},`, "Someone (hopefully you) asked to reset your Bob password. Use the button below to choose a new one."],
      button: { label: "Choose a new password", url: a.url },
      footnote,
      footer: "You're getting this because a password reset was requested for your Bob login.",
    }),
  };
}
