/** Ficha de la orden, pantalla del programa y barra de tiempos (HTML sobre la escena). */
import {
  BIKE_FINDING,
  BIKE_IDS,
  type BikeId,
  type FactoryContent,
  STATION_IDS,
  stationMinutes,
} from "../../../lib/factory-content.ts";
import { type BikeState, bikeState } from "./timeline.ts";

export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function el(root: ParentNode, name: string): HTMLElement {
  return root.querySelector(`[data-f="${name}"]`) as HTMLElement;
}

function set(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function elapsed(bike: BikeId, state: BikeState): number {
  const index = STATION_IDS.indexOf(state.station);
  const done = STATION_IDS.slice(0, index).reduce((sum, id) => sum + stationMinutes(id, bike), 0);
  return done + Math.round(stationMinutes(state.station, bike) * state.progress);
}

function alertFor(content: FactoryContent, bike: BikeId, state: BikeState): [string, string] {
  const finding = content.findings[BIKE_FINDING[bike]];
  const { station, progress } = state;
  if (station === "diagnostico" && progress > 0.45) return [finding.alert, "bad"];
  if (station === "aprobacion")
    return progress > 0.82 ? [finding.approved, "good"] : [finding.alert, "bad"];
  if (station === "reparacion") return [finding.work, "good"];
  return ["", ""];
}

function updateCard(
  root: HTMLElement,
  content: FactoryContent,
  bike: BikeId,
  state: BikeState,
): void {
  const info = content.bikes[bike];
  const station = content.stations[state.station];
  set(el(root, "order"), state.station === "reserva" ? info.name : `${info.order} · ${info.name}`);
  set(el(root, "service"), info.service);
  set(el(root, "text"), station.text);
  set(el(root, "clock"), formatMinutes(elapsed(bike, state)));
  set(el(root, "total"), info.total);
  const status = el(root, "status");
  set(status, station.status);
  status.className = `status status--${station.tone}`;
  const [text, tone] = alertFor(content, bike, state);
  const alert = el(root, "alert");
  set(alert, text);
  alert.dataset.tone = tone;
  alert.hidden = !text;
}

function updateTimes(root: HTMLElement, bike: BikeId, state: BikeState): void {
  for (const id of STATION_IDS) {
    const button = root.querySelector(`[data-station="${id}"]`) as HTMLElement;
    button.setAttribute("aria-current", String(id === state.station));
    const minutes = stationMinutes(id, bike);
    if (minutes) set(el(button, "minutes"), formatMinutes(minutes));
    button.style.setProperty("--share", String(minutes / 180));
  }
}

export function updateHud(
  root: HTMLElement,
  content: FactoryContent,
  bike: BikeId,
  seconds: number,
): void {
  const state = bikeState(bike, seconds);
  updateCard(root, content, bike, state);
  updateTimes(root, bike, state);
  const waiting = BIKE_IDS.filter((id) => {
    const other = bikeState(id, seconds);
    return other.visible && other.station === "aprobacion" && !other.moving;
  }).length;
  set(el(root, "waiting"), String(waiting));
  set(el(root, "waiting-text"), waiting === 1 ? content.waitingOne : content.waiting);
  const image = el(root, "screen") as HTMLImageElement;
  const source = `${root.dataset.assets ?? "/brand/factory/"}${content.stations[state.station].screen}.webp`;
  if (image.getAttribute("src") !== source) image.setAttribute("src", source);
}
