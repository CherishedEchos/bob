import { NextResponse, type NextRequest } from "next/server";
import { checkOrigin, errorResponse, publicOrigin, readJson } from "@/server/http";
import { requestPasswordReset } from "@/server/auth/reset";

export const runtime = "nodejs";

/** Ask for a password reset link. Always the same answer, so it never reveals who has a login. */
export async function POST(req: NextRequest) {
  try {
    checkOrigin(req);
    const body = await readJson(req);
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    await requestPasswordReset(body.email, publicOrigin(req), ip);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
