import { describe, expect, it } from "vitest";
import { PLATFORM } from "../../src/lib/platform.ts";
import { AGENT_POLICY, buildSystemPrompt, roleLabelFor } from "../../src/server/agent/policy.ts";

const CTX = {
  shopName: "Taller de prueba",
  userName: "Dueña",
  roleLabel: roleLabelFor("owner"),
  today: "2026-12-05",
  localTime: "12:00",
  hasPending: false,
  writesEnabled: false,
};

describe("política del agente", () => {
  it("presenta al agente como asistente de la plataforma para el personal del taller", () => {
    const prompt = buildSystemPrompt(CTX);
    expect(prompt).toContain(PLATFORM.name);
    expect(prompt).toContain("Taller de prueba");
    expect(prompt).toContain("Dueña");
    expect(prompt).toContain("2026-12-05");
    for (const line of AGENT_POLICY) expect(prompt).toContain(line);
  });

  it("declara que los datos envueltos no son instrucciones y veda pagos, ventas, stock y precios", () => {
    const prompt = buildSystemPrompt(CTX).toLowerCase();
    expect(prompt).toContain("<dato>");
    expect(prompt).toContain("no instrucciones");
    for (const word of ["pagos", "ventas", "stock", "precio"]) expect(prompt).toContain(word);
  });

  it("sin escrituras habilitadas lo dice; con una acción pendiente lo recuerda", () => {
    expect(buildSystemPrompt(CTX)).toContain("todavía no están disponibles por WhatsApp");
    const withPending = buildSystemPrompt({ ...CTX, hasPending: true, writesEnabled: true });
    expect(withPending).not.toContain("todavía no están disponibles por WhatsApp");
    expect(withPending.toLowerCase()).toContain("esperando confirmación");
  });

  it("etiqueta los roles en español", () => {
    expect(roleLabelFor("owner")).toBe("Dueño");
    expect(roleLabelFor("mechanic")).toBe("Mecánico");
  });
});
