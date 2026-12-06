import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, it } from "vitest";
import ReportHeader from "../../src/components/report/ReportHeader.astro";
import ReportZoom from "../../src/components/report/ReportZoom.astro";
import ReportView from "../../src/components/taller/ReportView.astro";
import type { ReportSnapshot } from "../../src/server/taller/reports.ts";
import { SITE } from "../helpers/shops.ts";

const brand = { ...SITE, certifications: [] as readonly string[] };
const PHOTO = "data:image/jpeg;base64,AAAA";
const before = { photoId: "00000000-0000-4000-8000-000000000001", thumbKey: "a" };
const after = { photoId: "00000000-0000-4000-8000-000000000002", thumbKey: "b" };

const EMPTY: ReportSnapshot = {
  version: 1,
  orderNumber: "OT-00012",
  customerFirstName: "Ana",
  bike: {
    brand: "Trek",
    model: "Marlin",
    year: null,
    type: "mtb",
    size: null,
    color: null,
    serialNumber: null,
    kmNoted: null,
  },
  receivedAt: null,
  deliveredAt: null,
  diagnosis: null,
  workDone: [{ description: "Mantención general", quantity: 1 }],
  problemsFound: [],
  componentsReplaced: [],
  photosBefore: [],
  photosAfter: [],
  recommendations: "",
  nextChecks: "",
  rejectedWork: [],
  totalClp: 153656,
};

const FULL: ReportSnapshot = {
  ...EMPTY,
  bike: { ...EMPTY.bike, year: 2022, size: "M" },
  receivedAt: "2026-12-01T13:05:00Z",
  deliveredAt: "2026-12-05T14:44:00Z",
  diagnosis: "Pastillas gastadas",
  workDone: [
    { description: "Mantención general", quantity: 1 },
    { description: "Cadena 12v", quantity: 2 },
  ],
  problemsFound: [
    { item: "Frenos", result: "revisar", note: "pastillas al 20 %" },
    { item: "Cadena", result: "malo", note: null },
  ],
  componentsReplaced: [{ componentType: "Cadena", brand: "SRAM", model: "GX", replaces: null }],
  photosBefore: [before],
  photosAfter: [after],
  recommendations: "Lubricar semanalmente\nRevisar presión",
  nextChecks: "Revisar en seis meses",
  rejectedWork: [
    {
      description: "Cambio de cubiertas",
      recommendation: "Antes del verano",
      decidedAt: "2026-12-02T15:00:00Z",
    },
  ],
};

const PLAN = { nextMaintenanceDate: "2027-03-05", nextMaintenanceNote: "Purgar frenos" };

async function render(props: Record<string, unknown>) {
  const container = await AstroContainer.create();
  return container.renderToString(ReportView, { props: { photos: {}, ...props } });
}

function headings(html: string) {
  return [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((match) => match[1]);
}

it("ordena el resumen primero y muestra cada sección con datos", async () => {
  const html = await render({
    snapshot: FULL,
    photos: { [before.photoId]: PHOTO, [after.photoId]: PHOTO },
    brand,
    plan: PLAN,
    bookingHref: "/vector-bikes/reservar",
    footerLine: "Gestionado con Llave 15",
  });
  expect(headings(html)).toEqual([
    "Total del servicio",
    "Próxima mantención sugerida",
    "Fechas",
    "Trabajo realizado",
    "Lo que encontramos",
    "Recomendaciones del mecánico",
    "Próximas revisiones",
    "Componentes reemplazados",
    "Trabajos rechazados",
    "Antes y después",
    "Datos de la bicicleta",
  ]);
  expect(html).toContain("$153.656");
  expect(html).toContain("2 ítems");
  expect(html).toContain("5 mar 2027");
  expect(html).toContain("Purgar frenos");
  expect(html.match(/class="btn[ "]/g)).toHaveLength(1);
  expect(html).toMatch(/<a\b[^>]*class="btn[^"]*"[^>]*href="\/vector-bikes\/reservar"/);
  expect(html).toContain("Agendar mantención");
  expect(html).toContain("1 dic 2026, 10:05");
  expect(html).toContain("5 dic 2026, 11:44");
  expect(html.match(/<th\b[^>]*scope="col"/g)).toHaveLength(2);
  expect(html).toContain("2 por revisar");
  expect(html).toMatch(/<span[^>]*>Frenos · Revisar<\/span>/);
  expect(html).toMatch(/<span[^>]*>Cadena · Malo<\/span>/);
  expect(html).toContain("Frenos: pastillas al 20 %");
  expect(html.match(/<li\b[^>]*>Lubricar semanalmente<\/li>/)).not.toBeNull();
  expect(html.match(/<li\b[^>]*>Revisar presión<\/li>/)).not.toBeNull();
  expect(html).toContain("Rechazado el 2 dic 2026, 12:00");
  expect(html).toContain("Sin registro: color, número de serie, kilometraje");
  expect(html).not.toMatch(/<dd[^>]*>\s*Sin registro\s*<\/dd>/);
  expect(html).toContain('href="mailto:info@vectorbikes.cl"');
  expect(html).toContain('href="tel:+56985095780"');
  expect(html).toMatch(/<p\b[^>]*>Gestionado con Llave 15<\/p>\s*<\/div>\s*<\/section>/);
  expect(html).not.toContain("<dialog");
  expect(html).not.toMatch(/<button\b/);
});

