/** Tender stages, shared by the list and detail screens (mirrors src/server/services/pricing.ts). */
import type { Enquiry, Quote } from "@/lib/types";

export type Stage = "to_visit" | "to_price" | "quote_sent";
export const STAGE_LABEL: Record<Stage, string> = { to_visit: "Site visit", to_price: "To price", quote_sent: "Priced" };
export const STAGE_TONE: Record<Stage, string> = { to_visit: "bg-sky-50 text-sky-800", to_price: "bg-amber-50 text-amber-800", quote_sent: "bg-emerald-50 text-emerald-800" };

export function pricingStageOf(e: Pick<Enquiry, "id" | "status">, quotes: Pick<Quote, "enquiryId" | "status">[]): Stage {
  if (e.status === "quoted" || quotes.some((q) => q.enquiryId === e.id && (q.status === "sent" || q.status === "accepted"))) return "quote_sent";
  if (e.status === "quote_required") return "to_price";
  return "to_visit";
}

/** An open tender (not yet won or lost). */
export const onPricingStage = (e: Pick<Enquiry, "status" | "pricingAt" | "jobId">) =>
  !e.jobId && e.status !== "won" && e.status !== "lost" && (!!e.pricingAt || ["site_visit", "quote_required", "quoted"].includes(e.status));

/** A lost tender, kept under Lost for reference. */
export const isLostTender = (e: Pick<Enquiry, "id" | "status" | "pricingAt" | "jobId">, quotes: Pick<Quote, "enquiryId">[]) =>
  !e.jobId && e.status === "lost" && (!!e.pricingAt || quotes.some((q) => q.enquiryId === e.id));

/** Where a tender sits on the Tenders page. Won tenders are live projects, so they never appear here. */
export type TenderStatus = "to_visit" | "to_price" | "priced" | "lost";
export function tenderStatusOf(e: Pick<Enquiry, "id" | "status">, quotes: Pick<Quote, "enquiryId" | "status">[]): TenderStatus {
  if (e.status === "lost") return "lost";
  const st = pricingStageOf(e, quotes);
  return st === "quote_sent" ? "priced" : st;
}
export const TENDER_LABEL: Record<TenderStatus, string> = { to_visit: "Site visit", to_price: "To price", priced: "Priced", lost: "Lost" };
export const TENDER_TONE: Record<TenderStatus, string> = { to_visit: "bg-sky-50 text-sky-800", to_price: "bg-amber-50 text-amber-800", priced: "bg-emerald-50 text-emerald-800", lost: "bg-surface-3 text-muted-foreground" };
/** Dot colour for the dot-and-label status (visual only). */
export const TENDER_DOT: Record<TenderStatus, "blue" | "amber" | "green" | "neutral"> = { to_visit: "blue", to_price: "amber", priced: "green", lost: "neutral" };

/** The four tabs: To price covers everything still being priced (site visits included). */
export type TenderTab = "all" | "to_price" | "priced" | "lost";
export const inTab = (s: TenderStatus, tab: TenderTab) => (tab === "all" ? true : tab === "to_price" ? s === "to_visit" || s === "to_price" : s === tab);
