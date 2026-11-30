import { LoginForm } from "./login-form";
import { DEMO_PASSWORD } from "@/server/db/seed";
import { getContext } from "@/server/auth/session";
import { demoAccountsConfigured } from "@/server/db/demo-accounts";
import { redirect } from "next/navigation";
import { demoWorkspacesEnabled, getDb } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Sign-in. Demo accounts (fictional businesses only) are listed unless
 * BOB_SHOW_DEMO_LOGINS=false — turn that off before any real data is added.
 */
export default async function LoginPage() {
  // Open the database on every server start-up. Render's health check loads
  // this page every few seconds from boot, so start-up work — migrations and
  // creating the workspaces in BOB_WORKSPACES_FILE, which prints their
  // account-setup links to the log — happens straight after each deploy.
  // (Without it, nothing opened the database until someone signed in.)
  getDb();
  if (await getContext()) redirect("/");
  // Never offered on a live-only server (no demo workspaces exist there).
  const showDemo = process.env.BOB_SHOW_DEMO_LOGINS !== "false" && demoWorkspacesEnabled();
  // Luke and Ryan sign in with their own credentials once they're configured; no shared-password button for them.
  const own = demoAccountsConfigured();
  const demo = showDemo
    ? [
        { group: "Ninety3 Carpentry & Build — pilot workspace (sample data)", accounts: [
          ...(own.luke ? [] : [{ email: "owner@ninety3.example", label: "Luke · Owner" }]),
          ...(own.ryan ? [] : [{ email: "office@ninety3.example", label: "Ryan · Admin" }]),
          { email: "site@ninety3.example", label: "Site team (no money access)" },
          { email: "sam@so-plastering.example", label: "Sam Okoro · subcontractor (My work only)" },
        ] },
        { group: "Ridgeway Build & Joinery — fictional demo business", accounts: [
          { email: "alex@ridgeway.example", label: "Alex Morgan · Owner" },
          { email: "priya@ridgeway.example", label: "Priya Shah · Office" },
          { email: "sam@ridgeway.example", label: "Sam Carter · Site team" },
          { email: "dan@price-plastering.example", label: "Dan Price · subcontractor (My work only)" },
        ] },
      ]
    : [];
  return <LoginForm demo={demo} demoPassword={showDemo ? DEMO_PASSWORD : undefined} />;
}
