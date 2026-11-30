import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, cookieOptions } from "@/server/auth/session";
import { endSupport, startSupport } from "@/server/auth/support";
import { platformUserFromRequest } from "@/server/auth/support-http";
import { checkOrigin, errorResponse, readJson } from "@/server/http";

export const runtime = "nodejs";

/** Cresaro staff: open a customer's workspace for support (reason required, logged, time-limited). */
export async function POST(req: NextRequest) {
  try {
    checkOrigin(req);
    const user = platformUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await readJson(req);
    const r = startSupport(user, body.orgId, body.reason);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
    // Any earlier support visit in this browser ends first, so each visit is logged on its own.
    endSupport(req.cookies.get(SESSION_COOKIE)?.value, "Opened another workspace");
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, r.value.token, cookieOptions(r.value.expires));
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
