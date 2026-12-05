import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentMessages, agentPhones } from "../../src/server/db/schema-agent.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import {
  type AgentRunner,
  type WebhookDeps,
  handleWebhookEvent,
  handleWebhookVerify,
} from "../../src/server/whatsapp/webhook.ts";
import { type TestDb, createBookingTestDb } from "../helpers/pglite.ts";

const NOW = new Date("2026-12-05T15:00:00Z");
const SECRETS = {
  appSecret: "app-secret-de-prueba-0123456789",
  verifyToken: "token-de-verificacion-xyz",
};
const URL_ = "https://llave15.example/api/whatsapp/webhook";

const sign = (body: string, secret = SECRETS.appSecret) =>
  `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

function event(
  messages: unknown[],
  extra: Record<string, unknown> = {},
  object = "whatsapp_business_account",
) {
  return JSON.stringify({
    object,
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "56222222222", phone_number_id: "111222333" },
              ...(messages.length > 0 ? { messages } : {}),
              ...extra,
            },
          },
        ],
      },
    ],
  });
}
const text = (id: string, body = "hola", from = "56912345678") => ({
  from,
  id,
  timestamp: "1764945570",
  type: "text",
  text: { body },
});
function post(body: string, signature: string | null = sign(body)) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature !== null) headers["x-hub-signature-256"] = signature;
  return new Request(URL_, { method: "POST", headers, body });
}

describe("webhook de WhatsApp del agente", () => {
  let test: TestDb;
  let runner: ReturnType<typeof vi.fn<AgentRunner>>;
  let deps: WebhookDeps;

  beforeEach(async () => {
    test = await createBookingTestDb();
    const [branch] = await test.db.select({ id: branches.id }).from(branches);
    if (!branch) throw new Error("Falta la sucursal de prueba");
    const [owner] = await test.db
      .insert(users)
      .values({
        branchId: branch.id,
        email: "duena@example.cl",
        passwordHash: "x",
        name: "Dueña",
        role: "owner",
      })
      .returning({ id: users.id });
    if (!owner) throw new Error("Falta el usuario de prueba");
    await test.db.insert(agentPhones).values({
      branchId: branch.id,
      userId: owner.id,
      phoneE164: "+56912345678",
      createdBy: owner.id,
    });
    runner = vi.fn<AgentRunner>(async () => ({ answered: 1, failed: 0 }));
    deps = { secrets: SECRETS, runner };
  });
  afterEach(async () => {
    await test.close();
    vi.restoreAllMocks();
  });

  const rows = () => test.db.select().from(agentMessages);
  const handle = (request: Request, d: WebhookDeps = deps) =>
    handleWebhookEvent(request, test.db, NOW, d);

  it("sin firma o con firma ajena responde 401 y no escribe", async () => {
    const warn = vi.spyOn(console, "log").mockImplementation(() => {});
    const body = event([text("wamid.A")]);
    expect((await handle(post(body, null))).status).toBe(401);
    expect((await handle(post(body, sign(body, "otro-secreto-cualquiera-12345")))).status).toBe(
      401,
    );
    expect((await handle(post(body, "sha256=zz"))).status).toBe(401);
    expect(await rows()).toHaveLength(0);
    expect(runner).not.toHaveBeenCalled();
    expect(warn.mock.calls.some((call) => String(call[0]).includes("agent.bad_signature"))).toBe(
      true,
    );
  });

  it("con firma válida ingresa, llama al runner y el reintento es duplicado", async () => {
    const body = event([text("wamid.A")]);
    const response = await handle(post(body));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ok: true,
      received: 1,
      duplicates: 0,
      ignored: 0,
      answered: 1,
    });
    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ wamid: "wamid.A", status: "received", direction: "in" });
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner.mock.calls[0]?.[1]).toBe(stored[0]?.phoneId);

    const retry = await handle(post(body));
    expect(await retry.json()).toMatchObject({ received: 0, duplicates: 1, answered: 0 });
    expect(await rows()).toHaveLength(1);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("remitente desconocido: 200, cero filas y sin runner", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const response = await handle(post(event([text("wamid.B", "hola", "56987654321")])));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ received: 0, ignored: 1 });
    expect(await rows()).toHaveLength(0);
    expect(runner).not.toHaveBeenCalled();
  });

  it("solo estados, otro número de destino o un mensaje que no es texto no ingresan", async () => {
    const statuses = await handle(
      post(event([], { statuses: [{ id: "wamid.S", status: "read" }] })),
    );
    expect(await statuses.json()).toMatchObject({ ok: true, received: 0, ignored: 0 });
    const image = await handle(
      post(event([{ ...text("wamid.I"), type: "image", text: undefined }])),
    );
    expect(await image.json()).toMatchObject({ received: 0, ignored: 1 });
    const other = await handle(post(event([text("wamid.O")])), { ...deps, phoneNumberId: "999" });
    expect(await other.json()).toMatchObject({ received: 0, ignored: 1 });
    expect(await rows()).toHaveLength(0);
    expect(runner).not.toHaveBeenCalled();
  });

  it("JSON roto es 400; otra forma es 200 ignored; sin secretos 503; otro método 405", async () => {
    expect((await handle(post("{no es json"))).status).toBe(400);
    const page = await handle(post(event([text("wamid.P")], {}, "page")));
    expect(page.status).toBe(200);
    expect(await page.json()).toEqual({ ok: true, ignored: true });
    const unconfigured = await handle(post(event([text("wamid.U")])), { runner });
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({ ok: false, code: "not_configured" });
    expect((await handle(new Request(URL_, { method: "PUT", body: "{}" }))).status).toBe(405);
    expect(await rows()).toHaveLength(0);
  });

  it("GET responde el reto con el token correcto y 403 con otro; sin secretos 503", async () => {
    const ok = handleWebhookVerify(
      new Request(
        `${URL_}?hub.mode=subscribe&hub.verify_token=${SECRETS.verifyToken}&hub.challenge=12345`,
      ),
      deps,
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("12345");
    const bad = handleWebhookVerify(
      new Request(`${URL_}?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=12345`),
      deps,
    );
    expect(bad.status).toBe(403);
    expect(handleWebhookVerify(new Request(`${URL_}?hub.mode=subscribe`), {}).status).toBe(503);
    expect(handleWebhookVerify(new Request(URL_, { method: "POST" }), deps).status).toBe(405);
  });

  it("si el runner lanza, el evento igual queda ingresado con 200", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing: WebhookDeps = {
      secrets: SECRETS,
      runner: vi.fn(async () => {
        throw new Error("modelo caído");
      }),
    };
    const response = await handle(post(event([text("wamid.F")])), failing);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ received: 1, answered: 0 });
    expect(await rows()).toHaveLength(1);
    expect(error.mock.calls.some((call) => String(call[0]).includes("agent.runner_failed"))).toBe(
      true,
    );
  });
});
