/** Línea de tiempo de la animación: función pura de los segundos transcurridos. */
import {
  BIKE_IDS,
  type BikeId,
  STATION_IDS,
  type StationId,
} from "../../../lib/factory-content.ts";

/** Segundos en pantalla de cada estación. La aprobación dura más: es la espera de una hora. */
export const DWELL: Record<StationId, number> = {
  reserva: 2.6,
  recepcion: 3.4,
  diagnostico: 4.4,
  aprobacion: 9,
  reparacion: 4.4,
  control: 3,
  entrega: 3.4,
};
export const TRAVEL = 1.2;
export const STAGGER = 5.6;

export const STARTS: Record<StationId, number> = (() => {
  const starts = {} as Record<StationId, number>;
  let time = 0;
  for (const id of STATION_IDS) {
    starts[id] = time;
    time += DWELL[id] + TRAVEL;
  }
  return starts;
})();

const ROUTE = STARTS.entrega + DWELL.entrega + TRAVEL;
export const CYCLE = ROUTE + STAGGER * (BIKE_IDS.length - 1);

export type BikeState = {
  /** Posición en la línea, en índices de estación (con decimales al trasladarse). */
  position: number;
  station: StationId;
  /** Avance 0–1 dentro de la estación; 1 mientras viaja a la siguiente. */
  progress: number;
  moving: boolean;
  visible: boolean;
};

const ease = (value: number) => value * value * (3 - 2 * value);
const wrap = (value: number) => ((value % CYCLE) + CYCLE) % CYCLE;

export function bikeState(bike: BikeId, seconds: number): BikeState {
  const local = wrap(seconds) - BIKE_IDS.indexOf(bike) * STAGGER;
  const hidden = local < 0 || local >= ROUTE;
  const time = Math.min(Math.max(local, 0), ROUTE - 0.001);
  let index = STATION_IDS.length - 1;
  while (index > 0 && time < STARTS[STATION_IDS[index] as StationId]) index -= 1;
  const station = STATION_IDS[index] as StationId;
  const inside = time - STARTS[station];
  const moving = inside > DWELL[station];
  const travelled = moving ? ease((inside - DWELL[station]) / TRAVEL) : 0;
  return {
    position: index + travelled,
    station,
    progress: Math.min(inside / DWELL[station], 1),
    moving,
    visible: !hidden,
  };
}

/** Instante en que la bicicleta está en la estación; `at` es el avance 0–1. */
export function timeAt(bike: BikeId, station: StationId, at = 0.15): number {
  return BIKE_IDS.indexOf(bike) * STAGGER + STARTS[station] + DWELL[station] * at;
}
