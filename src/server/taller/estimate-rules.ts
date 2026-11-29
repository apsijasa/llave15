import { addDays } from "../../lib/time.ts";
import { ESTIMATE_VALIDITY_DAYS, vatOfNet } from "./rules.ts";
import type { PricingMode } from "./rules.ts";

export function formatEstimateNumber(n: number): string {
  return `COT-${String(n).padStart(5, "0")}`;
}
export function estimateValidUntil(today: string, days = ESTIMATE_VALIDITY_DAYS): string {
  return addDays(today, days);
}
export function isEstimateExpired(validUntil: string, today: string): boolean {
  return validUntil < today;
}
export function estimateDisplayStatus(
  row: { status: "vigente" | "convertida" | "anulada"; validUntil: string },
  today: string,
) {
  return row.status === "vigente" && isEstimateExpired(row.validUntil, today)
    ? "vencida"
    : row.status;
}
export function estimateTotals(
  lines: readonly { quantity: number; unitPriceClp: number }[],
  mode: PricingMode,
) {
  const sum = lines.reduce((total, line) => total + line.quantity * line.unitPriceClp, 0);
  if (mode === "final") return { subtotalClp: 0, vatClp: 0, totalClp: sum };
  const vatClp = vatOfNet(sum);
  return { subtotalClp: sum, vatClp, totalClp: sum + vatClp };
}
