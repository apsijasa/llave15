import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CANCELLED_TEXT,
  CONFIRM_SUFFIX,
  EXPIRED_PREFIX,
  pendingFor,
  SUPERSEDED_PREFIX,
} from "../../src/server/agent/confirm.ts";
import { ingestInbound } from "../../src/server/agent/inbox.ts";
import { createOpenAiModel } from "../../src/server/agent/openai-client.ts";
import { processInbound } from "../../src/server/agent/process.ts";
import { describeWriteAction, executeWriteAction } from "../../src/server/agent/tools-write.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import type { Role } from "../../src/server/auth/permissions.ts";
import { agentMessages, agentPendingActions } from "../../src/server/db/schema-agent.ts";
import { workOrders, workOrderStatusHistory } from "../../src/server/db/schema-orders.ts";
import { auditLog, bikes, customers } from "../../src/server/db/schema-taller.ts";
import { bookingBlocks, bookings, branches, users } from "../../src/server/db/schema.ts";
import { noneProvider } from "../../src/server/library/ai-provider.ts";
import { freeBlocks } from "../../src/server/taller/manual-booking.ts";
import { changeOrderStatus } from "../../src/server/taller/status.ts";
import type { InboundText } from "../../src/server/whatsapp/inbound.ts";
import {
  callTool,
  fakeSender,
  linkPhone,
  say,
  scriptedOpenAi,
  seedOrder,
} from "../helpers/agent.ts";
import { type TestDb, createBookingTestDb } from "../helpers/pglite.ts";

const NOW = new Date("2026-12-05T15:00:00Z");
const PHONE = "+56912345678";
const DAY = "2026-12-09";
const ENV = {
  provider: "openai" as const,
  openaiApiKey: "sk-clave-de-prueba-0123456789",
  model: "gpt-5-mini",
};
const minutesLater = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

async function seedUser(
  db: TestDb["db"],
  branchId: string,
  role: Role,
  name: string,
  email: string,
) {
  const [row] = await db
    .insert(users)
    .values({ branchId, email, passwordHash: "x", name, role })
    .returning({ id: users.id, email: users.email, name: users.name });
  if (!row) throw new Error("Falta el usuario de prueba");
  return { ...row, role, branchId } satisfies SessionUser;
}

