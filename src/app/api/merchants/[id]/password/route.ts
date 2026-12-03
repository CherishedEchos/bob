import { NextResponse } from "next/server";
import { authed, fromResult } from "@/server/http";
import { revealMerchantPassword } from "@/server/services/merchants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Never cached anywhere: browser, proxy or CDN. */
const NO_CACHE = { "Cache-Control": "no-store, no-cache, must-revalidate, private, max-age=0", Pragma: "no-cache", Expires: "0" };

/**
 * Reveal or copy one merchant's saved password. Admins only, never in support sessions
 * (enforced in revealMerchantPassword). POST so it is never prefetched or cached.
 */
export const POST = authed(async (req, ctx, params) => {
  const body = (await req.json().catch(() => ({}))) as { purpose?: unknown };
  const r = revealMerchantPassword(ctx, String(params.id ?? ""), body.purpose === "copy" ? "copy" : "view");
  if (r.ok) return NextResponse.json({ ok: true, password: r.value.password }, { headers: NO_CACHE });
  const res = fromResult(r) as NextResponse;
  for (const [k, v] of Object.entries(NO_CACHE)) res.headers.set(k, v);
  return res;
});
