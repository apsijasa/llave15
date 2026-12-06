import { DateTime } from "luxon";
import { TIMEZONE } from "./time.ts";

/** Meses abreviados fijos: no dependen de la versión de ICU del servidor. */
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const BIKE_TYPES: Record<string, string> = {
  mtb: "MTB",
  ruta: "Ruta",
  gravel: "Gravel",
  urbana: "Urbana",
  ebike: "Eléctrica",
};

export interface ReportBikeInput {
  year: number | null;
  type: string;
  size: string | null;
  color: string | null;
  serialNumber: string | null;
  kmNoted: number | null;
}

export interface BikeFact {
  label: string;
  value: string;
}

function shortDate(local: DateTime): string {
  return `${local.day} ${MONTHS[local.month - 1]} ${local.year}`;
}

/** Instante ISO como `5 dic 2026, 11:44` en la hora de Santiago. */
export function formatReportDateTime(iso: string): string {
  const local = DateTime.fromISO(iso, { zone: "utc" }).setZone(TIMEZONE);
  return `${shortDate(local)}, ${local.toFormat("HH:mm")}`;
}

/** Fecha local `YYYY-MM-DD` como `5 mar 2027`. */
export function formatReportDate(date: string): string {
  return shortDate(DateTime.fromISO(date, { zone: TIMEZONE }));
}

/** Monto en pesos chilenos: `$153.656`. */
export function formatReportClp(amount: number): string {
  return `$${String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** Una entrada por línea con texto; el mecánico escribe una recomendación por línea. */
export function splitRecommendations(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function itemsLabel(count: number): string {
  return count === 1 ? "1 ítem" : `${count} ítems`;
}

export function checksLabel(count: number): string {
  return `${count} por revisar`;
}

/** Datos de la bicicleta con valor y, aparte, los nombres de los que faltan. */
export function bikeFacts(bike: ReportBikeInput): { filled: BikeFact[]; missing: string[] } {
  const entries: [string, string | null][] = [
    ["Tipo", BIKE_TYPES[bike.type] ?? bike.type],
    ["Año", bike.year === null ? null : String(bike.year)],
    ["Talla", bike.size],
    ["Color", bike.color],
    ["Número de serie", bike.serialNumber],
    ["Kilometraje", bike.kmNoted === null ? null : `${bike.kmNoted} km`],
  ];
  const filled: BikeFact[] = [];
  const missing: string[] = [];
  for (const [label, value] of entries) {
    if (value) filled.push({ label, value });
    else missing.push(label.toLowerCase());
  }
  return { filled, missing };
}