describe("escrituras del agente con confirmación", () => {
  let test: TestDb;
  let owner: SessionUser;
  let phoneId: string;
  let wamid = 0;

  beforeEach(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    test = await createBookingTestDb();
    const [branch] = await test.db.select({ id: branches.id }).from(branches);
    if (!branch) throw new Error("Falta la sucursal de prueba");
    owner = await seedUser(test.db, branch.id, "owner", "Dueña", "duena@example.cl");
    await seedUser(test.db, branch.id, "mechanic", "Pedro Soto", "ps@example.cl");
    await seedUser(test.db, branch.id, "mechanic", "Pedro Díaz", "pd@example.cl");
    await seedUser(test.db, branch.id, "mechanic", "Carla Rojas", "cr@example.cl");
    phoneId = await linkPhone(test.db, owner, PHONE);
  });
  afterEach(async () => {
    await test.close();
    vi.restoreAllMocks();
  });

  const deps = (fetchImpl: typeof fetch, sender = fakeSender()) => ({
    model: createOpenAiModel(ENV, fetchImpl),
    library: noneProvider,
    sender: sender.sender,
  });
  /** Ingresa un mensaje del dueño y lo procesa con el modelo guionado; devuelve lo enviado. */
  async function talk(body: string, responses: unknown[], at = NOW) {
    wamid += 1;
    const text: InboundText = {
      wamid: `wamid.${wamid}`,
      fromE164: PHONE,
      body,
      metaTimestamp: at,
      phoneNumberId: "1",
    };
    const stored = await ingestInbound(test.db, text, at);
    if (stored.kind !== "stored") throw new Error(`No se ingresó: ${stored.kind}`);
    const fetchImpl = scriptedOpenAi(responses);
    const sent = fakeSender();
    const totals = await processInbound(test.db, phoneId, deps(fetchImpl, sent), at);
    return { totals, fetchImpl, reply: sent.sent[0]?.body ?? "", messageId: stored.messageId };
  }
  const pendings = () =>
    test.db.select().from(agentPendingActions).orderBy(agentPendingActions.createdAt);
  async function orderInProgress() {
    const order = await seedOrder(test.db, owner, NOW);
    await test.db
      .update(workOrders)
      .set({ receivedAt: NOW })
      .where(eq(workOrders.id, order.orderId));
    const moved = await changeOrderStatus(test.db, owner, order.orderId, "en_progreso", null, NOW);
    if (!moved.ok) throw new Error(moved.code);
    return order;
  }
  const describe_ = (name: string, args: unknown, actor = owner, now = NOW) =>
    describeWriteAction(test.db, actor, name, JSON.stringify(args), now);

  it("propone, guarda la pendiente y pide confirmación sin volver al modelo", async () => {
    const order = await orderInProgress();
    const { reply, fetchImpl, messageId } = await talk("pon la OT-1 en pausa", [
      callTool("cambiar_estado_orden", {
        numero: "OT-1",
        estado: "en_pausa",
        nota: "falta el cliente",
      }),
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(reply.endsWith(CONFIRM_SUFFIX)).toBe(true);
    expect(reply).toContain("de En progreso a En pausa");
    expect(reply).toContain("«falta el cliente»");
    const [pending] = await pendings();
    expect(pending).toMatchObject({
      status: "pending",
      tool: "cambiar_estado_orden",
      messageId,
      phoneId,
      userId: owner.id,
      args: { id: order.orderId, estado: "en_pausa", nota: "falta el cliente" },
    });
    expect(pending?.expiresAt.getTime()).toBe(minutesLater(10).getTime());
    const [out] = await test.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.direction, "out"));
    expect(out?.steps).toEqual([
      expect.objectContaining({ tool: "cambiar_estado_orden", ok: true }),
    ]);
  });

  it("«sí» ejecuta: estado, historial, auditoría del dominio y del agente; «no» no hace nada", async () => {
    const order = await orderInProgress();
    await talk("pon la OT-1 en pausa", [
      callTool("cambiar_estado_orden", { numero: "1", estado: "en_pausa", nota: null }),
    ]);
    const yes = await talk("Sí", [say("no debería llamarme")], minutesLater(1));
    expect(yes.fetchImpl).not.toHaveBeenCalled();
    expect(yes.reply).toContain("quedó en En pausa");
    const [row] = await test.db.select().from(workOrders).where(eq(workOrders.id, order.orderId));
    expect(row?.status).toBe("en_pausa");
    const history = await test.db
      .select()
      .from(workOrderStatusHistory)
      .where(
        and(
          eq(workOrderStatusHistory.workOrderId, order.orderId),
          eq(workOrderStatusHistory.toStatus, "en_pausa"),
        ),
      );
    expect(history).toHaveLength(1);
    const [pending] = await pendings();
    expect(pending).toMatchObject({ status: "confirmed", resultCode: "ok" });
    const audits = await test.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "agent.action_confirmed"));
    expect(audits).toHaveLength(1);
    expect(audits[0]?.details).toMatchObject({ tool: "cambiar_estado_orden", resultCode: "ok" });
    const [outIn] = await test.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.wamid, "wamid.2"));
    expect(outIn?.status).toBe("answered");

    // Otra propuesta y un «no».
    await talk(
      "ahora a en progreso",
      [callTool("cambiar_estado_orden", { numero: "1", estado: "en_progreso", nota: null })],
      minutesLater(2),
    );
    const no = await talk("no", [say("tampoco")], minutesLater(3));
    expect(no.fetchImpl).not.toHaveBeenCalled();
    expect(no.reply).toBe(CANCELLED_TEXT);
    expect((await pendings()).map((p) => p.status)).toEqual(["confirmed", "cancelled"]);
    const [still] = await test.db.select().from(workOrders).where(eq(workOrders.id, order.orderId));
    expect(still?.status).toBe("en_pausa");
  });

  it("otro texto deja la pendiente sin hacer y sigue al modelo con el prefijo; vencida solo avisa", async () => {
    await orderInProgress();
    await talk("pausa la 1", [
      callTool("cambiar_estado_orden", { numero: "1", estado: "en_pausa", nota: null }),
    ]);
    const other = await talk("¿qué hora es?", [say("Son las 12:01.")], minutesLater(1));
    expect(other.fetchImpl).toHaveBeenCalledTimes(1);
    expect(other.reply).toBe(`${SUPERSEDED_PREFIX}Son las 12:01.`);
    expect((await pendings())[0]).toMatchObject({ status: "cancelled", resultCode: "superseded" });

    await talk(
      "pausa la 1",
      [callTool("cambiar_estado_orden", { numero: "1", estado: "en_pausa", nota: null })],
      minutesLater(2),
    );
    const late = await talk("sí", [say("¿En qué te ayudo?")], minutesLater(13));
    expect(late.fetchImpl).toHaveBeenCalledTimes(1);
    expect(late.reply).toBe(`${EXPIRED_PREFIX}¿En qué te ayudo?`);
    expect((await pendings())[1]).toMatchObject({ status: "expired", resultCode: "expired" });
    expect(await pendingFor(test.db, phoneId, minutesLater(14))).toBeNull();
  });

  it("una segunda propuesta reemplaza a la anterior: una sola pendiente", async () => {
    await orderInProgress();
    await talk("pausa la 1", [
      callTool("cambiar_estado_orden", { numero: "1", estado: "en_pausa", nota: null }),
    ]);
    // El modelo propone de nuevo (el texto no es sí/no, así que la anterior ya queda superseded
    // y la nueva se inserta; el índice único exige una sola `pending` por teléfono).
    await talk(
      "mejor espera repuesto",
      [callTool("cambiar_estado_orden", { numero: "1", estado: "esperando_repuesto", nota: null })],
      minutesLater(1),
    );
    const rows = await pendings();
    expect(rows.map((p) => [p.status, p.resultCode])).toEqual([
      ["cancelled", "superseded"],
      ["pending", null],
    ]);
    expect(rows[1]?.args).toMatchObject({ estado: "esperando_repuesto" });
  });

  it("transición inválida, permiso insuficiente y mecánico ambiguo vuelven al modelo sin pendiente", async () => {
    const order = await seedOrder(test.db, owner, NOW); // creado, sin recepción terminada
    expect(
      await describe_("cambiar_estado_orden", { numero: "1", estado: "en_progreso", nota: null }),
    ).toEqual({ ok: false, code: "reception_pending" });
    const invalid = await talk("pásala a esperando repuesto", [
      callTool("cambiar_estado_orden", { numero: "1", estado: "esperando_repuesto", nota: null }),
      say("No se puede desde Creado."),
    ]);
    expect(invalid.fetchImpl).toHaveBeenCalledTimes(2);
    const second = JSON.parse(
      String((invalid.fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body),
    );
    const output = second.input.find(
      (item: { type?: string }) => item.type === "function_call_output",
    );
    expect(JSON.parse(output.output)).toMatchObject({ error: "invalid_transition" });
    expect(invalid.reply).toBe("No se puede desde Creado.");
    expect(await pendings()).toHaveLength(0);

    const [branch] = await test.db.select({ id: branches.id }).from(branches);
    const mechanic = await seedUser(
      test.db,
      branch?.id ?? "",
      "mechanic",
      "Mecánico Sin Permiso",
      "msp@example.cl",
    );
    expect(
      await describe_(
        "cambiar_estado_orden",
        { numero: "1", estado: "cancelada", nota: null },
        mechanic,
      ),
    ).toEqual({
      ok: false,
      code: "forbidden",
    });

    const ambiguous = await describe_("asignar_mecanico", { numero: "1", mecanico: "Pedro" });
    expect(ambiguous).toMatchObject({ code: "ambiguous" });
    expect((ambiguous as { detail?: string }).detail).toContain("Pedro Soto");
    expect((ambiguous as { detail?: string }).detail).toContain("Pedro Díaz");
    const unique = await describe_("asignar_mecanico", { numero: "1", mecanico: "carla" });
    expect(unique).toMatchObject({
      ok: true,
      proposal: { tool: "asignar_mecanico", summary: expect.stringContaining("a Carla Rojas") },
    });
    if (!unique.ok) throw new Error("no propuso");
    const executed = await executeWriteAction(test.db, owner, unique.proposal, NOW);
    expect(executed).toMatchObject({ ok: true });
    const [row] = await test.db.select().from(workOrders).where(eq(workOrders.id, order.orderId));
    expect(row?.assignedMechanicId).toBeTruthy();
  });

  it("anotar_orden agrega con la marca de WhatsApp y reemplazar borra lo anterior", async () => {
    const order = await seedOrder(test.db, owner, NOW);
    const first = await describe_("anotar_orden", {
      numero: "1",
      campo: "diagnosis",
      texto: "Cadena estirada",
      modo: "agregar",
    });
    if (!first.ok) throw new Error(first.code);
    expect(await executeWriteAction(test.db, owner, first.proposal, NOW)).toMatchObject({
      ok: true,
    });
    const second = await describe_("anotar_orden", {
      numero: "1",
      campo: "diagnosis",
      texto: "Piñón gastado",
      modo: "agregar",
    });
    if (!second.ok) throw new Error(second.code);
    await executeWriteAction(test.db, owner, second.proposal, NOW);
    let [row] = await test.db.select().from(workOrders).where(eq(workOrders.id, order.orderId));
    expect(row?.diagnosis).toBe(
      "— 05-12 vía WhatsApp: Cadena estirada\n— 05-12 vía WhatsApp: Piñón gastado",
    );
    const replace = await describe_("anotar_orden", {
      numero: "1",
      campo: "diagnosis",
      texto: "Todo nuevo",
      modo: "reemplazar",
    });
    if (!replace.ok) throw new Error(replace.code);
    await executeWriteAction(test.db, owner, replace.proposal, NOW);
    [row] = await test.db.select().from(workOrders).where(eq(workOrders.id, order.orderId));
    expect(row?.diagnosis).toBe("Todo nuevo");
  });

  it("crear_reserva ocupa el bloque al confirmar y rechaza una hora tomada; cancelar y reprogramar", async () => {
    const args = {
      fecha: DAY,
      hora: "16:00",
      nombre: "Javiera Rojas",
      telefono: "+56911111111",
      bicicleta: "Specialized ruta",
      descripcion: "Cambio de cadena y ajuste de frenos",
      modo: "taller",
      comuna: null,
      direccion: null,
      bicis: 1,
    };
    const proposed = await talk("reserva a Javiera el miércoles a las 16", [
      callTool("crear_reserva", args),
    ]);
    expect(proposed.reply).toContain("Voy a reservar para Javiera Rojas");
    expect(proposed.reply).toContain("09-12-2026 a las 16:00");
    expect(await test.db.select().from(bookings)).toHaveLength(0);
    const confirmed = await talk("dale", [say("x")], minutesLater(1));
    expect(confirmed.fetchImpl).not.toHaveBeenCalled();
    const [booking] = await test.db.select().from(bookings);
    if (!booking) throw new Error("No se creó la reserva");
    expect(booking).toMatchObject({
      source: "whatsapp",
      status: "confirmed",
      serviceDate: DAY,
      branchId: owner.branchId,
    });
    expect(confirmed.reply).toContain(`Reserva ${booking.code} creada`);
    expect(await test.db.select().from(bookingBlocks)).toHaveLength(1);
    const free = (
      await freeBlocks(test.db, DAY, "taller", minutesLater(2), 1, undefined, owner.branchId)
    ).map((b) => b.start);
    expect(free).not.toContain("16:00");
    expect(
      await describe_(
        "crear_reserva",
        { ...args, telefono: "+56922222222" },
        owner,
        minutesLater(2),
      ),
    ).toEqual({
      ok: false,
      code: "slot_unavailable",
    });

    const move = await describe_(
      "reprogramar_reserva",
      { codigo: booking.code.toLowerCase(), fecha: DAY, hora: "17:00" },
      owner,
      minutesLater(2),
    );
    if (!move.ok) throw new Error(move.code);
    expect(move.proposal.summary).toContain("al 09-12-2026 a las 17:00");
    expect(await executeWriteAction(test.db, owner, move.proposal, minutesLater(2))).toMatchObject({
      ok: true,
    });
    const [moved] = await test.db.select().from(bookings);
    expect(moved?.startsAt.toISOString()).toBe(new Date(`${DAY}T20:00:00Z`).toISOString());

    const cancel = await describe_(
      "cancelar_reserva",
      { codigo: booking.code },
      owner,
      minutesLater(3),
    );
    if (!cancel.ok) throw new Error(cancel.code);
    expect(
      await executeWriteAction(test.db, owner, cancel.proposal, minutesLater(3)),
    ).toMatchObject({ ok: true });
    const [cancelled] = await test.db.select().from(bookings);
    expect(cancelled?.status).toBe("cancelled");
    expect(
      await describe_("cancelar_reserva", { codigo: booking.code }, owner, minutesLater(4)),
    ).toEqual({
      ok: false,
      code: "invalid_transition",
    });
    expect(await describe_("cancelar_reserva", { codigo: "NOEXISTE" })).toEqual({
      ok: false,
      code: "not_found",
    });
  });

  it("recibir_bicicleta crea cliente y bici nuevos o reutiliza al cliente por teléfono", async () => {
    const fresh = await describe_("recibir_bicicleta", {
      cliente: { telefono: "9 8765 4321", nombre: "Nuevo Cliente", correo: null },
      bici: { marca: "Giant", modelo: "Talon", tipo: "MTB", anio: 2022 },
      servicio: "Revisión completa",
    });
    if (!fresh.ok) throw new Error(fresh.code);
    expect(fresh.proposal.summary).toContain("cliente nuevo");
    const created = await executeWriteAction(test.db, owner, fresh.proposal, NOW);
    expect(created).toMatchObject({ ok: true, text: expect.stringContaining("/taller/ordenes/") });
    expect((created as { text: string }).text).toContain("Orden OT-00001 creada");
    const [customer] = await test.db.select().from(customers);
    expect(customer).toMatchObject({ name: "Nuevo Cliente", phoneE164: "+56987654321" });
    expect(await test.db.select().from(bikes)).toHaveLength(1);
    const [order] = await test.db.select().from(workOrders);
    expect(order?.status).toBe("creado");

    const again = await describe_("recibir_bicicleta", {
      cliente: { telefono: "+56987654321", nombre: null, correo: null },
      bici: { marca: "Trek", modelo: "FX", tipo: "urbana", anio: null },
      servicio: "Frenos",
    });
    if (!again.ok) throw new Error(again.code);
    expect(again.proposal.summary).toContain("Nuevo Cliente (cliente existente)");
    await executeWriteAction(test.db, owner, again.proposal, NOW);
    expect(await test.db.select().from(customers)).toHaveLength(1);
    expect(await test.db.select().from(bikes)).toHaveLength(2);

    expect(
      await describe_("recibir_bicicleta", {
        cliente: { telefono: "+56911112222", nombre: null, correo: null },
        bici: { marca: "Trek", modelo: "FX", tipo: "urbana", anio: null },
        servicio: "Frenos",
      }),
    ).toMatchObject({ ok: false, code: "validation_error" });
    expect(
      await describe_("recibir_bicicleta", {
        cliente: { telefono: "+56911112222", nombre: "Ana", correo: null },
        bici: { marca: "Trek", modelo: "FX", tipo: "tandem", anio: null },
        servicio: "Frenos",
      }),
    ).toMatchObject({
      ok: false,
      code: "validation_error",
      detail: expect.stringContaining("mtb"),
    });
  });
});
