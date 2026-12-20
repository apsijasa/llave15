import { afterEach, expect, it, vi } from "vitest";
import { getSmartPosMode } from "../../src/lib/env.ts";
import {
  checkoutInput,
  checkTerminal,
  readCheckout,
  signCheckout,
  startCheckout,
} from "../../src/server/getnet/checkout.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const user = { id: "staff", branchId: "00000000-0000-4000-8000-000000000001" };
const now = new Date("2026-12-16T17:00:00Z");
it("firma cada intento para un solo usuario, sucursal y plazo", () => {
  const token = signCheckout(startCheckout(now), user);
  expect(readCheckout(token, { ...user, id: "other" }, now)).toBeNull();
  expect(readCheckout(token, { ...user, branchId: "other" }, now)).toBeNull();
  expect(readCheckout(token, user, new Date(now.getTime() + 86400000))).toBeNull();
  expect(readCheckout(`X${token.slice(1)}`, user, now)).toBeNull();
});
it("exige activar UAT por sucursal y contar con configuración completa", () => {
  const env = { GETNET_UAT_WEB_BRANCH_ID: user.branchId };
  expect(getSmartPosMode(user.branchId, env)).toBe("incomplete");
  expect(getSmartPosMode("other", env)).toBe("demo");
  expect(
    getSmartPosMode(user.branchId, {
      ...env,
      GETNET_UAT_CLIENT_ID: "test",
      GETNET_UAT_CLIENT_SECRET: "demo",
      GETNET_UAT_TERMINAL: "80005000",
      GETNET_UAT_SERIAL: "SNPRUEBA1234",
      GETNET_UAT_BRANCH: "12983",
    }),
  ).toBe("uat");
});
it("rechaza montos inválidos o campos de pago ajenos", () => {
  for (const amount of ["0", "-10", "3.4", "2147483648", "1e3"])
    expect(checkoutInput.safeParse({ action: "send", token: "x", amount }).success).toBe(false);
  expect(
    checkoutInput.safeParse({ action: "send", token: "x", amount: "50", orderId: "123" }).success,
  ).toBe(false);
});

it("verifica el equipo de pruebas sin llamar a venta ni aceptar referencias vencidas", async () => {
  vi.stubEnv("GETNET_UAT_WEB_BRANCH_ID", user.branchId);
  vi.stubEnv("GETNET_UAT_CLIENT_ID", "demo");
  vi.stubEnv("GETNET_UAT_CLIENT_SECRET", "test-only");
  vi.stubEnv("GETNET_UAT_TERMINAL", "80005000");
  vi.stubEnv("GETNET_UAT_BRANCH", "12983");
  vi.stubEnv("GETNET_UAT_SERIAL", "TEST123");
  const token = signCheckout(startCheckout(now), user);
  const values = [
    { token: "demo" },
    [{ idTerminal: "80005000", idSucursal: 12983, serialNumber: "TEST123" }],
    { response: { functionCode: 106, responseCode: 0, connected: true } },
  ];
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ code: 1, errorCode: 0, status: "OK", data: values.shift() }),
  );
  vi.stubGlobal("fetch", request);
  expect(await checkTerminal(user, token, new Date(now.getTime() + 86400000))).toBeNull();
  expect(await checkTerminal(user, token, now)).toBe("connected");
  expect(request.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
    "/api/postxs/auth",
    "/api/posdata",
    "/api/postxs/poll",
  ]);
  request.mockRejectedValueOnce(new Error("sin red"));
  expect(await checkTerminal(user, token, now)).toBe("unavailable");
});
