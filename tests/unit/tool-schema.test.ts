import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  arrayOf,
  bool,
  enumOf,
  int,
  nullable,
  str,
  strictObject,
  toOpenAiTools,
} from "../../src/server/agent/tool-schema.ts";
import type { ToolDef } from "../../src/server/agent/tool-schema.ts";

describe("constructor de JSON Schema para herramientas", () => {
  it("strictObject pone todas las claves en required y cierra propiedades extra", () => {
    const schema = strictObject(
      { numero: str("Número de orden"), nota: nullable(str("Nota")), pagina: int("Página", 1, 50) },
      "Detalle",
    );
    expect(schema).toEqual({
      type: "object",
      description: "Detalle",
      properties: {
        numero: { type: "string", description: "Número de orden" },
        nota: { anyOf: [{ type: "string", description: "Nota" }, { type: "null" }] },
        pagina: { type: "integer", description: "Página", minimum: 1, maximum: 50 },
      },
      required: ["numero", "nota", "pagina"],
      additionalProperties: false,
    });
    expect(strictObject({})).not.toHaveProperty("description");
  });

  it("los demás constructores producen la forma esperada", () => {
    expect(bool("Solo bajos")).toEqual({ type: "boolean", description: "Solo bajos" });
    expect(enumOf("Modo", ["taller", "retiro"] as const)).toEqual({
      type: "string",
      description: "Modo",
      enum: ["taller", "retiro"],
    });
    expect(arrayOf(str("x"), "Lista")).toEqual({
      type: "array",
      items: { type: "string", description: "x" },
      description: "Lista",
    });
    expect(int("Días")).toEqual({ type: "integer", description: "Días" });
  });

  it("toOpenAiTools publica funciones estrictas", () => {
    const defs: ToolDef<unknown>[] = [
      {
        name: "buscar",
        description: "Busca clientes y órdenes",
        kind: "read",
        parameters: strictObject({ q: str("Texto") }),
        input: z.object({ q: z.string() }),
      },
    ];
    expect(toOpenAiTools(defs)).toEqual([
      {
        type: "function",
        name: "buscar",
        description: "Busca clientes y órdenes",
        parameters: defs[0]?.parameters,
        strict: true,
      },
    ]);
  });
});
