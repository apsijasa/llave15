/** Piezas básicas de Three.js que comparten las bicicletas y la planta. */
import {
  BoxGeometry,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  TorusGeometry,
  Vector3,
} from "three";

export type Point = [number, number, number];

export function paint(color: string, roughness = 0.55, metalness = 0.15): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness, metalness });
}

export function shadowed<T extends Mesh>(mesh: T): T {
  mesh.castShadow = true;
  return mesh;
}

const UP = new Vector3(0, 1, 0);

/** Un tubo recto entre dos puntos. */
export function tube(from: Point, to: Point, radius: number, material: MeshStandardMaterial): Mesh {
  const start = new Vector3(...from);
  const direction = new Vector3(...to).sub(start);
  const mesh = new Mesh(new CylinderGeometry(radius, radius, direction.length(), 10), material);
  mesh.position.copy(start).addScaledVector(direction, 0.5);
  mesh.quaternion.copy(new Quaternion().setFromUnitVectors(UP, direction.normalize()));
  return shadowed(mesh);
}

export function box(size: Point, at: Point, material: MeshStandardMaterial): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...at);
  return shadowed(mesh);
}

export function disc(radius: number, depth: number, material: MeshStandardMaterial): Mesh {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, depth, 28), material);
  mesh.rotation.x = Math.PI / 2;
  return shadowed(mesh);
}

export function ring(radius: number, thickness: number, material: MeshStandardMaterial): Mesh {
  return shadowed(new Mesh(new TorusGeometry(radius, thickness, 10, 48), material));
}
