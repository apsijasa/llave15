/**
 * Textos y cifras de la animación «línea de producción» de la landing (ES y EN).
 * Órdenes, servicios y precios: taller demo ficticio (`scripts/demo-data.ts`), netos + IVA.
 * Los tiempos con `example: true` no son mediciones: se muestran marcados como ejemplo.
 */
import type { SiteLang } from "./platform-site.ts";

export const STATION_IDS = [
  "reserva",
  "recepcion",
  "diagnostico",
  "aprobacion",
  "reparacion",
  "control",
  "entrega",
] as const;
export type StationId = (typeof STATION_IDS)[number];

export const BIKE_IDS = ["ruta", "mtb", "gravel"] as const;
export type BikeId = (typeof BIKE_IDS)[number];

/** Minutos de cada estación; la reparación depende del servicio de cada bicicleta. */
export const STATION_MINUTES: Record<Exclude<StationId, "reserva" | "reparacion">, number> = {
  recepcion: 10,
  diagnostico: 20,
  aprobacion: 60,
  control: 10,
  entrega: 5,
};
export const EXAMPLE_STATIONS: readonly StationId[] = [
  "recepcion",
  "diagnostico",
  "control",
  "entrega",
];
export const REPAIR_MINUTES: Record<BikeId, number> = { ruta: 120, mtb: 180, gravel: 70 };

export type Part = "chain" | "pads";
export const BIKE_FINDING: Record<BikeId, Part> = { ruta: "chain", mtb: "pads", gravel: "pads" };

export function stationMinutes(station: StationId, bike: BikeId): number {
  if (station === "reserva") return 0;
  return station === "reparacion" ? REPAIR_MINUTES[bike] : STATION_MINUTES[station];
}

type Station = { name: string; status: string; tone: string; text: string; screen: string };

export type FactoryContent = {
  eyebrow: string;
  title: string;
  lead: string;
  canvasLabel: string;
  play: string;
  pause: string;
  follow: string;
  overview: string;
  bikesLabel: string;
  stationsLabel: string;
  screenTitle: string;
  totalLabel: string;
  orderTime: string;
  bottleneck: string;
  waiting: string;
  waitingOne: string;
  example: string;
  online: string;
  noWebgl: string;
  note: string;
  bikes: Record<BikeId, { name: string; order: string; service: string; total: string }>;
  findings: Record<Part, { alert: string; approved: string; work: string }>;
  stations: Record<StationId, Station>;
};

const ES: FactoryContent = {
  eyebrow: "La línea del taller",
  title: "Así pasa una bicicleta por tu taller",
  lead: "Sigue una orden desde la reserva hasta la entrega y mira dónde se detiene.",
  canvasLabel: "Animación 3D de tres bicicletas que recorren las estaciones del taller",
  play: "Reproducir",
  pause: "Pausar",
  follow: "Seguir la bici",
  overview: "Ver toda la línea",
  bikesLabel: "Bicicleta que sigues",
  stationsLabel: "Estaciones y tiempos",
  screenTitle: "Así se ve en Llave 15",
  totalLabel: "Total con IVA",
  orderTime: "Tiempo de esta orden",
  bottleneck: "Cuello de botella",
  waiting: "bicis esperando aprobación",
  waitingOne: "bici esperando aprobación",
  example: "ejemplo",
  online: "en línea",
  noWebgl: "Tu navegador no puede mostrar la animación en 3D. Abajo está el recorrido completo.",
  note: "Órdenes y precios de un taller de demostración, con datos ficticios. La hora de espera por aprobación es lo habitual en el taller; los tiempos marcados con * son de ejemplo y los de reparación son los estimados del catálogo de la demo.",
  bikes: {
    ruta: {
      name: "Ruta",
      order: "OT-00002",
      service: "Servicio básico medio",
      total: "$100.912",
    },
    mtb: { name: "MTB", order: "OT-00001", service: "Servicio full 2", total: "$145.656" },
    gravel: {
      name: "Gravel",
      order: "OT-00003",
      service: "Sangrado de frenos y neumáticos",
      total: "$55.811",
    },
  },
  findings: {
    chain: {
      alert: "La cadena llegó a 0,75 % de desgaste. Hay un trabajo que no estaba en la orden.",
      approved: "El cliente aprobó el cambio desde su teléfono.",
      work: "Cadena nueva (cambio ideal entre 0,5 y 0,75 %, según el desgaste)",
    },
    pads: {
      alert: "Pastillas con 50 % de desgaste. Hay un trabajo que no estaba en la orden.",
      approved: "El cliente aprobó el cambio desde su teléfono.",
      work: "Pastillas nuevas (se cambian al 50 % de desgaste)",
    },
  },
  stations: {
    reserva: {
      name: "Reserva",
      status: "Reserva confirmada",
      tone: "creado",
      text: "El cliente elige día y hora desde su teléfono.",
      screen: "reserva",
    },
    recepcion: {
      name: "Recepción",
      status: "Creado",
      tone: "creado",
      text: "Checklist, fotos y firma en la tablet.",
      screen: "recepcion",
    },
    diagnostico: {
      name: "Diagnóstico",
      status: "Diagnóstico",
      tone: "diagnostico",
      text: "El mecánico mide cadena y pastillas.",
      screen: "orden",
    },
    aprobacion: {
      name: "Aprobación",
      status: "Esperando aprobación",
      tone: "esperando_aprobacion",
      text: "La bici se aparta y nadie avanza en ella hasta que el cliente responde.",
      screen: "aprobacion",
    },
    reparacion: {
      name: "Reparación",
      status: "En progreso",
      tone: "en_progreso",
      text: "Se hace el trabajo y el repuesto entra a la orden.",
      screen: "ordenes",
    },
    control: {
      name: "Control de calidad",
      status: "En progreso",
      tone: "en_progreso",
      text: "Frenos, cambios, ruedas y prueba de rodaje.",
      screen: "control",
    },
    entrega: {
      name: "Entrega",
      status: "Retirada",
      tone: "lista_para_retirar",
      text: "Aviso de retiro, pago y la bici vuelve a rodar.",
      screen: "entrega",
    },
  },
};

