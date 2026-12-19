import { describe, expect, it } from "vitest";
import { serverTimingValue } from "../../src/lib/request-timing.ts";

describe("serverTimingValue", () => {
  it("informa el total", () => {
    expect(serverTimingValue(12.34, false)).toBe("total;dur=12.3");
  });
  it("marca la primera petición de la instancia", () => {
    expect(serverTimingValue(900, true)).toContain("coldstart");
  });
});
