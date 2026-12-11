import { describe, expect, it } from "vitest";
import {
  cleanSupplierCode,
  formatGeneratedSku,
  nextSequence,
} from "../../src/server/taller/purchase-import-sku.ts";

describe("SKU automático de la factura", () => {
  it("limpia el código del proveedor", () => {
    expect(cleanSupplierCode(" ab 12 ")).toBe("AB12");
    expect(cleanSupplierCode("  ")).toBeNull();
    expect(cleanSupplierCode(null)).toBeNull();
  });
  it("genera REP con seis dígitos", () => {
    expect(formatGeneratedSku(42)).toBe("REP-000042");
  });
  it("sigue el correlativo más alto", () => {
    expect(nextSequence([])).toBe(1);
    expect(nextSequence(["REP-000041", "rep-000007", "REP-ABC", "X-9"])).toBe(42);
  });
});
