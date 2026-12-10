import { LoginForm } from "./login-form";
import { DEMO_PASSWORD, selectedDemoOrgs } from "@/server/db/seed";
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
  const orgs = selectedDemoOrgs();
  const demo = showDemo
    ? [
        ...(orgs.includes("oakline") ? [{ group: "Oakline Flooring — fictional flooring preview", accounts: [
          { email: "matt@oakline.example", label: "Matt Ellison · Owner" },
          { email: "grace@oakline.example", label: "Grace Whitlow · Office" },
          { email: "ryo@oakline.example", label: "Ryo Tanaka · Staff" },
          { email: "lewis@lg-screeding.example", label: "Lewis Grant · subcontractor (Staff)" },
        ] }] : []),
        ...(orgs.includes("kestrel") ? [{ group: "Kestrel Build Co — fictional construction business", accounts: [
          { email: "hannah@kestrel-build.example", label: "Hannah Reid · Owner" },
          { email: "tom@kestrel-build.example", label: "Tom Avery · Staff" },
        ] }] : []),
        ...(orgs.includes("ninety3") ? [{ group: "Ninety3 Carpentry & Build — pilot workspace (sample data)", accounts: [
          ...(own.luke ? [] : [{ email: "owner@ninety3.example", label: "Luke · Admin" }]),
          ...(own.ryan ? [] : [{ email: "office@ninety3.example", label: "Ryan · Admin" }]),
          { email: "site@ninety3.example", label: "Staff (no money access)" },
          { email: "sam@so-plastering.example", label: "Sam Okoro · subcontractor (Staff)" },
        ] }] : []),
        ...(orgs.includes("ridgeway") ? [{ group: "Ridgeway Build & Joinery — fictional demo business", accounts: [
          { email: "alex@ridgeway.example", label: "Alex Morgan · Owner" },
          { email: "priya@ridgeway.example", label: "Priya Shah · Office" },
          { email: "sam@ridgeway.example", label: "Sam Carter · Staff" },
          { email: "dan@price-plastering.example", label: "Dan Price · subcontractor (Staff)" },
        ] }] : []),
      ]
    : [];
  return <LoginForm demo={demo} demoPassword={showDemo ? DEMO_PASSWORD : undefined} />;
}
