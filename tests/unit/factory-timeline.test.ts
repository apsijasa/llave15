import { describe, expect, it } from "vitest";
import { bikeState, CYCLE, timeAt } from "../../src/components/llave15/factory/timeline.ts";
import { BIKE_IDS, factoryContent, STATION_IDS } from "../../src/lib/factory-content.ts";

describe("línea de la animación", () => {
  it("lleva cada bicicleta por todas las estaciones en orden", () => {
    for (const bike of BIKE_IDS)
      for (const station of STATION_IDS)
        expect(bikeState(bike, timeAt(bike, station, 0.5))).toMatchObject({
          station,
          visible: true,
        });
  });

  it("acumula bicicletas en la aprobación, el cuello de botella", () => {
    let most = 0;
    for (let second = 0; second < CYCLE; second += 0.2) {
      const waiting = BIKE_IDS.map((bike) => bikeState(bike, second)).filter(
        (state) => state.visible && !state.moving && state.station === "aprobacion",
      );
      most = Math.max(most, waiting.length);
    }
    expect(most).toBeGreaterThan(1);
  });

  it("tiene los dos idiomas con las mismas claves", () => {
    const keys = (value: object): string[] =>
      Object.entries(value).flatMap(([key, child]) =>
        typeof child === "object" ? [key, ...keys(child)] : [key],
      );
    expect(keys(factoryContent("en"))).toEqual(keys(factoryContent("es")));
  });
});
