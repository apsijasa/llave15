// Datos ficticios del taller demo (BG-D63). Nada de esto es de un cliente real: nombres,
// teléfonos, correos y bicicletas son inventados. Los servicios y precios siguen el catálogo
// del primer taller para que la demo se vea como un taller real.
import type { DemoData } from "../src/server/shops/demo-seed.ts";

const weekdays = { open: "09:30", close: "19:00" };
const saturday = { open: "10:00", close: "14:00" };
const week = {
  "1": weekdays,
  "2": weekdays,
  "3": weekdays,
  "4": weekdays,
  "5": weekdays,
  "6": saturday,
  "7": null,
};

type Row = [
  string,
  string,
  number,
  Partial<Record<"mtb" | "ruta" | "gravel" | "urbana" | "ebike", number>>,
];
const all = (n: number) => ({ mtb: n, ruta: n, gravel: n, urbana: n });
const services: Row[] = [
  [
    "Servicio básico medio",
    "Revisión general, limpieza y lubricación, ajuste de frenos y cambios.",
    120,
    { mtb: 87400, ruta: 54900, gravel: 87400, urbana: 87400 },
  ],
  [
    "Servicio full 1",
    "Desarme parcial, limpieza profunda de transmisión y ajuste completo.",
    60,
    { mtb: 77500, ruta: 77500, gravel: 77500 },
  ],
  [
    "Servicio full 2",
    "Servicio full 1 más mantención de rodamientos y cableado.",
    180,
    { mtb: 110500, ruta: 110500, gravel: 110500, urbana: 110500 },
  ],
  [
    "Servicio full 3",
    "Desarme total, limpieza ultrasónica, grasa nueva y puesta a punto.",
    240,
    { mtb: 120500, gravel: 120500 },
  ],
  [
    "Servicio básica horquilla",
    "Cambio de aceite de las botellas y sellos limpiados.",
    60,
    { mtb: 35000 },
  ],
  ["Mantención full horquilla", "Desarme completo, sellos y aceite nuevos.", 60, { mtb: 60000 }],
  ["Mantención Básica Shock", "Cambio de aceite y revisión de presión.", 60, { mtb: 45000 }],
  [
    "Mantención Full Shock",
    "Desarme completo del amortiguador trasero con sellos nuevos.",
    60,
    { mtb: 60000 },
  ],
  ["Sangrado de Frenos", "Cambio de líquido y purga del circuito hidráulico.", 60, all(25000)],
  [
    "Lubricación de transmisión",
    "Limpieza y lubricación de cadena, cassette y platos.",
    10,
    { ...all(14900) },
  ],
  ["Centrado de Ruedas", "Centrado y tensión de rayos de una rueda.", 60, all(20000)],
  [
    "Cambio de Neumático",
    "Cambio de neumático o cámara, incluida la mano de obra.",
    10,
    { ...all(10000) },
  ],
  [
    "Relleno líquido tubeless",
    "Reposición de sellante tubeless en ambas ruedas.",
    20,
    { ...all(15000), ebike: 15000 },
  ],
  [
    "Armado de Bicicleta",
    "Armado y puesta a punto de una bicicleta nueva.",
    120,
    { mtb: 40000, ruta: 40000, gravel: 40000, urbana: 30000 },
  ],
];

type Prod = [string, string, "repuesto" | "accesorio" | "insumo", number, number, number, number];
const products: Prod[] = [
  ["DM-001", "Cadena 12 velocidades", "repuesto", 18000, 29900, 8, 3],
  ["DM-002", "Pastillas de freno hidráulico", "repuesto", 6500, 11900, 14, 5],
  ["DM-003", "Neumático MTB 29x2.3", "repuesto", 21000, 34900, 6, 4],
  ["DM-004", "Cámara 700x25", "repuesto", 2800, 5900, 20, 8],
  ["DM-005", "Cable y funda de cambio", "repuesto", 2200, 4500, 12, 6],
  ["DM-006", "Sellante tubeless 250 ml", "insumo", 5400, 9900, 2, 4],
  ["DM-007", "Lubricante de cadena 120 ml", "insumo", 3900, 7500, 10, 4],
  ["DM-008", "Líquido de freno DOT 4", "insumo", 3200, 6500, 7, 3],
  ["DM-009", "Casco ruta talla M", "accesorio", 24000, 42900, 4, 2],
  ["DM-010", "Luz delantera recargable", "accesorio", 9500, 17900, 9, 3],
  ["DM-011", "Bidón 600 ml", "accesorio", 1800, 4900, 15, 5],
  ["DM-012", "Cinta de manubrio", "accesorio", 5200, 9900, 11, 4],
];

