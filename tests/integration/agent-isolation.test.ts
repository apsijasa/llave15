import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { linkAgentPhone, listAgentPhones } from "../../src/server/agent/auth-phone.ts";
import { conversationWindow, ingestInbound, recordReply } from "../../src/server/agent/inbox.ts";
import { agentMessages } from "../../src/server/db/schema-agent.ts";
import type { InboundText } from "../../src/server/whatsapp/inbound.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const NOW = new Date("2026-12-05T15:00:00Z");
const text = (wamid: string, fromE164: string, body: string): InboundText => ({
  wamid,
  fromE164,
  body,
  metaTimestamp: NOW,
  phoneNumberId: "111222333",
});

it("aísla teléfonos, mensajes y ventana entre dos talleres", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const test = await createTestDb();
  try {
    const { vector, demo } = await seedTwoShops(test.db);
    const phoneA = "+56911111111";
    const phoneB = "+56922222222";
    const linkedA = await linkAgentPhone(
      test.db,
      vector.owner,
      { userId: vector.owner.id, phone: phoneA, label: "A" },
      NOW,
    );
    expect(linkedA).toMatchObject({ ok: true });
    expect(await listAgentPhones(test.db, demo.owner)).toEqual([]);
    expect(await listAgentPhones(test.db, vector.owner)).toHaveLength(1);

    // B no puede enlazar al dueño de A aunque conozca su id.
    expect(
      await linkAgentPhone(test.db, demo.owner, { userId: vector.owner.id, phone: phoneB }, NOW),
    ).toEqual({ ok: false, code: "user_not_found" });
    expect(
      await linkAgentPhone(test.db, demo.owner, { userId: demo.owner.id, phone: phoneB }, NOW),
    ).toMatchObject({ ok: true });

    const inA = await ingestInbound(test.db, text("wamid.A1", phoneA, "pregunta de A"), NOW);
    const inB = await ingestInbound(test.db, text("wamid.B1", phoneB, "pregunta de B"), NOW);
    if (inA.kind !== "stored" || inB.kind !== "stored") throw new Error("No se ingresaron");
    expect(inA.identity.user.branchId).toBe(vector.branch.id);
    expect(inB.identity.user.branchId).toBe(demo.branch.id);
    const [rowA] = await test.db
      .select({ branchId: agentMessages.branchId })
      .from(agentMessages)
      .where(eq(agentMessages.id, inA.messageId));
    expect(rowA?.branchId).toBe(vector.branch.id);

    const reply = {
      wamid: null,
      model: "gpt-5-mini",
      promptVersion: "w-1",
      tokensIn: 1,
      tokensOut: 1,
      steps: [],
    };
    const refA = {
      id: inA.messageId,
      phoneId: inA.identity.phoneId,
      branchId: vector.branch.id,
      userId: vector.owner.id,
    };
    const refB = {
      id: inB.messageId,
      phoneId: inB.identity.phoneId,
      branchId: demo.branch.id,
      userId: demo.owner.id,
    };
    await recordReply(test.db, refA, { ...reply, body: "respuesta a A" }, NOW);
    await recordReply(test.db, refB, { ...reply, body: "respuesta a B" }, NOW);

    const windowA = await conversationWindow(test.db, inA.identity.phoneId, NOW);
    expect(windowA.map((m) => m.body)).toEqual(["pregunta de A", "respuesta a A"]);
    expect(JSON.stringify(windowA)).not.toContain("B");
    const windowB = await conversationWindow(test.db, inB.identity.phoneId, NOW);
    expect(windowB.map((m) => m.body)).toEqual(["pregunta de B", "respuesta a B"]);
  } finally {
    await test.close();
    vi.restoreAllMocks();
  }
});