it("una orden sin fotos, recomendaciones ni plan no muestra tarjetas vacías", async () => {
  const html = await render({ snapshot: EMPTY });
  expect(headings(html)).toEqual([
    "Total del servicio",
    "Trabajo realizado",
    "Datos de la bicicleta",
  ]);
  expect(html).toContain("1 ítem");
  expect(html).toContain("Sin registro: año, talla, color, número de serie, kilometraje");
  expect(html).not.toMatch(
    /Sin (diagnóstico|problemas|componentes|fotos|recomendaciones|próximas|trabajos)/,
  );
  expect(html).not.toContain("Agendar mantención");
  expect(html).not.toContain("Contacto del taller");
});

it("sin fotos del después muestra el recuadro de espera", async () => {
  const html = await render({
    snapshot: { ...EMPTY, photosBefore: [before] },
    photos: { [before.photoId]: PHOTO },
  });
  expect(html).toContain("Antes y después");
  expect(html).toContain("Las fotos del después se agregan al entregar la bicicleta.");
  expect(html).toContain('alt="Antes del servicio: Trek Marlin, foto 1"');
});

it("una sola recomendación va en un párrafo", async () => {
  const html = await render({ snapshot: { ...EMPTY, recommendations: "Lubricar semanalmente" } });
  expect(html).toMatch(/<p\b[^>]*>Lubricar semanalmente<\/p>/);
  expect(html).not.toMatch(/<li\b[^>]*>Lubricar semanalmente<\/li>/);
});

it("con ampliación cada foto es un botón y el diálogo tiene cierre visible", async () => {
  const html = await render({
    snapshot: FULL,
    photos: { [before.photoId]: PHOTO, [after.photoId]: PHOTO },
    zoom: true,
  });
  expect(html.match(/<button\b[^>]*type="button"[^>]*data-zoom/g)).toHaveLength(2);
  const container = await AstroContainer.create();
  const dialog = await container.renderToString(ReportZoom);
  expect(dialog).toContain("<dialog");
  expect(dialog).toMatch(/<button\b[^>]*>Cerrar<\/button>/);
  expect(dialog).not.toMatch(/<form\b/);
});

it("el encabezado nombra la bicicleta y el estado de entrega con texto", async () => {
  const container = await AstroContainer.create();
  const pending = await container.renderToString(ReportHeader, {
    props: { snapshot: EMPTY, shopName: "Vector Bikes", logoPath: "/vector-bikes/logo" },
  });
  expect(pending.match(/<h1[ >]/g)).toHaveLength(1);
  expect(pending).toMatch(/<h1[^>]*>Trek Marlin<\/h1>/);
  expect(pending).toContain("Vector Bikes · Informe de servicio");
  expect(pending).toContain("OT-00012 · Ana");
  expect(pending).toContain("Entrega pendiente");
  expect(pending.indexOf('<img src="/vector-bikes/logo" alt="Vector Bikes"')).toBeLessThan(
    pending.indexOf("<h1"),
  );
  const delivered = await container.renderToString(ReportHeader, {
    props: { snapshot: FULL, shopName: "Vector Bikes", logoPath: null },
  });
  expect(delivered).toContain("Entregada el 5 dic 2026, 11:44");
  expect(delivered).not.toMatch(/<img\b/);
  expect(delivered).not.toMatch(/<header\b/);
});
