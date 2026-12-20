import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getGetnetUatEnv, getHashEnv, getSmartPosMode } from "../../lib/env.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import type { AppDb } from "../db/client.ts";
import { findTest, reserveTest, saveResult, testScope } from "./history.ts";
import { connectUat, saleSchema } from "./uat.ts";

export const amountInput = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .pipe(saleSchema.shape.amount);
const scenario = z.enum(["approved", "declined", "pending", "offline"]);
const stateSchema = z.object({
  ticket: z.string().regex(/^[a-f0-9]{20}$/),
  expires: z.int(),
  amount: saleSchema.shape.amount.optional(),
  status: z.enum(["ready", "approved", "declined", "pending", "offline", "unknown"]),
});
type State = z.infer<typeof stateSchema>;
type Actor = Pick<SessionUser, "id" | "branchId">;
export const checkoutInput = z.strictObject({
  token: z.string().min(1).max(512),
  action: z.enum(["send", "lookup"]),
  amount: amountInput.optional(),
  scenario: scenario.optional(),
});

function signature(payload: string, user: Actor) {
  const mode = getSmartPosMode(user.branchId);
  const device = testScope(user)?.device;
  return createHmac("sha256", getHashEnv().SESSION_SECRET)
    .update(JSON.stringify(["smartpos", user.id, user.branchId, mode, device, payload]))
    .digest();
}

export function signCheckout(state: State, user: Actor) {
  const payload = Buffer.from(JSON.stringify(state)).toString("base64url");
  return [payload, signature(payload, user).toString("base64url")].join(".");
}

export function readCheckout(token: string, user: Actor, now: Date) {
  if (!/^[\w-]{1,450}\.[\w-]{43}$/.test(token)) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac || !timingSafeEqual(signature(payload, user), Buffer.from(mac, "base64url")))
    return null;
  const parsed = stateSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString()));
  return parsed.success && parsed.data.expires > now.getTime() ? parsed.data : null;
}

export function startCheckout(now: Date, amount?: number): State {
  return {
    ticket: randomBytes(10).toString("hex"),
    expires: now.getTime() + 86400000,
    status: "ready",
    amount,
  };
}

// Solo datos ficticios. La simulación pasa por el mismo cliente y las mismas validaciones de venta.
const demoConfig = {
  clientId: "demo",
  clientSecret: "demo",
  terminal: { idTerminal: "00000001", idSucursal: 1, serialNumber: "DEMO" },
};
function simulator(
  outcome: z.infer<typeof scenario>,
  sale: z.infer<typeof saleSchema>,
): typeof fetch {
  return async (url) => {
    const ok = (data: unknown, code = 1) =>
      Response.json({ code, errorCode: 0, status: "OK", data });
    const path = new URL(String(url)).pathname;
    if (path === "/api/postxs/auth") return ok({ token: "demo" });
    if (path === "/api/posdata") return ok([demoConfig.terminal]);
    if (path === "/api/postxs/poll")
      return ok({
        response: { functionCode: 106, responseCode: 0, connected: outcome !== "offline" },
      });
    const response = {
      functionCode: 100,
      responseCode: outcome === "declined" ? 5 : 0,
      terminalId: demoConfig.terminal.idTerminal,
      amount: sale.amount,
      ticket: sale.ticketNumber,
      operationId: 1,
      authorizationCode: "DEMO",
    };
    if (path === "/api/postxs") return ok(response);
    if (path !== "/api/postxs/sale") throw new Error("Ruta no simulada");
    return outcome === "pending" ? ok(null, 2) : ok({ idPosTxs: 1, response });
  };
}

type Input = z.infer<typeof checkoutInput>;
async function communicate(demo: boolean, input: Input, sale: z.infer<typeof saleSchema>) {
  let sent = input.action === "lookup";
  try {
    const client = await connectUat(
      demo ? demoConfig : getGetnetUatEnv(),
      demo ? simulator(input.scenario ?? "approved", sale) : fetch,
    );
    if (input.action === "lookup") return (await client.lookup(sale)).status;
    if (!(await client.check())) return "offline";
    sent = true;
    return (await client.send(sale)).status;
  } catch {
    return sent ? "unknown" : "offline";
  }
}

export async function runCheckout(
  db: AppDb,
  user: Actor,
  input: Input,
  now: Date,
): Promise<State | null> {
  const state = readCheckout(input.token, user, now);
  const scope = testScope(user);
  if (!state || !scope || (scope.environment === "uat" && input.scenario)) return null;
  const lookup = input.action === "lookup";
  if (lookup ? !["pending", "unknown"].includes(state.status) : state.status !== "ready")
    return null;
  const amount = lookup ? state.amount : input.amount;
  if (!amount) return null;
  const ticket = state.ticket;
  const sale = saleSchema.parse({ ticketNumber: ticket, amount, employeeId: 1 });
  if (lookup || !(await reserveTest(db, scope, { ticket, amount, expires: state.expires }, now))) {
    const saved = await findTest(db, scope, ticket, now);
    if (!saved || saved.amount !== amount) return null;
    if (!lookup || !["pending", "unknown"].includes(saved.status)) return saved;
  }
  const status = await communicate(scope.environment === "demo", input, sale);
  return saveResult(db, scope, ticket, status, now);
}

export const connectionInput = z.strictObject({
  action: z.literal("check"),
  token: checkoutInput.shape.token,
});

/** Diagnóstico sin venta. La pantalla distingue el simulador de la conexión UAT. */
export async function checkTerminal(user: Actor, token: string, now: Date) {
  const scope = testScope(user);
  if (!scope || readCheckout(token, user, now)?.status !== "ready") return null;
  try {
    const demo = scope.environment === "demo";
    const client = await connectUat(
      demo ? demoConfig : getGetnetUatEnv(),
      demo ? simulator("approved", { ticketNumber: "CHECK", amount: 1, employeeId: 1 }) : fetch,
    );
    return (await client.check()) ? "connected" : "offline";
  } catch {
    return "unavailable";
  }
}
