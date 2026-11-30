import { NextResponse, type NextRequest } from "next/server";
import { PLATFORM_COOKIE, SESSION_COOKIE, destroyPlatformSession, destroySession } from "@/server/auth/session";
import { endSupport } from "@/server/auth/support";
import { checkOrigin, errorResponse } from "@/server/http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    checkOrigin(req);
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    if (token && !endSupport(token, "Signed out")) destroySession(token);
    const platform = req.cookies.get(PLATFORM_COOKIE)?.value;
    if (platform) destroyPlatformSession(platform);
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, "", { path: "/", expires: new Date(0) });
    res.cookies.set(PLATFORM_COOKIE, "", { path: "/", expires: new Date(0) });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
