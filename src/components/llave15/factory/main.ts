/** Monta la escena 3D sobre la sección y la anima. Se carga solo cuando la sección se acerca. */
import {
  AmbientLight,
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  BIKE_FINDING,
  BIKE_IDS,
  type BikeId,
  factoryContent,
  STATION_IDS,
  type StationId,
} from "../../../lib/factory-content.ts";
import { type Bike, FRONT_X, makeBike, markWear, REAR_X } from "./bike.ts";
import { updateHud } from "./hud.ts";
import { bikeState, CYCLE, timeAt } from "./timeline.ts";
import { BAY_Z, makeWorld, stationX, type World } from "./world.ts";

type State = { seconds: number; bike: BikeId; playing: boolean; overview: boolean };

function makeScene(): Scene {
  const scene = new Scene();
  const sun = new DirectionalLight("#fff4e6", 2.2);
  sun.position.set(6, 12, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 1024);
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 10, bottom: -10 });
  scene.add(sun, new AmbientLight("#dfe6f0", 1.5));
  return scene;
}

/** Cuánto se aparta hacia la bahía de espera: 1 dentro de la aprobación. */
function bayOffset(position: number): number {
  return Math.max(0, 1 - Math.abs(position - STATION_IDS.indexOf("aprobacion")));
}

function place(bikes: Record<BikeId, Bike>, state: State): void {
  for (const [index, id] of BIKE_IDS.entries()) {
    const bike = bikes[id];
    const now = bikeState(id, state.seconds);
    bike.group.visible = now.visible;
    const bay = bayOffset(now.position);
    const lane = (index - 1) * 0.75;
    bike.group.position.set(stationX(now.position) + bay * lane * 0.9, 0, bay * (BAY_Z + lane));
    bike.group.scale.setScalar(
      now.station === "reserva" ? Math.min(1, 0.2 + now.progress * 1.6) : 1,
    );
    const repairing = now.station === "reparacion" && !now.moving;
    const lift = repairing ? Math.sin(Math.PI * now.progress) : 0;
    bike.wheels.forEach((wheel, side) => {
      wheel.position.x = (side ? FRONT_X : REAR_X) + (side ? 0.55 : -0.55) * lift;
      wheel.position.z = 0.5 * lift;
      wheel.rotation.z = now.moving ? -state.seconds * 5 : repairing ? -state.seconds * 2 : 0;
    });
    bike.group.position.y = lift * 0.35;
    const found = STATION_IDS.indexOf(now.station) >= STATION_IDS.indexOf("diagnostico");
    const fixed =
      now.station === "reparacion" ? now.progress > 0.6 : STATION_IDS.indexOf(now.station) > 4;
    const early = now.station === "diagnostico" && now.progress < 0.45;
    markWear(bike, BIKE_FINDING[id], found && !fixed && !early);
  }
}

function light(world: World, state: State): void {
  const current = bikeState(state.bike, state.seconds).station;
  for (const id of STATION_IDS) {
    const alarm = id === "aprobacion" ? "#ff774f" : "#2f9e68";
    world.lamps[id].color.set(id === current ? alarm : "#8b939e");
    world.lamps[id].emissive.set(id === current ? alarm : "#000000");
  }
  world.slats.forEach((slat, index) => {
    const length = world.slats.length * 0.6;
    slat.position.x = ((index * 0.6 + state.seconds * 0.8) % length) - length / 2;
  });
}

/** La cámara sigue a la bici elegida o muestra la línea entera. */
function aim(camera: PerspectiveCamera, look: Vector3, state: State, blend: number): void {
  const now = bikeState(state.bike, state.seconds);
  const x = now.visible ? stationX(now.position) : stationX(0);
  const wide = Math.max(1, 1.5 / camera.aspect);
  const target = state.overview
    ? new Vector3(0, 0.6, -1)
    : new Vector3(x, 1.35, bayOffset(now.position) * BAY_Z * 0.7);
  const distance = state.overview ? 27 / Math.min(camera.aspect, 2.2) + 8 : 7.2 * wide;
  const from = new Vector3(state.overview ? 0 : 1.8, distance * 0.38, distance * 0.9).add(target);
  camera.position.lerp(from, blend);
  look.lerp(target, blend);
  camera.lookAt(look);
}

function bindControls(root: HTMLElement, state: State, redraw: () => void): void {
  root.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    if (!button) return;
    const { action, bike, station } = button.dataset;
    if (action === "play") state.playing = !state.playing;
    if (action === "view") state.overview = !state.overview;
    if (bike) {
      state.bike = bike as BikeId;
      state.seconds = timeAt(state.bike, "reserva", 0.6);
    }
    if (station) state.seconds = timeAt(state.bike, station as StationId, 0.5);
    syncControls(root, state);
    redraw();
  });
}

function syncControls(root: HTMLElement, state: State): void {
  const play = root.querySelector('[data-action="play"]') as HTMLElement;
  play.textContent = (state.playing ? play.dataset.pause : play.dataset.play) ?? "";
  const view = root.querySelector('[data-action="view"]') as HTMLElement;
  view.textContent = (state.overview ? view.dataset.follow : view.dataset.overview) ?? "";
  for (const button of root.querySelectorAll<HTMLElement>("[data-bike]"))
    button.setAttribute("aria-pressed", String(button.dataset.bike === state.bike));
}

export function mountFactory(root: HTMLElement): void {
  const content = factoryContent(root.dataset.lang === "en" ? "en" : "es");
  const stage = root.querySelector('[data-f="stage"]') as HTMLElement;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.domElement.setAttribute("aria-hidden", "true");
  stage.append(renderer.domElement);
  const scene = makeScene();
  const camera = new PerspectiveCamera(36, 1, 0.1, 200);
  const look = new Vector3();
  const names = Object.fromEntries(STATION_IDS.map((id) => [id, content.stations[id].name]));
  const world = makeWorld(names as Record<StationId, string>);
  const bikes = { ruta: makeBike("ruta"), mtb: makeBike("mtb"), gravel: makeBike("gravel") };
  scene.add(world.group, ...BIKE_IDS.map((id) => bikes[id].group));
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const state: State = {
    seconds: timeAt("ruta", "diagnostico", 0.7),
    bike: "ruta",
    playing: !still,
    overview: false,
  };
  if (!still) state.seconds = timeAt("ruta", "reserva", 0.5);

  const draw = (blend: number) => {
    place(bikes, state);
    light(world, state);
    aim(camera, look, state, blend);
    updateHud(root, content, state.bike, state.seconds);
    renderer.render(scene, camera);
  };
  const resize = () => {
    const { clientWidth, clientHeight } = stage;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / Math.max(clientHeight, 1);
    camera.updateProjectionMatrix();
    draw(1);
  };
  let visible = true;
  let last = performance.now();
  const frame = (now: number) => {
    const delta = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (visible && state.playing) {
      state.seconds = (state.seconds + delta) % CYCLE;
      draw(1 - Math.exp(-delta * 4));
    }
    requestAnimationFrame(frame);
  };
  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting);
  }).observe(stage);
  bindControls(root, state, () => draw(1));
  syncControls(root, state);
  root.classList.add("f-ready");
  resize();
  requestAnimationFrame(frame);
}
