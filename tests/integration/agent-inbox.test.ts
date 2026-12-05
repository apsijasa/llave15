import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import {
  claimNext,
  conversationWindow,
  ingestInbound,
  markFailed,
  markIgnored,
  recordReply,
} from "../../src/server/agent/inbox.ts";
import { AGENT_PER_PHONE_PER_10MIN, AGENT_WINDOW_MESSAGES } from "../../src/server/agent/rules.ts";
import { agentMessages, agentPhones } from "../../src/server/db/schema-agent.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import type { InboundText } from "../../src/server/whatsapp/inbound.ts";
import { type TestDb, createBookingTestDb } from "../helpers/pglite.ts";

const NOW = new Date("2026-12-05T15:00:00Z");
const PHONE = "+56912345678";
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

const text = (wamid: string, body = "hola", fromE164 = PHONE): InboundText => ({
  wamid,
  fromE164,
  body,
  metaTimestamp: new Date("2026-12-05T14:59:30Z"),
  phoneNumberId: "111222333",
});

describe("bandeja del agente de WhatsApp", () => {
  let test: TestDb;
  let branchId: string;
  let owner: SessionUser;
  let phoneId: string;

  beforeEach(async () => {
    test = await createBookingTestDb();
    const [branch] = await test.db.select({ id: branches.id }).from(branches);
    if (!branch) throw new Error("Falta la sucursal de prueba");
    branchId = branch.id;
    const [user] = await test.db
      .insert(users)
      .values({
        branchId,
        email: "duena@example.cl",
        passwordHash: "x",
        name: "Dueña",
        role: "owner",
      })
      .returning({ id: users.id, email: users.email, name: users.name });
    if (!user) throw new Error("Falta el usuario de prueba");
    owner = { ...user, role: "owner", branchId };
    const [phone] = await test.db
      .insert(agentPhones)
      .values({ branchId, userId: owner.id, phoneE164: PHONE, createdBy: owner.id })
      .returning({ id: agentPhones.id });
    if (!phone) throw new Error("Falta el teléfono de prueba");
    phoneId = phone.id;
  });
  afterEach(async () => {
    await test.close();
    vi.restoreAllMocks();
  });

  function insertIn(body: string, createdAt: Date, status = "received", extra = {}) {
    return test.db
      .insert(agentMessages)
      .values({
        branchId,
        phoneId,
        userId: owner.id,
        direction: "in",
        body,
        status,
        createdAt,
        updatedAt: createdAt,
        ...extra,
      })
      .returning({ id: agentMessages.id });
  }

  it("guarda la entrada una sola vez y marca last_seen_at", async () => {
    const first = await ingestInbound(test.db, text("wamid.A"), NOW);
    expect(first).toMatchObject({ kind: "stored", identity: { phoneId } });
    const rows = await test.db.select().from(agentMessages);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      direction: "in",
      status: "received",
      wamid: "wamid.A",
      branchId,
      phoneId,
      userId: owner.id,
      body: "hola",
      metaTimestamp: new Date("2026-12-05T14:59:30Z"),
      errorCode: null,
    });
    const [phone] = await test.db.select().from(agentPhones);
    expect(phone?.lastSeenAt).toEqual(NOW);

    expect(await ingestInbound(test.db, text("wamid.A", "otro texto"), NOW)).toEqual({
      kind: "duplicate",
    });
    expect(await test.db.select().from(agentMessages)).toHaveLength(1);
  });

  it("un número no enlazado no deja fila y el log solo lleva el hash", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await ingestInbound(test.db, text("wamid.X", "hola", "+56987654321"), NOW)).toEqual({
      kind: "unknown_sender",
    });
    expect(await test.db.select().from(agentMessages)).toHaveLength(0);
    const lines = spy.mock.calls.map((call) => String(call[0]));
    expect(lines.some((line) => line.includes("agent.unknown_sender"))).toBe(true);
    expect(lines.join("\n")).not.toContain("87654321");
  });

  it("el mensaje 21 en diez minutos queda ignored con rate_limited", async () => {
    for (let i = 0; i < AGENT_PER_PHONE_PER_10MIN; i++) {
      expect(await ingestInbound(test.db, text(`wamid.${i}`), minutesAgo(9))).toMatchObject({
        kind: "stored",
      });
    }
    const limited = await ingestInbound(test.db, text("wamid.limite"), NOW);
    expect(limited).toMatchObject({ kind: "rate_limited", identity: { phoneId } });
    const [row] = await test.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.wamid, "wamid.limite"));
    expect(row).toMatchObject({ status: "ignored", errorCode: "rate_limited" });
    // Pasados los diez minutos vuelve a aceptar.
    const later = new Date(NOW.getTime() + 2 * 60_000);
    expect(await ingestInbound(test.db, text("wamid.luego"), later)).toMatchObject({
      kind: "stored",
    });
  });

  it("la cuota diaria de la sucursal se aplica aunque el teléfono vaya lento", async () => {
    const createdAt = minutesAgo(60);
    await test.db.insert(agentMessages).values(
      Array.from({ length: 300 }, (_, i) => ({
        branchId,
        phoneId,
        userId: owner.id,
        direction: "in",
        wamid: `wamid.dia.${i}`,
        body: "x",
        status: "answered",
        createdAt,
        updatedAt: createdAt,
      })),
    );
    const result = await ingestInbound(test.db, text("wamid.301"), NOW);
    expect(result).toMatchObject({ kind: "quota" });
    const [row] = await test.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.wamid, "wamid.301"));
    expect(row).toMatchObject({ status: "ignored", errorCode: "quota" });
  });

  it("claimNext toma el más antiguo y respeta uno en proceso reciente", async () => {
    const [older] = await insertIn("primero", minutesAgo(2));
    await insertIn("segundo", minutesAgo(1));
    const claimed = await claimNext(test.db, phoneId, NOW);
    expect(claimed).toMatchObject({ id: older?.id, body: "primero", createdAt: minutesAgo(2) });
    const [row] = await test.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.id, older?.id ?? ""));
    expect(row).toMatchObject({ status: "processing", claimedAt: NOW });

    expect(await claimNext(test.db, phoneId, NOW)).toBeNull();

    await test.db
      .update(agentMessages)
      .set({ claimedAt: minutesAgo(5) })
      .where(eq(agentMessages.id, older?.id ?? ""));
    expect(await claimNext(test.db, phoneId, NOW)).toMatchObject({ body: "segundo" });
    expect(await claimNext(test.db, phoneId, NOW)).toBeNull();
  });

  it("recordReply crea la salida y responde la entrada; markFailed e markIgnored marcan", async () => {
    const [inbound] = await insertIn("hola", minutesAgo(1), "processing");
    if (!inbound) throw new Error("Falta la entrada");
    const outId = await recordReply(
      test.db,
      { id: inbound.id, phoneId, branchId, userId: owner.id },
      {
        body: "Hola, ¿en qué te ayudo?",
        wamid: "wamid.out",
        model: "gpt-5-mini",
        promptVersion: "w-1",
        tokensIn: 120,
        tokensOut: 30,
        steps: [{ tool: "panel" }],
      },
      NOW,
    );
    const rows = await test.db.select().from(agentMessages);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === inbound.id)).toMatchObject({
      status: "answered",
      answeredAt: NOW,
    });
    expect(rows.find((row) => row.id === outId)).toMatchObject({
      direction: "out",
      status: "sent",
      replyToId: inbound.id,
      wamid: "wamid.out",
      model: "gpt-5-mini",
      promptVersion: "w-1",
      tokensIn: 120,
      tokensOut: 30,
      steps: [{ tool: "panel" }],
      branchId,
    });

    const [other] = await insertIn("otro", NOW);
    await markFailed(test.db, other?.id ?? "", "timeout", NOW);
    expect(
      (await test.db.select().from(agentMessages)).find((r) => r.id === other?.id),
    ).toMatchObject({ status: "failed", errorCode: "timeout" });
    await markIgnored(test.db, other?.id ?? "", "window_closed", NOW);
    expect(
      (await test.db.select().from(agentMessages)).find((r) => r.id === other?.id),
    ).toMatchObject({ status: "ignored", errorCode: "window_closed" });
  });

  it("conversationWindow va en orden y excluye purgados, viejos y sin responder", async () => {
    await insertIn("viejo", new Date(NOW.getTime() - 25 * 3_600_000), "answered");
    await insertIn("purgado", minutesAgo(30), "answered", { purgedAt: NOW });
    await insertIn("sin responder", minutesAgo(1));
    await insertIn("pregunta", minutesAgo(20), "answered");
    await test.db.insert(agentMessages).values({
      branchId,
      phoneId,
      userId: owner.id,
      direction: "out",
      body: "respuesta",
      status: "sent",
      createdAt: minutesAgo(19),
      updatedAt: minutesAgo(19),
    });
    const window = await conversationWindow(test.db, phoneId, NOW);
    expect(window.map((m) => [m.direction, m.body])).toEqual([
      ["in", "pregunta"],
      ["out", "respuesta"],
    ]);

    for (let i = 0; i < AGENT_WINDOW_MESSAGES + 3; i++)
      await insertIn(`m${i}`, minutesAgo(100 - i), "answered");
    const full = await conversationWindow(test.db, phoneId, NOW);
    expect(full).toHaveLength(AGENT_WINDOW_MESSAGES);
    expect(full[0]?.body).toBe("m5");
    expect(full.at(-1)?.body).toBe("respuesta");
  });
});
