/** Bicicletas dibujadas por código: ruta, MTB y gravel. Miran hacia +x. */
import { Group, type MeshStandardMaterial } from "three";
import type { BikeId, Part } from "../../../lib/factory-content.ts";
import { disc, paint, type Point, ring, tube } from "./kit.ts";

type Shape = {
  color: string;
  wheel: number;
  tire: number;
  tireColor: string;
  wall?: string;
  dropBar: boolean;
  fork: number;
};

const SHAPES: Record<BikeId, Shape> = {
  ruta: {
    color: "#d9481f",
    wheel: 0.66,
    tire: 0.035,
    tireColor: "#15181c",
    dropBar: true,
    fork: 0.035,
  },
  mtb: {
    color: "#1f6f54",
    wheel: 0.63,
    tire: 0.078,
    tireColor: "#15181c",
    dropBar: false,
    fork: 0.07,
  },
  gravel: {
    color: "#2b5fa8",
    wheel: 0.65,
    tire: 0.065,
    tireColor: "#1d1f22",
    wall: "#b98a55",
    dropBar: true,
    fork: 0.045,
  },
};

export type Bike = {
  group: Group;
  wheels: Group[];
  chain: MeshStandardMaterial;
  pads: MeshStandardMaterial;
};

const metal = paint("#9aa3ad", 0.35, 0.8);
const black = paint("#171c22", 0.7, 0.1);

function wheel(shape: Shape): Group {
  const group = new Group();
  group.add(ring(shape.wheel, shape.tire, paint(shape.tireColor, 0.9, 0)));
  if (shape.wall) group.add(ring(shape.wheel - shape.tire, 0.022, paint(shape.wall, 0.8, 0)));
  group.add(ring(shape.wheel - shape.tire - 0.025, 0.018, metal));
  const reach = shape.wheel - shape.tire;
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI;
    const x = Math.cos(angle) * reach;
    const y = Math.sin(angle) * reach;
    group.add(tube([-x, -y, 0], [x, y, 0], 0.006, metal));
  }
  group.add(disc(0.05, 0.16, black));
  return group;
}

function handlebar(shape: Shape, at: Point, group: Group): void {
  const [x, y] = at;
  group.add(tube([x, y, -0.27], [x, y, 0.27], 0.025, black));
  if (!shape.dropBar) return;
  for (const z of [-0.27, 0.27]) {
    group.add(tube([x, y, z], [x + 0.16, y - 0.02, z], 0.025, black));
    group.add(tube([x + 0.16, y - 0.02, z], [x + 0.19, y - 0.18, z], 0.025, black));
    group.add(tube([x + 0.19, y - 0.18, z], [x + 0.04, y - 0.22, z], 0.025, black));
  }
}

function drivetrain(shape: Shape, group: Group, chain: MeshStandardMaterial): void {
  const rear: Point = [-0.9, shape.wheel, 0.09];
  const crank: Point = [-0.15, 0.52, 0.09];
  const front = ring(0.17, 0.018, metal);
  front.position.set(...crank);
  const back = ring(0.08, 0.02, metal);
  back.position.set(...rear);
  group.add(front, back);
  group.add(
    tube([rear[0], rear[1] + 0.085, 0.09], [crank[0], crank[1] + 0.175, 0.09], 0.016, chain),
  );
  group.add(
    tube([rear[0], rear[1] - 0.085, 0.09], [crank[0], crank[1] - 0.175, 0.09], 0.016, chain),
  );
  group.add(tube([-0.15, 0.52, 0.14], [0.02, 0.3, 0.14], 0.022, black));
  group.add(tube([-0.15, 0.52, -0.14], [-0.32, 0.74, -0.14], 0.022, black));
  group.add(tube([-0.05, 0.3, 0.2], [0.09, 0.3, 0.2], 0.028, black));
  group.add(tube([-0.39, 0.74, -0.2], [-0.25, 0.74, -0.2], 0.028, black));
}

function frame(shape: Shape, group: Group): void {
  const color = paint(shape.color, 0.35, 0.35);
  const rear: Point = [-0.9, shape.wheel, 0];
  const crank: Point = [-0.15, 0.52, 0];
  const seat: Point = [-0.42, 1.38, 0];
  const headTop: Point = [0.6, 1.36, 0];
  const headLow: Point = [0.68, 1.12, 0];
  const front: Point = [0.93, shape.wheel, 0];
  const lines: [Point, Point, number][] = [
    [crank, seat, 0.045],
    [seat, headTop, 0.04],
    [crank, headLow, 0.055],
    [headTop, headLow, 0.055],
    [crank, rear, 0.028],
    [seat, rear, 0.028],
  ];
  for (const [a, b, radius] of lines) group.add(tube(a, b, radius, color));
  group.add(tube(headLow, front, shape.fork, shape.fork > 0.05 ? black : color));
  group.add(tube(seat, [-0.47, 1.56, 0], 0.025, metal));
  group.add(tube([-0.62, 1.58, 0], [-0.33, 1.58, 0], 0.04, black));
  group.add(tube(headTop, [0.66, 1.49, 0], 0.03, black));
  handlebar(shape, [0.68, 1.5, 0], group);
}

export function makeBike(id: BikeId): Bike {
  const shape = SHAPES[id];
  const group = new Group();
  const chain = paint("#5b6370", 0.4, 0.7);
  const pads = paint("#5b6370", 0.4, 0.7);
  frame(shape, group);
  drivetrain(shape, group, chain);
  const wheels = [-0.9, 0.93].map((x) => {
    const item = wheel(shape);
    item.position.set(x, shape.wheel, 0);
    const rotor = disc(0.13, 0.02, pads);
    rotor.position.z = -0.1;
    item.add(rotor);
    group.add(item);
    return item;
  });
  return { group, wheels, chain, pads };
}

export function markWear(bike: Bike, part: Part, worn: boolean): void {
  const material = part === "chain" ? bike.chain : bike.pads;
  material.color.set(worn ? "#ff3b1f" : "#5b6370");
  material.emissive.set(worn ? "#b81e00" : "#000000");
}
