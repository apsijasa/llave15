import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { getGetnetUatEnv } from "../../src/lib/env.ts";
import { recordAttempt } from "../../src/server/getnet/attempt.ts";
import { connectUat, reference } from "../../src/server/getnet/uat.ts";

const terminal = { idTerminal: "80005000", idSucursal: 12983, serialNumber: "SNPRUEBA1234" };
const config = { clientId: "test", clientSecret: "test-only", terminal };
const sale = { ticketNumber: "TEST123", amount: 5200, employeeId: 1 };
const approved = {
  functionCode: 100,
  responseCode: 0,
  ticket: sale.ticketNumber,
  amount: sale.amount,
  terminalId: terminal.idTerminal,
  authorizationCode: "ABC123",
  operationId: 60,
  accountNumber: "sensitive",
};
function ok(data: unknown, code = 1) {
  return Response.json({ status: "OK", errorCode: 0, code, data });
}
function mock() {
  return vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(ok({ token: "uat" }))
    .mockResolvedValueOnce(ok([{ ...terminal, idTerminal: 80005000 }]));
}
it("no acepta configuración ausente", () => {
  expect(() => getGetnetUatEnv({})).toThrow("GETNET_UAT_CLIENT_ID");
});
it("comprueba la sucursal antes de operar", async () => {
  const http = mock();
  await expect(
    connectUat({ ...config, terminal: { ...terminal, idSucursal: 1 } }, http),
  ).rejects.toThrow();
  expect(http).toHaveBeenCalledTimes(2);
});
it("usa el simulador y recupera una venta pendiente sin repetirla", async () => {
  const http = mock()
    .mockResolvedValueOnce(
      ok({ response: { functionCode: 106, responseCode: 0, connected: true } }),
    )
    .mockResolvedValueOnce(ok({ idPosTxs: 32, response: null }))
    .mockResolvedValueOnce(ok(null, 2))
    .mockResolvedValueOnce(ok(approved));
  const client = await connectUat(config, http);
  expect(await client.check()).toBe(true);
  expect(await client.send(sale)).toMatchObject({ status: "pending", idPosTxs: 32 });
  expect(await client.lookup(sale)).toMatchObject({ status: "pending" });
  const result = await client.lookup(sale);
  expect(result).toEqual({
    status: "approved",
    customId: reference(config, sale),
    operationId: 60,
    amountClp: 5200,
    method: "tarjeta",
    posProvider: "getnet",
  });
  const base = "https://api-uat-getnet-posintegrado.ione.cl/api/";
  expect(http.mock.calls.map((c) => c[0])).toEqual(
    [
      "postxs/auth",
      "posdata",
      "postxs/poll",
      "postxs/sale",
      ...Array(2).fill(`postxs?customId=${reference(config, sale)}`),
    ].map((path) => base + path),
  );
  expect(http.mock.calls[0]?.[1]?.body?.toString()).toBe("clientId=test&clientSecret=test-only");
  const request = http.mock.calls[3]?.[1];
  expect(request?.headers).toMatchObject({ Authorization: "Bearer uat" });
  expect(JSON.parse(String(request?.body))).toMatchObject({
    ...terminal,
    ...sale,
    command: 100,
    customId: reference(config, sale),
  });
});
it.each([
  [{ amount: 1 }, "unknown"],
  [{ terminalId: "other" }, "unknown"],
  [{ ticket: "other" }, "unknown"],
  [{ functionCode: 106 }, "unknown"],
  [{ authorizationCode: "" }, "unknown"],
  [{ responseCode: 5 }, "declined"],
  [{}, "approved"],
] as const)("valida la respuesta inmediata %j", async (change, status) => {
  const client = await connectUat(
    config,
    mock().mockResolvedValueOnce(ok({ idPosTxs: 1, response: { ...approved, ...change } })),
  );
  expect((await client.send(sale)).status).toBe(status);
});
it("un customId ajeno nunca confirma el pago", async () => {
  const client = await connectUat(
    config,
    mock().mockResolvedValueOnce(ok({ idPosTxs: 1, customId: "otro", response: approved })),
  );
  expect((await client.send(sale)).status).toBe("unknown");
});
it("rechaza montos inválidos sin enviar el comando", async () => {
  const http = mock();
  const client = await connectUat(config, http);
  await expect(client.send({ ...sale, amount: 0 })).rejects.toThrow();
  expect(http).toHaveBeenCalledTimes(2);
});
it("bloquea intentos concurrentes y conserva la consulta tras perder la respuesta", async () => {
  const dir = await mkdtemp(join(tmpdir(), "llave15-"));
  try {
    const http = mock().mockRejectedValueOnce(new Error("timeout"));
    const client = await connectUat(config, http);
    const attempts = await Promise.allSettled(
      [1, 2].map(() => recordAttempt(dir, config, sale, true)),
    );
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    await expect(client.send(sale)).rejects.toThrow("timeout");
    expect(http).toHaveBeenCalledTimes(3);
    await expect(recordAttempt(dir, config, sale, true)).rejects.toThrow();
    await expect(recordAttempt(dir, config, { ...sale, amount: 1 }, false)).rejects.toThrow();
    expect(await recordAttempt(dir, config, sale, false)).toEqual(sale);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
