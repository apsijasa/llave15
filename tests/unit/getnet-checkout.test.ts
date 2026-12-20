import { afterEach, expect, it, vi } from "vitest";
import { getSmartPosMode } from "../../src/lib/env.ts";
import {
  checkoutInput,
  readCheckout,
  runCheckout,
  signCheckout,
  startCheckout,
} from "../../src/server/getnet/checkout.ts";

const user = { id: "staff", branchId: "00000000-0000-4000-8000-000000000001" };
const now = new Date("2026-12-16T17:00:00Z");
afterEach(() => vi.unstubAllGlobals());
it.each(["approved", "declined", "pending", "offline"] as const)(
  "simula %s sin red",
  async (scenario) => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    const token = signCheckout(startCheckout(now), user);
    const result = await runCheckout(user, { token, action: "send", amount: 5200, scenario }, now);
    expect(result).toMatchObject({ status: scenario, amount: 5200 });
    if (!result) throw new Error();
    const signed = signCheckout(result, user);
    expect(
      await runCheckout(user, { token: signed, action: "send", amount: 5200 }, now),
    ).toBeNull();
    const lookup = await runCheckout(user, { token: signed, action: "lookup" }, now);
    if (scenario === "pending")
      expect(lookup).toMatchObject({ status: "approved", amount: 5200, ticket: result.ticket });
    else expect(lookup).toBeNull();
    expect(request).not.toHaveBeenCalled();
  },
);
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