type Order = {
  customer: DemoData["orders"][number]["customer"];
  bike: DemoData["orders"][number]["bike"];
  requestedService: string;
  items: string[];
  status: DemoData["orders"][number]["status"];
};
const orders: Order[] = [
  {
    customer: {
      name: "Camila Rojas Demo",
      phone: "+56955500101",
      email: "camila.rojas@example.com",
    },
    bike: {
      brand: "Trek",
      model: "Marlin 7",
      year: 2023,
      bikeType: "mtb",
      size: "M",
      color: "Rojo",
    },
    requestedService: "Servicio completo antes de la temporada",
    items: ["Servicio full 2"],
    status: "en_progreso",
  },
  {
    customer: { name: "Tomás Pérez Demo", phone: "+56955500102", email: "tomas.perez@example.com" },
    bike: {
      brand: "Specialized",
      model: "Allez",
      year: 2021,
      bikeType: "ruta",
      size: "54",
      color: "Negro",
    },
    requestedService: "Cambios saltan y la cadena hace ruido",
    items: ["Servicio básico medio"],
    status: "diagnostico",
  },
  {
    customer: {
      name: "Valentina Soto Demo",
      phone: "+56955500103",
      email: "valentina.soto@example.com",
    },
    bike: {
      brand: "Cannondale",
      model: "Topstone",
      year: 2022,
      bikeType: "gravel",
      size: "L",
      color: "Verde",
    },
    requestedService: "Sangrado de frenos y cambio de neumáticos",
    items: ["Sangrado de Frenos", "Cambio de Neumático"],
    status: "esperando_repuesto",
  },
  {
    customer: { name: "Matías Vera Demo", phone: "+56955500104", email: "matias.vera@example.com" },
    bike: {
      brand: "Giant",
      model: "Talon 3",
      year: 2020,
      bikeType: "mtb",
      size: "L",
      color: "Azul",
    },
    requestedService: "Revisar la horquilla, pierde aceite",
    items: ["Mantención full horquilla"],
    status: "creado",
  },
  {
    customer: {
      name: "Javiera Muñoz Demo",
      phone: "+56955500105",
      email: "javiera.munoz@example.com",
    },
    bike: {
      brand: "Oxford",
      model: "Urban 500",
      year: 2019,
      bikeType: "urbana",
      size: "M",
      color: "Blanco",
    },
    requestedService: "Centrar la rueda trasera",
    items: ["Centrado de Ruedas"],
    status: "en_pausa",
  },
];

export const DEMO_DATA: DemoData = {
  slug: "taller-demo",
  codePrefix: "DM",
  owner: { email: "demo@llave15.cl", password: "prueba123", name: "Demo Llave 15" },
  profile: {
    name: "Taller Demo",
    legalName: null,
    rut: null,
    email: "contacto@example.com",
    notifyEmail: "contacto@example.com",
    phone: "+56955500100",
    phoneDisplay: "+56 9 5550 0100",
    streetAddress: "Avenida Ejemplo 1234",
    addressShort: "Av. Ejemplo 1234, Providencia",
    locality: "Providencia",
    region: "Región Metropolitana",
    mapsUrl: null,
    instagramUrl: null,
    websiteUrl: null,
    receptionHours: week,
    pickupHours: week,
    dailyCapacity: 4,
    blockMinutes: 30,
    minNoticeMinutes: 120,
    horizonDays: 30,
    pickupEnabled: true,
    pickupFeeClp: 15000,
    pickupComunas: ["Providencia", "Ñuñoa"],
  },
  services: services.map(([name, description, estimatedMinutes, prices]) => ({
    name,
    description,
    estimatedMinutes,
    prices,
  })),
  products: products.map(([sku, name, category, costClp, priceClp, stockQty, minStock]) => ({
    sku,
    name,
    category,
    costClp,
    priceClp,
    stockQty,
    minStock,
  })),
  orders,
};
