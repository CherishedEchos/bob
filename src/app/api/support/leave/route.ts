import { NextResponse, type NextRequest } from "next/server";
import { PLATFORM_COOKIE, cookieOptions, createPlatformSession, membershipsFor } from "@/server/auth/session";
import { leaveTeamForSupport } from "@/server/auth/support";
import { platformUserFromRequest } from "@/server/auth/support-http";
import { checkOrigin, errorResponse, readJson } from "@/server/http";

export const runtime = "nodejs";

/** Cresaro staff: step out of a business's team and keep support access instead. */
export async function POST(req: NextRequest) {
  try {
    checkOrigin(req);
    const user = platformUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await readJson(req);
    const r = leaveTeamForSupport(user, body.orgId);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
    // Keep them signed in to /support even if that was their only business.
    const res = NextResponse.json({ ok: true, value: r.value, stillMember: membershipsFor(user.id).length > 0 });
    if (!req.cookies.get(PLATFORM_COOKIE)?.value) {
      const p = createPlatformSession(user.id);
      res.cookies.set(PLATFORM_COOKIE, p.token, cookieOptions(p.expires));
    }
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
