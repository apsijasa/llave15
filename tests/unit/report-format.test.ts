import { describe, expect, it } from "vitest";
import {
  bikeFacts,
  checksLabel,
  formatReportClp,
  formatReportDate,
  formatReportDateTime,
  itemsLabel,
  splitRecommendations,
} from "../../src/lib/report-format.ts";

describe("fechas del informe", () => {
  it("muestra fecha y hora en Santiago sin segundos ni a. m.", () => {
    expect(formatReportDateTime("2026-12-05T14:44:09Z")).toBe("5 dic 2026, 11:44");
    expect(formatReportDateTime("2026-07-01T03:05:00Z")).toBe("30 jun 2026, 23:05");
  });

  it("muestra la fecha sola con el mes abreviado", () => {
    expect(formatReportDate("2027-03-05")).toBe("5 mar 2027");
    expect(formatReportDate("2027-09-12")).toBe("12 sep 2027");
  });
});

describe("textos del informe", () => {
  it("formatea montos con separador de miles", () => {
    expect(formatReportClp(153656)).toBe("$153.656");
    expect(formatReportClp(0)).toBe("$0");
    expect(formatReportClp(999.6)).toBe("$1.000");
  });

  it("separa las recomendaciones por línea y descarta las vacías", () => {
    expect(splitRecommendations("  Lubricar\r\n\n  Revisar frenos \n")).toEqual([
      "Lubricar",
      "Revisar frenos",
    ]);
    expect(splitRecommendations("   ")).toEqual([]);
  });

  it("cuenta ítems y puntos por revisar", () => {
    expect(itemsLabel(1)).toBe("1 ítem");
    expect(itemsLabel(3)).toBe("3 ítems");
    expect(checksLabel(2)).toBe("2 por revisar");
  });
});

describe("datos de la bicicleta", () => {
  const empty = {
    year: null,
    type: "mtb",
    size: null,
    color: null,
    serialNumber: null,
    kmNoted: null,
  };

  it("resume los campos vacíos en una lista", () => {
    expect(bikeFacts(empty)).toEqual({
      filled: [{ label: "Tipo", value: "MTB" }],
      missing: ["año", "talla", "color", "número de serie", "kilometraje"],
    });
  });

  it("muestra solo los campos con valor", () => {
    expect(
      bikeFacts({
        year: 2022,
        type: "otro",
        size: "M",
        color: "Rojo",
        serialNumber: "WTU123",
        kmNoted: 0,
      }),
    ).toEqual({
      filled: [
        { label: "Tipo", value: "otro" },
        { label: "Año", value: "2022" },
        { label: "Talla", value: "M" },
        { label: "Color", value: "Rojo" },
        { label: "Número de serie", value: "WTU123" },
        { label: "Kilometraje", value: "0 km" },
      ],
      missing: [],
    });
  });
});
