/**
 * Password reset for Cresaro platform administrators, who needn't belong to any
 * business: they get the email, it isn't recorded against any customer, and
 * afterwards they land on Cresaro support — never in a customer's workspace.
 * Everyone else still needs a live business. Fictional people.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb } from "./helpers";
import { getDb } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { authenticate, platformUserFromToken } from "@/server/auth/session";
import { completePasswordReset, requestPasswordReset } from "@/server/auth/reset";

const ORIGIN = "https://bob.test";
function fakeMail() {
  const sent: { to: string[]; subject: string; text: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{"id":"m"}', { status: 200 }); }));
  return sent;
}
const addUser = (id: string, email: string) =>
  getDb().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(id, email, "Casey", hashPassword("old-pass-123"), new Date().toISOString());

beforeEach(() => {
  freshDb();
  process.env.BOB_MAIL_TRANSPORT = "resend";
  process.env.RESEND_API_KEY = "k";
  process.env.BOB_MAIL_FROM = "Bob <x@bob.test>";
  process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ["BOB_MAIL_TRANSPORT", "RESEND_API_KEY", "BOB_MAIL_FROM", "BOB_PLATFORM_ADMINS"]) delete process.env[k];
});

describe("Password reset for Cresaro platform administrators", () => {
  it("sends the email, records it against no customer, and signs them in to Cresaro support", async () => {
    const sent = fakeMail();
    addUser("usr_staff", "staff@cresaro.example");
    const outboxBefore = (getDb().prepare("SELECT COUNT(*) AS n FROM outbox").get() as { n: number }).n;
    expect(await requestPasswordReset("Staff@Cresaro.example", ORIGIN, "1.1.1.1")).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("Reset your Bob password");
    const link = sent[0].text.match(/https:\/\/bob\.test\/reset-password\/(\S+)/)![1];
    // Not written to any business's outbox.
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM outbox").get() as { n: number }).n).toBe(outboxBefore);
    const done = completePasswordReset(link, "new-pass-456");
    expect(done).toMatchObject({ ok: true, platform: true });
    if (!done.ok) throw new Error();
    expect(platformUserFromToken(done.token)?.email).toBe("staff@cresaro.example");
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = 'usr_staff'").get()).toEqual({ n: 0 }); // no customer session
    expect(authenticate("staff@cresaro.example", "new-pass-456")).toMatchObject({ ok: true, platform: true });
  });

  it("someone with no business who isn't a platform admin still gets nothing", async () => {
    const sent = fakeMail();
    addUser("usr_nobody", "nobody@example.com");
    expect(await requestPasswordReset("nobody@example.com", ORIGIN, "2.2.2.2")).toBe("no_account");
    expect(sent).toHaveLength(0);
  });

  it("removing someone from BOB_PLATFORM_ADMINS stops their resets", async () => {
    const sent = fakeMail();
    addUser("usr_staff", "staff@cresaro.example");
    process.env.BOB_PLATFORM_ADMINS = "";
    expect(await requestPasswordReset("staff@cresaro.example", ORIGIN, "3.3.3.3")).toBe("no_account");
    expect(sent).toHaveLength(0);
  });
});
