/** La planta: piso, cinta y un puesto por estación. */
import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  PlaneGeometry,
} from "three";
import { STATION_IDS, type StationId } from "../../../lib/factory-content.ts";
import { box, disc, paint, ring, tube } from "./kit.ts";

export const SPACING = 4.4;
export const stationX = (position: number) => (position - (STATION_IDS.length - 1) / 2) * SPACING;
/** La bahía de espera queda detrás de la línea. */
export const BAY_Z = -2.6;

export type World = { group: Group; slats: Mesh[]; lamps: Record<StationId, MeshStandardMaterial> };

const steel = paint("#59616c", 0.5, 0.6);
const dark = paint("#222932", 0.7, 0.2);
const light = paint("#e8e6e1", 0.8, 0);
const orange = paint("#ff774f", 0.5, 0.1);

function sign(text: string): Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  context.fillStyle = "#171c22";
  context.fillRect(0, 0, 512, 112);
  context.fillStyle = "#ffffff";
  context.font = "600 46px 'Inter Variable', Arial, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, 256, 58, 480);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = "srgb";
  return new Mesh(new PlaneGeometry(2.5, 0.55), new MeshBasicMaterial({ map: texture }));
}

function screen(group: Group, width: number, height: number): void {
  group.add(tube([-1.5, 0, -1], [-1.5, 1.3, -1], 0.06, steel));
  group.add(box([width, height, 0.08], [-1.5, 1.3 + height / 2, -1], dark));
  group.add(box([width - 0.12, height - 0.14, 0.02], [-1.5, 1.3 + height / 2, -0.95], light));
}

const PROPS: Record<StationId, (group: Group) => void> = {
  reserva: (group) => screen(group, 0.5, 0.9),
  recepcion: (group) => screen(group, 1.1, 0.75),
  diagnostico: (group) => {
    screen(group, 0.9, 0.9);
    const dial = ring(0.3, 0.05, orange);
    dial.position.set(-1.5, 1.76, -0.9);
    group.add(dial, tube([-1.5, 1.76, -0.9], [-1.3, 1.95, -0.9], 0.03, dark));
  },
  aprobacion: (group) => {
    group.add(box([3.4, 0.05, 2.2], [0, 0.03, BAY_Z], paint("#fff2d9", 0.9, 0)));
    for (const x of [-1.8, 1.8])
      group.add(tube([x, 0, BAY_Z - 1.2], [x, 1.1, BAY_Z - 1.2], 0.06, orange));
    group.add(tube([-1.8, 1.05, BAY_Z - 1.2], [1.8, 1.05, BAY_Z - 1.2], 0.05, orange));
  },
  reparacion: (group) => {
    group.add(box([1.3, 0.1, 0.55], [-1.2, 0.85, -1], dark));
    for (const x of [-1.75, -0.65]) group.add(tube([x, 0, -1], [x, 0.85, -1], 0.05, steel));
    for (let i = 0; i < 3; i += 1)
      group.add(tube([-1.6 + i * 0.35, 0.95, -1.1], [-1.45 + i * 0.35, 0.95, -0.8], 0.035, orange));
  },
  control: (group) => {
    for (const x of [-1.6, 1.6]) group.add(tube([x, 0, -0.9], [x, 2.2, -0.9], 0.07, steel));
    group.add(tube([-1.6, 2.2, -0.9], [1.6, 2.2, -0.9], 0.07, steel));
  },
  entrega: (group) => {
    group.add(box([0.9, 1, 0.6], [1.5, 0.5, -1], dark));
    const coin = disc(0.22, 0.06, orange);
    coin.rotation.x = 0;
    coin.position.set(1.5, 1.04, -1);
    group.add(coin);
  },
};

export function makeWorld(names: Record<StationId, string>): World {
  const group = new Group();
  const lamps = {} as World["lamps"];
  const length = SPACING * STATION_IDS.length;
  const floor = box([length + 8, 0.2, 11], [0, -0.22, -0.8], paint("#dedbd4", 0.95, 0));
  floor.receiveShadow = true;
  const belt = box([length, 0.1, 1.5], [0, -0.07, 0], dark);
  belt.receiveShadow = true;
  group.add(floor, belt);
  const slats = Array.from({ length: Math.floor(length / 0.6) }, () =>
    box([0.07, 0.02, 1.4], [0, -0.01, 0], steel),
  );
  group.add(...slats);
  STATION_IDS.forEach((id, index) => {
    const station = new Group();
    station.position.x = stationX(index);
    lamps[id] = paint("#8b939e", 0.4, 0.2);
    station.add(box([3.2, 0.06, 0.16], [0, 0.01, 0.95], lamps[id]));
    const label = sign(`${index + 1}. ${names[id]}`);
    label.position.set(0, 2.45, id === "aprobacion" ? BAY_Z - 1.2 : -1.1);
    station.add(label);
    PROPS[id](station);
    group.add(station);
  });
  return { group, slats, lamps };
}
