import { vi } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { agentPhones } from "../../src/server/db/schema-agent.ts";
import { bikes, customers } from "../../src/server/db/schema-taller.ts";
import { startReception } from "../../src/server/taller/orders.ts";

/** Respuestas guionadas de la Responses API, en orden; la enésima llamada devuelve la enésima. */
export function scriptedOpenAi(responses: (unknown | number)[]) {
  let call = 0;
  const fetchImpl = vi.fn(async () => {
    const next = responses[Math.min(call, responses.length - 1)];
    call += 1;
    if (typeof next === "number") return new Response("{}", { status: next });
    return new Response(JSON.stringify(next), { status: 200 });
  });
  return fetchImpl as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

export const say = (text: string, tokens = [10, 5]) => ({
  status: "completed",
  output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }],
  usage: { input_tokens: tokens[0], output_tokens: tokens[1] },
});

export const callTool = (name: string, args: unknown, callId = `call_${name}`) => ({
  status: "completed",
  output: [{ type: "function_call", call_id: callId, name, arguments: JSON.stringify(args) }],
  usage: { input_tokens: 20, output_tokens: 8 },
});

/** Un `sender` falso que recuerda lo enviado y devuelve un `wamid` por mensaje. */
export function fakeSender(fail = false) {
  const sent: { to: string; body: string }[] = [];
  const sender = vi.fn(async (to: string, body: string) => {
    if (fail) throw new Error("Meta 500");
    sent.push({ to, body });
    return `wamid.out.${sent.length}`;
  });
  return { sender, sent };
}

export async function linkPhone(db: AppDb, user: SessionUser, phoneE164: string) {
  const [row] = await db
    .insert(agentPhones)
    .values({ branchId: user.branchId, userId: user.id, phoneE164, createdBy: user.id })
    .returning({ id: agentPhones.id });
  if (!row) throw new Error("No se enlazó el teléfono de prueba");
  return row.id;
}

/** Cliente, bici y orden en `creado` para el actor; devuelve número e id. */
export async function seedOrder(
  db: AppDb,
  actor: SessionUser,
  now: Date,
  overrides: { customerName?: string; phoneE164?: string; requestedService?: string } = {},
) {
  const [customer] = await db
    .insert(customers)
    .values({
      branchId: actor.branchId,
      name: overrides.customerName ?? "Ana Pérez",
      phoneE164: overrides.phoneE164 ?? "+56998887777",
    })
    .returning({ id: customers.id });
  if (!customer) throw new Error("Falta el cliente de prueba");
  const [bike] = await db
    .insert(bikes)
    .values({
      branchId: actor.branchId,
      customerId: customer.id,
      brand: "Trek",
      model: "Marlin",
      bikeType: "mtb",
    })
    .returning({ id: bikes.id });
  if (!bike) throw new Error("Falta la bici de prueba");
  const result = await startReception(
    db,
    actor,
    {
      customerId: customer.id,
      bikeId: bike.id,
      requestedService: overrides.requestedService ?? "Mantención general",
    },
    now,
  );
  if (!result.ok) throw new Error(`No se creó la orden: ${result.code}`);
  return { orderId: result.orderId, number: result.number, customerId: customer.id };
}
