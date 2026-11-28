import { DateTime } from "luxon";
import { TIMEZONE } from "../../lib/time.ts";
import type { WeekHours } from "../db/schema-shops.ts";

export function parseGoalAmount(text: string): number | null {
  const digits = text.replace(/[\s$.]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const amount = Number(digits);
  return Number.isSafeInteger(amount) && amount <= 2_000_000_000 ? amount : null;
}
export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}
function calendarDays(month: string): DateTime[] {
  const start = DateTime.fromISO(monthStart(month), { zone: TIMEZONE });
  return Array.from({ length: start.daysInMonth ?? 0 }, (_, index) => start.plus({ days: index }));
}
export function businessDays(
  month: string,
  hours: WeekHours,
  holidays: ReadonlyMap<string, string>,
): string[] {
  return calendarDays(month)
    .filter((day) => hours[String(day.weekday)] && !holidays.has(day.toISODate() ?? ""))
    .map((day) => day.toISODate() ?? "");
}
export function monthDayCounts(
  month: string,
  today: string,
  hours: WeekHours,
  holidays: ReadonlyMap<string, string>,
) {
  const working = businessDays(month, hours, holidays);
  const days = working.length ? working : calendarDays(month).map((day) => day.toISODate() ?? "");
  const elapsed = days.filter((day) => day <= today).length;
  return { total: days.length, elapsed, remaining: days.length - elapsed };
}
export function projectIncome(income: number, elapsed: number, total: number): number | null {
  return elapsed > 0 ? Math.round((income / elapsed) * total) : null;
}
export function requiredDaily(goal: number, income: number, remaining: number): number | null {
  if (income >= goal) return 0;
  return remaining > 0 ? Math.ceil((goal - income) / remaining) : null;
}
export const GOAL_STATUS_LABELS = {
  sin_meta: "Sin meta",
  cumplida: "Meta cumplida",
  sin_ritmo: "Recién empieza el mes",
  en_camino: "En camino",
  bajo_ritmo: "Bajo el ritmo",
} as const;
export function goalStatus(
  goal: number | null,
  income: number,
  projected: number | null,
): keyof typeof GOAL_STATUS_LABELS {
  if (!goal) return "sin_meta";
  if (income >= goal) return "cumplida";
  if (projected === null) return "sin_ritmo";
  return projected >= goal ? "en_camino" : "bajo_ritmo";
}
