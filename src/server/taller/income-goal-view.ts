import { DateTime } from "luxon";
import { TIMEZONE } from "../../lib/time.ts";
import { formatClp } from "../email/templates.ts";
import { GOAL_STATUS_LABELS } from "./income-goal-rules.ts";
import type { IncomeGoalProgress } from "./income-goals.ts";

function dateLabel(date: string, format: string) {
  return DateTime.fromISO(date, { zone: TIMEZONE }).setLocale("es-CL").toFormat(format);
}
export function incomeGoalView(progress: IncomeGoalProgress, canManage: boolean) {
  const p = progress;
  const modifier =
    p.status === "cumplida" || p.status === "en_camino"
      ? " status--activo"
      : p.status === "bajo_ritmo"
        ? " status--bajo"
        : "";
  const money = (amount: number | null) => (amount === null ? "—" : formatClp(amount));
  return {
    hasGoal: p.goalClp !== null,
    canManage,
    statusLabel: GOAL_STATUS_LABELS[p.status],
    statusClass: `status${modifier}`,
    facts: [
      { label: "Meta", value: money(p.goalClp) },
      { label: "Ingresos a la fecha", value: money(p.incomeClp) },
      { label: "Avance", value: p.progressPct === null ? "—" : `${p.progressPct} %` },
      { label: "Proyección al cierre", value: money(p.projectedClp) },
      {
        label: "Ritmo necesario",
        value:
          p.requiredDailyClp === 0
            ? "Meta cumplida"
            : p.requiredDailyClp === null
              ? "—"
              : `${money(p.requiredDailyClp)} por día hábil`,
      },
    ],
    barPct: Math.min(100, Math.max(0, p.progressPct ?? 0)),
    expectedPct: p.expectedPct,
    barLabel: `Avance ${p.progressPct ?? 0} % de la meta; ritmo esperado a hoy ${p.expectedPct} %`,
    expectedLabel: `Ritmo esperado a hoy: ${p.expectedPct} %`,
    dateLabel: `Al ${dateLabel(p.today, "d 'de' MMMM")} · ${p.days.elapsed} de ${p.days.total} días hábiles`,
    history: p.history.map((row) => ({
      month: dateLabel(row.month, "MMMM yyyy"),
      goal: money(row.goalClp),
      income: money(row.incomeClp),
      progress: `${row.progressPct} %`,
    })),
  };
}
