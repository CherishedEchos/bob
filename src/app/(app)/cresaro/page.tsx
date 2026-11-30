import { notFound } from "next/navigation";
import { getContext } from "@/server/auth/session";
import { isPlatformAdmin } from "@/server/auth/platform";
import CresaroAdmin from "./cresaro-admin";

export const dynamic = "force-dynamic";

/**
 * Cresaro administration (AI usage and costs, models, backups). Checked on the
 * server: anyone who isn't a Cresaro platform administrator (BOB_PLATFORM_ADMINS)
 * gets "not found", including customer owners. The APIs behind it check too.
 */
export default async function CresaroPage() {
  const ctx = await getContext();
  if (!ctx || !isPlatformAdmin(ctx)) notFound();
  return <CresaroAdmin />;
}
