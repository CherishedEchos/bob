import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/auth/session";
import { endSupport } from "@/server/auth/support";
import { checkOrigin, errorResponse } from "@/server/http";

export const runtime = "nodejs";

/** Leave the workspace you opened for support (logged). */
export async function POST(req: NextRequest) {
  try {
    checkOrigin(req);
    const ended = endSupport(req.cookies.get(SESSION_COOKIE)?.value, "Exited");
    const res = NextResponse.json({ ok: true, ended });
    if (ended) res.cookies.set(SESSION_COOKIE, "", { path: "/", expires: new Date(0) });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
