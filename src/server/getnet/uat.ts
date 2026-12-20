import { createHash } from "node:crypto";
import { z } from "zod";
import type { getGetnetUatEnv } from "../../lib/env.ts";

type Config = ReturnType<typeof getGetnetUatEnv>;
const base = "https://api-uat-getnet-posintegrado.ione.cl/api/";
const reply = z.object({
  code: z.literal(1).or(z.literal(2)),
  errorCode: z.literal(0),
  status: z.literal("OK"),
  data: z.unknown(),
});
const terminalSchema = z.object({
  idTerminal: z.union([z.string(), z.int()]).transform(String),
  idSucursal: z.int(),
  serialNumber: z.string(),
});
const submitted = z.object({
  idPosTxs: z.int().positive(),
  customId: z.string().optional(),
  response: z.unknown().optional(),
});
export const saleSchema = z.strictObject({
  ticketNumber: z.string().regex(/^[A-Za-z0-9]{1,24}$/),
  amount: z.int().positive().max(2147483647),
  employeeId: z.int().min(1).max(9999),
});
type Sale = z.infer<typeof saleSchema>;

export function reference(config: Config, sale: Sale) {
  const key = [config.terminal.idSucursal, config.terminal.idTerminal, sale.ticketNumber];
  return createHash("sha256").update(JSON.stringify(key)).digest("hex").slice(0, 25);
}

async function request(path: string, options: RequestInit, transport: typeof fetch) {
  const response = await transport(base + path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(105000),
  });
  if (response.status !== 200) throw new Error("Getnet UAT no confirmó la solicitud");
  return reply.parse(await response.json());
}

export async function connectUat(config: Config, transport: typeof fetch = fetch) {
  const { clientId, clientSecret, terminal } = config;
  const login = await request(
    "postxs/auth",
    {
      method: "POST",
      body: new URLSearchParams({ clientId, clientSecret }),
    },
    transport,
  );
  if (login.code !== 1) throw new Error("Autenticación pendiente");
  const { token } = z.object({ token: z.string().min(1) }).parse(login.data);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const get = (path: string) => request(path, { headers, method: "GET" }, transport);
  const post = (path: string, body: object) =>
    request(path, { method: "POST", headers, body: JSON.stringify(body) }, transport);
  const list = await get("posdata");
  if (
    list.code !== 1 ||
    !z
      .array(terminalSchema)
      .parse(list.data)
      .some(
        (t) =>
          t.idTerminal === terminal.idTerminal &&
          t.idSucursal === terminal.idSucursal &&
          t.serialNumber === terminal.serialNumber,
      )
  )
    throw new Error("Terminal UAT no asociado");

  return {
    async check() {
      const result = await post("postxs/poll", { ...terminal, command: 106 });
      if (result.code !== 1) return false;
      return z
        .object({
          response: z.object({
            functionCode: z.literal(106),
            responseCode: z.literal(0),
            connected: z.literal(true),
          }),
        })
        .safeParse(result.data).success;
    },
    async send(input: Sale) {
      const sale = saleSchema.parse(input);
      const customId = reference(config, sale);
      const result = await post("postxs/sale", {
        ...terminal,
        ...sale,
        command: 100,
        customId,
        printOnPos: false,
        saleType: 0,
        softwareName: "Llave15",
        softwareVersion: "1.0.0",
      });
      return readResult(result, sale, config, true);
    },
    async lookup(input: Sale) {
      const sale = saleSchema.parse(input);
      const result = await get(`postxs?customId=${reference(config, sale)}`);
      return readResult(result, sale, config, false);
    },
  };
}

const finalResponse = z.object({
  functionCode: z.literal(100),
  responseCode: z.int().nonnegative(),
  terminalId: z.string(),
  ticket: z.string(),
  amount: z.int(),
  authorizationCode: z.string().optional(),
  operationId: z.int().optional(),
});

function readResult(result: z.infer<typeof reply>, sale: Sale, config: Config, isSend: boolean) {
  const customId = reference(config, sale);
  const pending = { status: "pending", customId } as const;
  const unknown = { status: "unknown", customId } as const;
  if (result.code === 2) return pending;
  const wrapper = submitted.safeParse(result.data);
  if (isSend && !wrapper.success) return unknown;
  if (wrapper.success && wrapper.data.customId !== undefined && wrapper.data.customId !== customId)
    return unknown;
  if (wrapper.success && wrapper.data.response == null)
    return { ...pending, idPosTxs: wrapper.data.idPosTxs };
  const parsed = finalResponse.safeParse(wrapper.success ? wrapper.data.response : result.data);
  if (!parsed.success) return unknown;
  const tx = parsed.data;
  if (
    tx.terminalId !== config.terminal.idTerminal ||
    tx.ticket !== sale.ticketNumber ||
    tx.amount !== sale.amount
  )
    return unknown;
  if (tx.responseCode !== 0)
    return { status: "declined", customId, responseCode: tx.responseCode } as const;
  if (!tx.authorizationCode?.trim() || !tx.operationId || tx.operationId < 0) return unknown;
  return {
    status: "approved",
    customId,
    operationId: tx.operationId,
    amountClp: tx.amount,
    posProvider: "getnet",
    method: "tarjeta",
  } as const;
}
