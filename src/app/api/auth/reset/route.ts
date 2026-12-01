import { NextResponse, type NextRequest } from "next/server";
import { PLATFORM_COOKIE, SESSION_COOKIE, cookieOptions } from "@/server/auth/session";
import { checkOrigin, errorResponse, readJson } from "@/server/http";
import { completePasswordReset, resetInfo } from "@/server/auth/reset";

export const runtime = "nodejs";

/** Is this reset link usable? (?token=…) */
export async function GET(req: NextRequest) {
  return NextResponse.json(resetInfo(req.nextUrl.searchParams.get("token") ?? ""), { headers: { "Cache-Control": "no-store" } });
}

/** Choose a new password with a reset link; signs this browser in. */
export async function POST(req: NextRequest) {
  try {
    checkOrigin(req);
    const body = await readJson(req);
    const r = completePasswordReset(typeof body.token === "string" ? body.token : "", body.password);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error, fieldErrors: "field" in r && r.field ? { password: r.error } : undefined }, { status: r.status });
    if (r.platform) {
      const res = NextResponse.json({ ok: true, next: "/support" });
      res.cookies.set(PLATFORM_COOKIE, r.token, cookieOptions(r.expires));
      return res;
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, r.token, cookieOptions(r.expires));
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
