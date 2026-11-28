import { expect, it } from "vitest";
import {
  businessDays,
  monthDayCounts,
  monthStart,
  parseGoalAmount,
  projectIncome,
  requiredDaily,
  goalStatus,
  GOAL_STATUS_LABELS,
} from "../../src/server/taller/income-goal-rules.ts";
const hours = Object.fromEntries(
  [1, 2, 3, 4, 5, 6].map((day) => [String(day), { open: "09:00", close: "18:00" }]),
);
it.each([
  ["1.500.000", 1500000],
  ["$ 2.000.000", 2000000],
  ["0", 0],
  ["2000000000", 2000000000],
] as const)("acepta %s", (text, amount) => expect(parseGoalAmount(text)).toBe(amount));
it.each(["abc", "-5", "1,5", "2000000001", ""])("rechaza %s", (text) =>
  expect(parseGoalAmount(text)).toBeNull(),
);
it("cuenta noviembre con domingo cerrado y feriado inyectado", () => {
  const holidays = new Map([["2026-11-02", "Feriado"]]);
  const days = businessDays("2026-11-01", hours, holidays);
  expect(days).toHaveLength(24);
  expect(days).not.toContain("2026-11-01");
  expect(days).not.toContain("2026-11-02");
  expect(monthDayCounts("2026-11-01", "2026-11-18", hours, holidays)).toEqual({
    total: 24,
    elapsed: 14,
    remaining: 10,
  });
  expect(monthStart("2026-11-18")).toBe("2026-11-01");
});
it("usa días corridos sin horario y hoy cuenta", () => {
  expect(monthDayCounts("2026-11-01", "2026-11-18", {}, new Map())).toEqual({
    total: 30,
    elapsed: 18,
    remaining: 12,
  });
  expect(monthDayCounts("2026-11-01", "2026-11-01", hours, new Map())).toEqual({
    total: 25,
    elapsed: 0,
    remaining: 25,
  });
});
it("proyecta y calcula lo necesario sin dividir por cero", () => {
  expect(projectIncome(100, 0, 25)).toBeNull();
  expect(projectIncome(100, 3, 25)).toBe(833);
  expect(requiredDaily(100, 40, 7)).toBe(9);
  expect(requiredDaily(100, 40, 0)).toBeNull();
  expect(requiredDaily(100, 100, 0)).toBe(0);
});
it("distingue los cinco estados con sus textos", () => {
  expect(goalStatus(null, 0, null)).toBe("sin_meta");
  expect(goalStatus(0, 100, 200)).toBe("sin_meta");
  expect(goalStatus(100, 100, null)).toBe("cumplida");
  expect(goalStatus(100, 0, null)).toBe("sin_ritmo");
  expect(goalStatus(100, 40, 100)).toBe("en_camino");
  expect(goalStatus(100, 40, 99)).toBe("bajo_ritmo");
  expect(Object.values(GOAL_STATUS_LABELS)).toEqual([
    "Sin meta",
    "Meta cumplida",
    "Recién empieza el mes",
    "En camino",
    "Bajo el ritmo",
  ]);
});
