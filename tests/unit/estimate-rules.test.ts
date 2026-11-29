import { expect, it } from "vitest";
import { createEstimateSchema } from "../../src/server/taller/estimates.ts";
import {
  estimateDisplayStatus,
  estimateTotals,
  estimateValidUntil,
  formatEstimateNumber,
  isEstimateExpired,
} from "../../src/server/taller/estimate-rules.ts";

it("numera COT y suma días locales con validez predeterminada y límites", () => {
  expect(formatEstimateNumber(1)).toBe("COT-00001");
  expect(formatEstimateNumber(123456)).toBe("COT-123456");
  expect(estimateValidUntil("2026-11-28")).toBe("2026-12-13");
  expect(estimateValidUntil("2026-11-28", 1)).toBe("2026-11-29");
  expect(estimateValidUntil("2026-11-28", 90)).toBe("2027-02-26");
  const input = { customer: { name: "Ana Pérez", phoneE164: "+56912345678" }, bikeType: "mtb" };
  for (const validityDays of [1, 15, 90])
    expect(createEstimateSchema.safeParse({ ...input, validityDays }).success).toBe(true);
  for (const validityDays of [0, 91, 1.5])
    expect(createEstimateSchema.safeParse({ ...input, validityDays }).success).toBe(false);
});
it("vence al día siguiente y conserva los estados terminales", () => {
  expect(isEstimateExpired("2026-12-13", "2026-12-13")).toBe(false);
  expect(isEstimateExpired("2026-12-13", "2026-12-14")).toBe(true);
  for (const status of ["convertida", "anulada"] as const)
    expect(estimateDisplayStatus({ status, validUntil: "2026-12-13" }, "2026-12-14")).toBe(status);
  expect(estimateDisplayStatus({ status: "vigente", validUntil: "2026-12-13" }, "2026-12-13")).toBe(
    "vigente",
  );
  expect(estimateDisplayStatus({ status: "vigente", validUntil: "2026-12-13" }, "2026-12-14")).toBe(
    "vencida",
  );
});
it("calcula los mismos montos que una orden, incluido el redondeo global", () => {
  const lines = [
    { quantity: 3, unitPriceClp: 101 },
    { quantity: 1, unitPriceClp: 2 },
  ];
  expect(estimateTotals(lines, "neto")).toEqual({ subtotalClp: 305, vatClp: 58, totalClp: 363 });
  expect(estimateTotals(lines, "final")).toEqual({ subtotalClp: 0, vatClp: 0, totalClp: 305 });
  expect(estimateTotals([], "neto")).toEqual({ subtotalClp: 0, vatClp: 0, totalClp: 0 });
});
