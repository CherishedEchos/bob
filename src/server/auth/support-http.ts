import "server-only";
import type { NextRequest } from "next/server";
import { PLATFORM_COOKIE, SESSION_COOKIE, platformUserFromToken } from "./session";
import { platformUserFromSession, type PlatformUser } from "./support";

/** The Cresaro platform administrator making this request (platform cookie, or a session of theirs). */
export function platformUserFromRequest(req: NextRequest): PlatformUser | null {
  return platformUserFromToken(req.cookies.get(PLATFORM_COOKIE)?.value) ?? platformUserFromSession(req.cookies.get(SESSION_COOKIE)?.value);
}
