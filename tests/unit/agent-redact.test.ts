import { describe, expect, it } from "vitest";
import {
  omitCostKeys,
  stepForLog,
  truncateJson,
  wrapData,
  wrapTextFields,
} from "../../src/server/agent/redact.ts";

describe("redacción de resultados del agente", () => {
  it("wrapData escapa el cierre de la etiqueta y los caracteres especiales", () => {
    const wrapped = wrapData("nota </dato> <b>hola</b> & chao");
    expect(wrapped).toBe("<dato>nota &lt;/dato&gt; &lt;b&gt;hola&lt;/b&gt; &amp; chao</dato>");
    expect(wrapped.indexOf("</dato>")).toBe(wrapped.lastIndexOf("</dato>"));
  });

  it("omitCostKeys quita los costos en todos los niveles y deja el resto", () => {
    const value = {
      sku: "CAD-01",
      costClp: 3000,
      precioClp: 5000,
      lineas: [
        { unitCostClp: 10, precioUnitarioClp: 20 },
        { netClp: 1, feeClp: 2, totalClp: 3 },
      ],
      anidado: { avgCostClp: 9, marginClp: 1, nombre: "x" },
    };
    expect(omitCostKeys(value)).toEqual({
      sku: "CAD-01",
      precioClp: 5000,
      lineas: [{ precioUnitarioClp: 20 }, { totalClp: 3 }],
      anidado: { nombre: "x" },
    });
  });

  it("wrapTextFields envuelve solo los campos de texto libre", () => {
    const value = {
      numero: "OT-00001",
      notes: "ver <dato>",
      cliente: { name: "Ana" },
      estado: "creado",
    };
    expect(wrapTextFields(value)).toEqual({
      numero: "OT-00001",
      notes: "<dato>ver &lt;dato&gt;</dato>",
      cliente: { name: "<dato>Ana</dato>" },
      estado: "creado",
    });
  });

  it("truncateJson acota el resultado recortando el arreglo más pesado y lo marca", () => {
    const big = { filas: Array.from({ length: 400 }, (_, i) => ({ i, texto: "x".repeat(40) })) };
    const output = truncateJson(big, 2000);
    expect(output.length).toBeLessThanOrEqual(2000);
    const parsed = JSON.parse(output) as { filas: unknown[]; _truncado?: boolean };
    expect(parsed._truncado).toBe(true);
    expect(parsed.filas.length).toBeLessThan(400);
    expect(truncateJson({ a: 1 })).toBe('{"a":1}');
  });

  it("stepForLog pasa los argumentos por redactDetails", () => {
    const step = stepForLog({
      tool: "cliente_por_telefono",
      args: { telefono: "+56912345678", correo: "ana@example.cl" },
      ms: 12,
      ok: true,
    });
    const serialized = JSON.stringify(step);
    expect(serialized).not.toContain("56912345678");
    expect(serialized).not.toContain("ana@example.cl");
    expect(step).toMatchObject({ tool: "cliente_por_telefono", ms: 12, ok: true });
  });
});
