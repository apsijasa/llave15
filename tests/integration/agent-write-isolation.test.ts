import { expect, it, vi } from "vitest";
import { resolveAgentUser } from "../../src/server/agent/auth-phone.ts";
import { pendingFor, proposeAction } from "../../src/server/agent/confirm.ts";
import { ingestInbound } from "../../src/server/agent/inbox.ts";
import { bookingIdByCode, describeWriteAction } from "../../src/server/agent/tools-write.ts";
import { agentPendingActions } from "../../src/server/db/schema-agent.ts";
import { createManualBooking } from "../../src/server/taller/manual-booking.ts";
import { linkPhone, seedOrder } from "../helpers/agent.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const NOW = new Date("2026-12-05T15:00:00Z");

it("las escrituras del agente no cruzan de taller: órdenes, reservas y pendientes", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const test = await createTestDb();
  try {
    const { vector, demo } = await seedTwoShops(test.db);
    // Solo A tiene una orden (la número 1) y una reserva; B pregunta por ellas.
    await seedOrder(test.db, vector.owner, NOW, { customerName: "Cliente De Vector" });
    const booked = await createManualBooking(
      test.db,
      vector.owner,
      {
        mode: "taller",
        service_date: "2026-12-09",
        start: "16:00",
        nombre: "Reserva De Vector",
        telefono: "911111111",
        bicicleta: "Ruta Specialized",
        descripcion: "Cambio de cadena y ajuste",
        source: "telefono",
        consentimiento: true,
      },
      NOW,
      { notify: async () => {} },
    );
    if (!booked.ok) throw new Error(booked.code);
    const code = booked.booking.code;

    const fromB = (name: string, args: unknown) =>
      describeWriteAction(test.db, demo.owner, name, JSON.stringify(args), NOW);
    const notFound = { ok: false, code: "not_found" };
    expect(
      await fromB("cambiar_estado_orden", { numero: "1", estado: "en_progreso", nota: null }),
    ).toEqual(notFound);
    expect(
      await fromB("anotar_orden", {
        numero: "OT-00001",
        campo: "notes",
        texto: "hola",
        modo: "agregar",
      }),
    ).toEqual(notFound);
    expect(await fromB("asignar_mecanico", { numero: "1", mecanico: null })).toEqual(notFound);
    expect(await fromB("cancelar_reserva", { codigo: code })).toEqual(notFound);
    expect(
      await fromB("reprogramar_reserva", { codigo: code, fecha: "2026-12-09", hora: "17:00" }),
    ).toEqual(notFound);
    expect(await bookingIdByCode(test.db, demo.owner, code)).toBeNull();
    expect(await bookingIdByCode(test.db, vector.owner, code)).toMatchObject({
      id: booked.booking.id,
    });
    expect(await test.db.select().from(agentPendingActions)).toHaveLength(0);

    // Una pendiente de A no es visible desde el teléfono de B.
    const phoneA = "+56911111111";
    const phoneB = "+56922222222";
    await linkPhone(test.db, vector.owner, phoneA);
    await linkPhone(test.db, demo.owner, phoneB);
    const identityA = await resolveAgentUser(test.db, phoneA, NOW);
    const identityB = await resolveAgentUser(test.db, phoneB, NOW);
    if (!identityA || !identityB) throw new Error("No resuelven");
    const inA = await ingestInbound(
      test.db,
      {
        wamid: "wamid.A",
        fromE164: phoneA,
        body: "cancela",
        metaTimestamp: NOW,
        phoneNumberId: "1",
      },
      NOW,
    );
    if (inA.kind !== "stored") throw new Error("No se ingresó");
    const proposal = await describeWriteAction(
      test.db,
      vector.owner,
      "cancelar_reserva",
      JSON.stringify({ codigo: code }),
      NOW,
    );
    if (!proposal.ok) throw new Error(proposal.code);
    await proposeAction(test.db, identityA, inA.messageId, proposal.proposal, NOW);
    expect(await pendingFor(test.db, identityB.phoneId, NOW)).toBeNull();
    expect(await pendingFor(test.db, identityA.phoneId, NOW)).toMatchObject({
      tool: "cancelar_reserva",
    });
    const [row] = await test.db.select().from(agentPendingActions);
    expect(row?.branchId).toBe(vector.branch.id);
  } finally {
    await test.close();
  }
});
