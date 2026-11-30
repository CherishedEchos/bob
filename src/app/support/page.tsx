import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PLATFORM_COOKIE, SESSION_COOKIE, contextFromToken, platformUserFromToken } from "@/server/auth/session";
import { platformUserFromSession, recentSupportAccess, supportWorkspaces, SUPPORT_HOURS } from "@/server/auth/support";
import { SupportConsole } from "./support-console";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cresaro support · Bob" };

/** Cresaro staff only: choose a customer's workspace to open for support. Everyone else gets sign-in. */
export default async function SupportPage() {
  const jar = await cookies();
  const session = jar.get(SESSION_COOKIE)?.value;
  const user = platformUserFromToken(jar.get(PLATFORM_COOKIE)?.value) ?? platformUserFromSession(session);
  if (!user) redirect("/login");
  const ctx = contextFromToken(session);
  return (
    <SupportConsole
      user={{ name: user.name, email: user.email }}
      hours={SUPPORT_HOURS}
      current={ctx?.support ? { orgId: ctx.orgId, name: ctx.org.name } : null}
      workspaces={supportWorkspaces(user)}
      log={recentSupportAccess(25)}
    />
  );
}
