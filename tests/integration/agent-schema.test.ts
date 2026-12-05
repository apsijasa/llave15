import { getTableColumns, getTableName } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentMessages,
  agentPendingActions,
  agentPhones,
  agentTables,
} from "../../src/server/db/schema-agent.ts";
import { shops } from "../../src/server/db/schema-shops.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { type TestDb, createBookingTestDb } from "../helpers/pglite.ts";
import { insertBranchForShop } from "../helpers/shops.ts";

const NOW = new Date("2026-12-05T15:00:00Z");

describe("esquema del agente de WhatsApp", () => {
  let test: TestDb;
  let branchId: string;
  let otherBranchId: string;
  let ownerId: string;

  beforeEach(async () => {
    test = await createBookingTestDb();
    const [branch] = await test.db
      .select({ id: branches.id, shopId: branches.shopId })
      .from(branches);
    if (!branch) throw new Error("Falta la sucursal de prueba");
    branchId = branch.id;
    otherBranchId = (await insertBranchForShop(test.db, branch.shopId, "Otra")).id;
    const [owner] = await test.db
      .insert(users)
      .values({
        branchId,
        email: "duena@example.cl",
        passwordHash: "x",
        name: "Dueña",
        role: "owner",
      })
      .returning({ id: users.id });
    if (!owner) throw new Error("Falta el usuario de prueba");
    ownerId = owner.id;
  });
  afterEach(() => test.close());

  async function phone(phoneE164: string, branch = branchId) {
    const [row] = await test.db
      .insert(agentPhones)
      .values({ branchId: branch, userId: ownerId, phoneE164, createdBy: ownerId })
      .returning({ id: agentPhones.id });
    if (!row) throw new Error("No se insertó el teléfono");
    return row.id;
  }

  function message(phoneId: string, wamid: string | null, extra: Record<string, unknown> = {}) {
    return test.db.insert(agentMessages).values({
      branchId,
      phoneId,
      userId: ownerId,
      direction: "in",
      wamid,
      body: "hola",
      metaTimestamp: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      ...extra,
    });
  }

  it("el teléfono es único en toda la plataforma y debe venir en E.164", async () => {
    await phone("+56912345678");
    await expect(phone("+56912345678", otherBranchId)).rejects.toMatchObject({
      cause: { code: "23505" },
    });
    await expect(phone("56912345678")).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(phone("+0123456789")).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("un wamid no se guarda dos veces; las salidas sin wamid sí", async () => {
    const phoneId = await phone("+56912345678");
    await message(phoneId, "wamid.A");
    await expect(message(phoneId, "wamid.A")).rejects.toMatchObject({ cause: { code: "23505" } });
    await message(phoneId, null, { direction: "out", status: "sent" });
    await message(phoneId, null, { direction: "out", status: "sent" });
    await expect(message(phoneId, "wamid.B", { direction: "x" })).rejects.toMatchObject({
      cause: { code: "23514" },
    });
    await expect(message(phoneId, "wamid.C", { status: "raro" })).rejects.toMatchObject({
      cause: { code: "23514" },
    });
    await expect(message(phoneId, "wamid.D", { tokensIn: -1 })).rejects.toMatchObject({
      cause: { code: "23514" },
    });
  });

  it("una sola acción pendiente por teléfono; una cancelada no bloquea la siguiente", async () => {
    const phoneId = await phone("+56912345678");
    const [inbound] = await message(phoneId, "wamid.A").returning({ id: agentMessages.id });
    if (!inbound) throw new Error("No se insertó el mensaje");
    const pending = (status: string) =>
      test.db.insert(agentPendingActions).values({
        branchId,
        phoneId,
        userId: ownerId,
        messageId: inbound.id,
        tool: "cambiar_estado_orden",
        args: { numero: "OT-00001", estado: "en_pausa", nota: null },
        summary: "Voy a pasar la orden OT-00001 a En pausa.",
        status,
        expiresAt: new Date(NOW.getTime() + 10 * 60_000),
        createdAt: NOW,
        updatedAt: NOW,
      });
    await pending("pending");
    await expect(pending("pending")).rejects.toMatchObject({ cause: { code: "23505" } });
    await pending("cancelled");
    await expect(pending("otro")).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("las tres tablas existen con todas sus columnas y el taller de prueba sigue intacto", async () => {
    expect(agentTables.map(getTableName)).toEqual([
      "agent_phones",
      "agent_messages",
      "agent_pending_actions",
    ]);
    for (const table of agentTables) {
      const result = await test.client.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_name = $1",
        [getTableName(table)],
      );
      const present = new Set(result.rows.map((row) => row.column_name));
      for (const column of Object.values(getTableColumns(table))) {
        expect(present.has(column.name), `${getTableName(table)}.${column.name}`).toBe(true);
      }
    }
    expect(await test.db.select({ id: shops.id }).from(shops)).toHaveLength(1);
  });
});
