import { DateTime } from "luxon";
import { TIMEZONE } from "../../lib/time.ts";
import { BIKE_TYPE_LABELS, VAT_RATE_PERCENT } from "../taller/rules.ts";
import type { BikeType, PricingMode } from "../taller/rules.ts";
import type { EmailBrand } from "./brand.ts";
import { formatClp, render } from "./templates.ts";
import type { EmailContent, RenderedEmail } from "./templates.ts";

export type EstimateEmail = {
  number: string;
  customerName: string;
  bikeType: BikeType;
  bikeLabel: string | null;
  pricingMode: PricingMode;
  subtotalClp: number;
  vatClp: number;
  totalClp: number;
  validUntil: string;
  notes: string | null;
  items: { description: string; quantity: number; unitPriceClp: number }[];
};
export function estimateEmail(brand: EmailBrand, input: EstimateEmail): RenderedEmail {
  const firstName = input.customerName.trim().split(/\s+/)[0] ?? "";
  const rows: EmailContent["rows"] = [
    ["Cotización", input.number],
    ["Bicicleta", [BIKE_TYPE_LABELS[input.bikeType], input.bikeLabel].filter(Boolean).join(" · ")],
    ...input.items.map((item): EmailContent["rows"][number] => [
      item.description,
      `${item.quantity} × ${formatClp(item.unitPriceClp)} = ${formatClp(item.quantity * item.unitPriceClp)}`,
    ]),
  ];
  if (input.pricingMode === "neto")
    rows.push(
      ["Neto", formatClp(input.subtotalClp)],
      [`IVA (${VAT_RATE_PERCENT}%)`, formatClp(input.vatClp)],
    );
  rows.push(["Total", formatClp(input.totalClp)]);
  const date = DateTime.fromISO(input.validUntil, { zone: TIMEZONE })
    .setLocale("es-CL")
    .toFormat("d 'de' LLLL 'de' yyyy");
  return render(
    `Cotización ${input.number} · ${brand.shopName}`,
    {
      heading: "Tu cotización",
      intro: [`Hola ${firstName},`, "Esta es la cotización de tu bicicleta."],
      rows,
      notes: [`Válida hasta el ${date}`, ...(input.notes ? [input.notes] : [])],
    },
    brand,
  );
}
