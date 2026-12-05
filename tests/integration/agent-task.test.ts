import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ingestInbound } from "../../src/server/agent/inbox.ts";
import { createOpenAiModel } from "../../src/server/agent/openai-client.ts";
import { sweepAgent } from "../../src/server/agent/sweeper.ts";
import { handleAgentTask } from "../../src/server/api/task-handlers-agent.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { agentMessages, agentPendingActions } from "../../src/server/db/schema-agent.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { noneProvider } from "../../src/server/library/ai-provider.ts";
import type { InboundText } from "../../src/server/whatsapp/inbound.ts";
import { fakeSender, linkPhone, say, scriptedOpenAi } from "../helpers/agent.ts";
import { type TestDb, createBookingTestDb } from "../helpers/pglite.ts";

const NOW = new Date("2026-12-05T15:00:00Z");
const PHONE = "+56912345678";
const SECRET = "secreto-de-tareas-con-mas-de-treinta-y-dos-caracteres";
const ENV = {
  provider: "openai" as const,
  openaiApiKey: "sk-clave-de-prueba-0123456789",
  model: "gpt-5-mini",
};
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
const inbound = (wamid: string, body: string, at: Date): InboundText => ({
  wamid,
  fromE164: PHONE,
  body,
  metaTimestamp: at,
  phoneNumberId: "111222333",
});
const request = (authorization: string | null = `Bearer ${SECRET}`, method = "POST") =>
  new Request("https://llave15.example/api/tareas/agente", {
    method,
    headers: authorization ? { authorization } : {},
  });

describe("barredora del agente", () => {
  let test: TestDb;
  let owner: SessionUser;
  let phoneId: string;

  beforeEach(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    test = await createBookingTestDb();
    const [branch] = await test.db.select({ id: branches.id }).from(branches);
    if (!branch) throw new Error("Falta la sucursal de prueba");
    const [row] = await test.db
      .insert(users)
      .values({
        branchId: branch.id,
        email: "duena@example.cl",
        passwordHash: "x",
        name: "Dueña",
        role: "owner",
      })
      .returning({ id: users.id, email: users.email, name: users.name });
    if (!row) throw new Error("Falta el usuario de prueba");
    owner = { ...row, role: "owner", branchId: branch.id };
    phoneId = await linkPhone(test.db, owner, PHONE);
  });
  afterEach(async () => {
    await test.close();
    vi.restoreAllMocks();
  });

  const agent = (fetchImpl: typeof fetch, sender = fakeSender()) => ({
    model: createOpenAiModel(ENV, fetchImpl),
    library: noneProvider,
    sender: sender.sender,
  });

  it.each([null, "Bearer incorrecto", `Bearer ${"x".repeat(SECRET.length)}`])(
    "rechaza bearer ausente o incorrecto (%s)",
    async (authorization) => {
      const response = await handleAgentTask(request(authorization), test.db, NOW, {
        secret: SECRET,
      });
      expect(response.status).toBe(401);
    },
  );

  it("solo acepta POST", async () => {
    const response = await handleAgentTask(request(undefined, "GET"), test.db, NOW, {
      secret: SECRET,
    });
    expect(response.status).toBe(405);
  });

  it("retoma lo atascado, responde lo pendiente, expira confirmaciones y purga cuerpos viejos", async () => {
    // Un `received` de hace 2 minutos que el webhook no alcanzó a responder.
    await ingestInbound(test.db, inbound("wamid.1", "¿agenda?", minutesAgo(2)), minutesAgo(2));
    // Un `processing` atascado hace 5 minutos.
    const stuck = await ingestInbound(
      test.db,
      inbound("wamid.2", "¿caja?", minutesAgo(5)),
      minutesAgo(5),
    );
    if (stuck.kind !== "stored") throw new Error("No se ingresó");
    await test.db
      .update(agentMessages)
      .set({ status: "processing", claimedAt: minutesAgo(5) })
      .where(eq(agentMessages.id, stuck.messageId));
    // Un mensaje recién llegado: al drenar el teléfono con atraso, sale en orden después de los otros.
    await ingestInbound(test.db, inbound("wamid.3", "recién", NOW), NOW);
    // Un cuerpo de hace 40 días y una confirmación vencida.
    const old = await ingestInbound(
      test.db,
      inbound("wamid.old", "viejo", minutesAgo(40 * 24 * 60)),
      minutesAgo(40 * 24 * 60),
    );
    if (old.kind !== "stored") throw new Error("No se ingresó");
    await test.db
      .update(agentMessages)
      .set({ status: "answered", createdAt: minutesAgo(40 * 24 * 60) })
      .where(eq(agentMessages.id, old.messageId));
    // Una confirmación vencida de otro teléfono (sin mensajes atrasados): la expira la barredora.
    const [other] = await test.db
      .insert(users)
      .values({
        branchId: owner.branchId,
        email: "otra@example.cl",
        passwordHash: "x",
        name: "Otra Dueña",
        role: "owner",
      })
      .returning({ id: users.id, email: users.email, name: users.name });
    if (!other) throw new Error("Falta la otra dueña");
    const otherPhoneId = await linkPhone(
      test.db,
      { ...other, role: "owner", branchId: owner.branchId },
      "+56987654321",
    );
    await test.db.insert(agentPendingActions).values({
      branchId: owner.branchId,
      phoneId: otherPhoneId,
      userId: other.id,
      messageId: old.messageId,
      tool: "anotar_orden",
      args: {},
      summary: "Anotar",
      expiresAt: minutesAgo(1),
    });

    const fetchImpl = scriptedOpenAi([say("Listo")]);
    const sent = fakeSender();
    const response = await handleAgentTask(request(), test.db, NOW, {
      secret: SECRET,
      agent: agent(fetchImpl, sent),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      requeued: 1,
      answered: 3,
      failed: 0,
      expired: 1,
      purged: 1,
    });
    const rows = await test.db.select().from(agentMessages).orderBy(agentMessages.createdAt);
    const byWamid = Object.fromEntries(rows.map((row) => [row.wamid, row]));
    expect(byWamid["wamid.old"]).toMatchObject({ body: "", status: "answered" });
    expect(byWamid["wamid.old"]?.purgedAt).not.toBeNull();
    expect(byWamid["wamid.1"]?.status).toBe("answered");
    expect(byWamid["wamid.2"]?.status).toBe("answered");
    expect(byWamid["wamid.3"]?.status).toBe("answered");
    expect(sent.sent).toHaveLength(3);
    const [pending] = await test.db.select().from(agentPendingActions);
    expect(pending).toMatchObject({ status: "expired" });
  });

  it("sin nada que hacer devuelve ceros y no llama al modelo", async () => {
    const fetchImpl = scriptedOpenAi([say("Nada")]);
    const totals = await sweepAgent(test.db, NOW, agent(fetchImpl));
    expect(totals).toEqual({ requeued: 0, answered: 0, failed: 0, expired: 0, purged: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("devuelve 500 si la barredora revienta, sin filtrar el detalle", async () => {
    const broken = { ...agent(scriptedOpenAi([say("x")])) };
    await ingestInbound(test.db, inbound("wamid.1", "hola", minutesAgo(2)), minutesAgo(2));
    await test.close();
    const response = await handleAgentTask(request(), test.db, NOW, {
      secret: SECRET,
      agent: broken,
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, error: "internal_error" });
    test = await createBookingTestDb();
  });
});