const EN: FactoryContent = {
  eyebrow: "The workshop line",
  title: "How a bike moves through your workshop",
  lead: "Follow a work order from booking to pickup and see where it stops.",
  canvasLabel: "3D animation of three bikes moving through the workshop stations",
  play: "Play",
  pause: "Pause",
  follow: "Follow the bike",
  overview: "See the whole line",
  bikesLabel: "Bike you follow",
  stationsLabel: "Stations and times",
  screenTitle: "What it looks like in Llave 15 (in Spanish)",
  totalLabel: "Total incl. VAT",
  orderTime: "Time for this order",
  bottleneck: "Bottleneck",
  waiting: "bikes waiting for approval",
  waitingOne: "bike waiting for approval",
  example: "example",
  online: "online",
  noWebgl: "Your browser can't show the 3D animation. The full route is listed below.",
  note: "Orders and prices come from a demo workshop with made-up data (Chilean pesos). The one-hour wait for approval is what the workshop usually sees; times marked * are examples and repair times are the estimates in the demo catalogue.",
  bikes: {
    ruta: { name: "Road", order: "OT-00002", service: "Standard service", total: "$100.912" },
    mtb: { name: "MTB", order: "OT-00001", service: "Full service 2", total: "$145.656" },
    gravel: {
      name: "Gravel",
      order: "OT-00003",
      service: "Brake bleed and tyres",
      total: "$55.811",
    },
  },
  findings: {
    chain: {
      alert: "The chain reached 0.75% wear. That job wasn't on the work order.",
      approved: "The customer approved it from their phone.",
      work: "New chain (best replaced between 0.5 and 0.75%, depending on wear)",
    },
    pads: {
      alert: "The brake pads are 50% worn. That job wasn't on the work order.",
      approved: "The customer approved it from their phone.",
      work: "New pads (replaced at 50% wear)",
    },
  },
  stations: {
    reserva: {
      ...ES.stations.reserva,
      name: "Booking",
      status: "Booking confirmed",
      text: "The customer picks a day and time on their phone.",
    },
    recepcion: {
      ...ES.stations.recepcion,
      name: "Check-in",
      status: "Created",
      text: "Checklist, photos and signature on the tablet.",
    },
    diagnostico: {
      ...ES.stations.diagnostico,
      name: "Diagnosis",
      status: "Diagnosis",
      text: "The mechanic measures chain and pads.",
    },
    aprobacion: {
      ...ES.stations.aprobacion,
      name: "Approval",
      status: "Waiting for approval",
      text: "The bike is set aside and no work happens until the customer answers.",
    },
    reparacion: {
      ...ES.stations.reparacion,
      name: "Repair",
      status: "In progress",
      text: "The work gets done and the part goes on the order.",
    },
    control: {
      ...ES.stations.control,
      name: "Quality check",
      status: "In progress",
      text: "Brakes, gears, wheels and a test ride.",
    },
    entrega: {
      ...ES.stations.entrega,
      name: "Pickup",
      status: "Collected",
      text: "Pickup notice, payment and the bike is back on the road.",
    },
  },
};

export function factoryContent(lang: SiteLang): FactoryContent {
  return lang === "en" ? EN : ES;
}
