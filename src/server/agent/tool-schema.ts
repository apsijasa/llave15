import type { z } from "zod";

/**
 * Mini constructor de JSON Schema para las herramientas del agente. En modo `strict` OpenAI exige
 * que todas las propiedades estén en `required` y `additionalProperties: false`; lo opcional se
 * expresa con `nullable`.
 */
export type JsonSchema = Record<string, unknown>;
export type ToolKind = "read" | "write";
export type ToolDef<T> = {
  name: string;
  description: string;
  kind: ToolKind;
  parameters: JsonSchema;
  /** Valida los argumentos que devuelve el modelo antes de ejecutar nada. */
  input: z.ZodType<T>;
};
export type OpenAiTool = {
  type: "function";
  name: string;
  description: string;
  parameters: JsonSchema;
  strict: true;
};

export function str(description: string): JsonSchema {
  return { type: "string", description };
}

export function int(description: string, minimum?: number, maximum?: number): JsonSchema {
  const schema: JsonSchema = { type: "integer", description };
  if (minimum !== undefined) schema.minimum = minimum;
  if (maximum !== undefined) schema.maximum = maximum;
  return schema;
}

export function bool(description: string): JsonSchema {
  return { type: "boolean", description };
}

export function enumOf(description: string, values: readonly string[]): JsonSchema {
  return { type: "string", description, enum: [...values] };
}

export function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: "null" }] };
}

export function arrayOf(items: JsonSchema, description: string): JsonSchema {
  return { type: "array", items, description };
}

export function strictObject(properties: Record<string, JsonSchema>, description?: string) {
  const schema: JsonSchema = {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
  if (description !== undefined) schema.description = description;
  return schema;
}

export function toOpenAiTools(defs: readonly ToolDef<unknown>[]): OpenAiTool[] {
  return defs.map((def) => ({
    type: "function",
    name: def.name,
    description: def.description,
    parameters: def.parameters,
    strict: true,
  }));
}
