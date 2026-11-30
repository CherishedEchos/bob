import { mailTransport } from "@/server/mail";
import { ForgotForm } from "./forgot-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reset your password · Bob" };

/** "Forgotten your password?" Says plainly when reset emails aren't switched on yet. */
export default function ForgotPasswordPage() {
  return <ForgotForm emailOn={!!mailTransport()} />;
}
