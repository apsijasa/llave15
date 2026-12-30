/** Bicicletas dibujadas por código: ruta, MTB y gravel. Miran hacia +x. */
import { Group, type MeshStandardMaterial } from "three";
import type { BikeId, Part } from "../../../lib/factory-content.ts";
import { box, disc, paint, type Point, ring, tube } from "./kit.ts";

export const REAR_X = -0.96;
export const FRONT_X = 1.04;

type Shape = {
  color: string;
  wheel: number;
  tire: number;
  wall?: string;
  stripe?: string;
  dropBar: boolean;
  /** Color de la horquilla; la de suspensión lleva barras gruesas. */
  forkColor: string;
  suspension?: boolean;
  /** Franja de color en la horquilla. */
  accent?: string;
  /** Altura donde las vainas superiores llegan al tubo del asiento. */
  stay: number;
  cassette: number;
  rim: number;
  bag?: boolean;
  bottles: number;
  post: string;
};

const SHAPES: Record<BikeId, Shape> = {
  ruta: {
    color: "#d9481f",
    wheel: 0.6,
    tire: 0.026,
    dropBar: true,
    forkColor: "#d9481f",
    stay: 1.2,
    cassette: 0.11,
    rim: 0.028,
    bottles: 2,
    post: "#171c22",
  },
  mtb: {
    color: "#c4c9cf",
    wheel: 0.58,
    tire: 0.052,
    stripe: "#d9b21a",
    dropBar: false,
    forkColor: "#15181c",
    suspension: true,
    stay: 1.02,
    cassette: 0.19,
    rim: 0.022,
    bottles: 1,
    post: "#c99a2e",
  },
  gravel: {
    color: "#6f8f84",
    wheel: 0.6,
    tire: 0.04,
    wall: "#b9844c",
    dropBar: true,
    forkColor: "#6f8f84",
    accent: "#c2487a",
    stay: 1.04,
    cassette: 0.18,
    rim: 0.04,
    bag: true,
    bottles: 2,
    post: "#171c22",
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
const carbon = paint("#22262b", 0.35, 0.35);

function wheel(shape: Shape): Group {
  const group = new Group();
  group.add(ring(shape.wheel, shape.tire, paint("#17191c", 0.9, 0)));
  const inner = shape.wheel - shape.tire;
  if (shape.wall) group.add(ring(inner, 0.024, paint(shape.wall, 0.8, 0)));
  if (shape.stripe) group.add(ring(shape.wheel - 0.012, 0.007, paint(shape.stripe, 0.6, 0)));
  group.add(ring(inner - 0.025 - shape.rim / 2, shape.rim, carbon));
  const reach = inner - 0.03 - shape.rim;
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI;
    const x = Math.cos(angle) * reach;
    const y = Math.sin(angle) * reach;
    group.add(tube([-x, -y, 0], [x, y, 0], 0.004, metal));
  }
  group.add(disc(0.045, 0.16, black));
  return group;
}

function handlebar(shape: Shape, at: Point, group: Group): void {
  const [x, y] = at;
  const width = shape.dropBar ? 0.27 : 0.42;
  group.add(tube([x, y, -width], [x, y, width], 0.022, black));
  for (const side of [-1, 1]) {
    const z = side * width;
    if (!shape.dropBar) {
      group.add(tube([x, y, z - side * 0.12], [x, y, z], 0.034, black));
      continue;
    }
    group.add(tube([x, y, z], [x + 0.15, y - 0.01, z], 0.032, black));
    group.add(tube([x + 0.15, y - 0.01, z], [x + 0.21, y - 0.14, z], 0.032, black));
    group.add(tube([x + 0.21, y - 0.14, z], [x + 0.1, y - 0.23, z], 0.032, black));
    group.add(tube([x + 0.17, y + 0.04, z], [x + 0.21, y - 0.09, z], 0.018, carbon));
  }
}

function drivetrain(shape: Shape, group: Group, chain: MeshStandardMaterial): void {
  const rear: Point = [REAR_X, shape.wheel, 0.09];
  const crank: Point = [-0.15, 0.52, 0.09];
  const front = ring(0.17, 0.014, carbon);
  front.position.set(...crank);
  const axle = disc(0.05, 0.22, black);
  axle.position.set(-0.15, 0.52, 0);
  group.add(front, axle);
  for (let i = 0; i < 4; i += 1) {
    const cog = ring(shape.cassette * (1 - i * 0.2), 0.009, metal);
    cog.position.set(rear[0], rear[1], 0.07 + i * 0.022);
    group.add(cog);
  }
  const low = shape.cassette * 0.6;
  group.add(tube([rear[0], rear[1] + low, 0.11], [crank[0], crank[1] + 0.17, 0.11], 0.014, chain));
  group.add(
    tube(
      [rear[0] + 0.04, rear[1] - low - 0.12, 0.11],
      [crank[0], crank[1] - 0.17, 0.11],
      0.014,
      chain,
    ),
  );
  group.add(
    tube([rear[0], rear[1], 0.13], [rear[0] + 0.04, rear[1] - low - 0.14, 0.13], 0.022, black),
  );
  group.add(tube([-0.15, 0.52, 0.15], [0.02, 0.3, 0.15], 0.024, carbon));
  group.add(tube([-0.15, 0.52, -0.14], [-0.32, 0.74, -0.14], 0.024, carbon));
  group.add(tube([-0.05, 0.3, 0.2], [0.09, 0.3, 0.2], 0.028, black));
  group.add(tube([-0.39, 0.74, -0.2], [-0.25, 0.74, -0.2], 0.028, black));
}

function fork(shape: Shape, group: Group, low: Point, axle: Point): void {
  const legs = paint(shape.forkColor, 0.35, 0.35);
  const middle: Point = [(low[0] + axle[0]) / 2, (low[1] + axle[1]) / 2, 0];
  if (shape.suspension) {
    group.add(tube(low, middle, 0.04, carbon));
    group.add(tube(middle, axle, 0.062, legs));
    return;
  }
  group.add(tube(low, axle, 0.038, legs));
  if (shape.accent)
    group.add(
      tube(
        middle,
        [(middle[0] + low[0]) / 2, (middle[1] + low[1]) / 2, 0],
        0.044,
        paint(shape.accent),
      ),
    );
}

function frame(shape: Shape, group: Group): void {
  const color = paint(shape.color, 0.3, 0.45);
  const rear: Point = [REAR_X, shape.wheel, 0];
  const crank: Point = [-0.15, 0.52, 0];
  const seat: Point = [-0.42, 1.38, 0];
  const headTop: Point = [0.6, 1.36, 0];
  const headLow: Point = [0.68, 1.12, 0];
  const share = (shape.stay - crank[1]) / (seat[1] - crank[1]);
  const join: Point = [crank[0] + (seat[0] - crank[0]) * share, shape.stay, 0];
  const lines: [Point, Point, number][] = [
    [crank, seat, 0.042],
    [seat, headTop, 0.038],
    [crank, headLow, 0.062],
    [headTop, headLow, 0.06],
  ];
  for (const [a, b, radius] of lines) group.add(tube(a, b, radius, color));
  // Vainas a ambos lados de la rueda, para que no la atraviesen.
  for (const z of [-0.09, 0.09]) {
    const axle: Point = [REAR_X, shape.wheel, z];
    group.add(tube(crank, axle, 0.024, color), tube(join, axle, 0.02, color));
  }
  fork(shape, group, headLow, [FRONT_X, shape.wheel, 0]);
  group.add(tube(seat, [-0.47, 1.6, 0], 0.024, paint(shape.post, 0.3, 0.7)));
  group.add(tube([-0.62, 1.62, 0], [-0.44, 1.62, 0], 0.045, black));
  group.add(tube([-0.45, 1.62, 0], [-0.3, 1.615, 0], 0.025, black));
  group.add(tube(headTop, [0.69, 1.48, 0], 0.03, black));
  handlebar(shape, [0.69, 1.49, 0], group);
}

/** Bolso, caramagiolas y amortiguador: lo que distingue a cada una. */
function extras(shape: Shape, group: Group): void {
  if (shape.bag) group.add(box([0.36, 0.13, 0.09], [0.36, 1.43, 0], black));
  const bottle = paint("#f4f4f2", 0.6, 0);
  const cap = paint("#c4302b", 0.6, 0);
  const spots: [Point, Point][] = [
    [
      [0.06, 0.74, 0],
      [0.27, 0.88, 0],
    ],
    [
      [-0.21, 0.74, 0],
      [-0.27, 0.93, 0],
    ],
  ];
  for (const [from, to] of spots.slice(0, shape.bottles)) {
    const shift = from[0] > 0 ? -0.06 : 0.09;
    const a: Point = [from[0] + shift, from[1] + 0.06, 0];
    const b: Point = [to[0] + shift, to[1] + 0.06, 0];
    group.add(
      tube(a, b, 0.052, bottle),
      tube(b, [b[0] + (b[0] - a[0]) * 0.18, b[1] + (b[1] - a[1]) * 0.18, 0], 0.03, cap),
    );
  }
  if (!shape.suspension) return;
  group.add(tube([-0.29, 0.98, 0], [0.06, 1.17, 0], 0.03, metal));
  group.add(tube([-0.29, 0.98, 0], [-0.13, 1.07, 0], 0.055, black));
  group.add(tube([0.06, 1.17, 0], [0.13, 1.35, 0], 0.025, paint(shape.color, 0.3, 0.45)));
}

export function makeBike(id: BikeId): Bike {
  const shape = SHAPES[id];
  const group = new Group();
  const chain = paint("#5b6370", 0.4, 0.7);
  const pads = paint("#8b939e", 0.35, 0.8);
  frame(shape, group);
  extras(shape, group);
  drivetrain(shape, group, chain);
  const wheels = [REAR_X, FRONT_X].map((x) => {
    const item = wheel(shape);
    item.position.set(x, shape.wheel, 0);
    const rotor = ring(0.11, 0.02, pads);
    rotor.position.z = -0.09;
    item.add(rotor);
    group.add(item);
    return item;
  });
  return { group, wheels, chain, pads };
}

export function markWear(bike: Bike, part: Part, worn: boolean): void {
  const material = part === "chain" ? bike.chain : bike.pads;
  material.color.set(worn ? "#ff3b1f" : part === "chain" ? "#5b6370" : "#8b939e");
  material.emissive.set(worn ? "#b81e00" : "#000000");
}
