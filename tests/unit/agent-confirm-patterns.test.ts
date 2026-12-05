import { describe, expect, it } from "vitest";
import { CANCEL_PATTERN, CONFIRM_PATTERN } from "../../src/server/agent/rules.ts";

describe("patrones de confirmación del agente", () => {
  it.each(["sí", "Si", "SÍ.", "dale", "ok", "confirmo", " listo! ", "ya"])(
    "confirma con %j",
    (text) => expect(CONFIRM_PATTERN.test(text)).toBe(true),
  );
  it.each(["sí pero mañana", "no", "", "síganme", "ok cancela", "dale otra"])(
    "no confirma con %j",
    (text) => expect(CONFIRM_PATTERN.test(text)).toBe(false),
  );
  it.each(["no", "cancela", "No.", "olvídalo", "anular"])("cancela con %j", (text) =>
    expect(CANCEL_PATTERN.test(text)).toBe(true),
  );
  it.each(["no sé", "nota", "cancela la OT-1", "sí"])("no cancela con %j", (text) =>
    expect(CANCEL_PATTERN.test(text)).toBe(false),
  );
});
