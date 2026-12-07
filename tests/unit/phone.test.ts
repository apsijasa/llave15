import { describe, expect, it } from "vitest";
import { formatMobile, normalizeMobile } from "../../src/lib/phone.ts";
import { normalizePhone } from "../../src/server/api/handlers.ts";

describe("normalizeMobile", () => {
  it.each([
    "+56912345678",
    "56912345678",
    "912345678",
    "9 1234 5678",
    "+56 9 1234 5678",
    "12345678",
    "+56212345678",
    "",
    "abc",
    "8 1234 5678",
  ])("coincide con normalizePhone del servidor: %s", (raw) => {
    expect(normalizeMobile(raw)).toBe(normalizePhone(raw));
  });

  it("formatea para mostrar", () => {
    expect(formatMobile("+56912345678")).toBe("+56 9 1234 5678");
    expect(formatMobile("+12025550100")).toBe("+12025550100");
  });
});
