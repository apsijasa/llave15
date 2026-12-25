import preactRenderer from "@astrojs/preact/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { createElement, createRef } from "preact";
import type { ComponentType } from "preact";
import { describe, expect, it } from "vitest";
import { BookingFields } from "../../src/components/islands/BookingFields.tsx";
import BookingIsland, { requestBody } from "../../src/components/islands/BookingIsland.tsx";
import { BookingTicket } from "../../src/components/islands/BookingTicket.tsx";
import type { IslandShop, State } from "../../src/components/islands/booking-state.ts";
import {
  ShopContext,
  bookingReducer,
  consentTexts,
  initialState,
  selectedBlocks,
  validateForm,
} from "../../src/components/islands/booking-state.ts";

const shop: IslandShop = {
  slug: "taller-demo",
  name: "Taller Demo",
  addressShort: "Calle de Prueba 123, Santiago",
  pickupEnabled: true,
  pickupComunas: ["Ñuñoa", "Providencia"],
  pickupFeeClp: 9000,
  horizonDays: 14,
  blockMinutes: 20,
  codePrefix: "TD",
  privacyHref: "/taller-demo/privacidad",
};
const vitacuraShop: IslandShop = {
  ...shop,
  slug: "vector-bikes",
  name: "Vector Bikes",
  addressShort: "Av. Kennedy 7666, Vitacura",
  pickupEnabled: true,
  pickupComunas: ["Vitacura", "Las Condes"],
  pickupFeeClp: 15000,
};
const santiagoShop: IslandShop = {
  ...vitacuraShop,
  branchName: "Santiago",
  addressShort: "Chiloé 1927, Santiago",
  pickupEnabled: false,
  pickupComunas: [],
  pickupFeeClp: 0,
};

async function render<P extends Record<string, unknown>>(
  component: ComponentType<P>,
  props: P,
): Promise<string> {
  const container = await AstroContainer.create();
  container.addServerRenderer({ name: "@astrojs/preact", renderer: preactRenderer });
  return container.renderToString(
    component as unknown as Parameters<typeof container.renderToString>[0],
    { props },
  );
}

function BookingFieldsView({
  shop,
  isPickup,
  errors = {},
}: {
  shop: IslandShop;
  isPickup: boolean;
  errors?: State["errors"];
}) {
  return createElement(ShopContext.Provider, {
    value: shop,
    children: createElement(BookingFields, {
      form: initialState.form,
      errors,
      isPickup,
      turnstileRef: createRef<HTMLDivElement>(),
      onField: () => {},
    }),
  });
}

describe("isla con el taller por props", () => {
  it("ofrece las comunas y el retiro a $9.000 del Taller Demo", async () => {
    const html = await render(BookingIsland, { siteKey: "", shop });
    expect(html).toContain("Ñuñoa y Providencia");
    expect(html).toContain("$9.000");
    expect(html).toContain(shop.addressShort);
    expect(html).toContain(`href="${shop.privacyHref}"`);
    expect(html).toContain("Acepto que Taller Demo use estos datos");
    expect(html).toContain("Autorizo que Taller Demo me contacte por WhatsApp");
    expect(html).not.toContain('id="f-comuna"');
    expect(html).not.toContain('id="f-dir"');
    expect(html).not.toContain("Dirección de retiro");
    expect(html).not.toContain("Vector Bikes");
    expect(html).not.toContain("Vitacura");
    expect(html).not.toContain("$15.000");
  });

  it("monta campos de retiro solo al elegir esa modalidad y los quita al volver al taller", async () => {
    const workshopState = bookingReducer(initialState, { type: "setMode", mode: "taller" });
    const pickupState = bookingReducer(workshopState, { type: "setMode", mode: "retiro" });
    const backToWorkshopState = bookingReducer(pickupState, { type: "setMode", mode: "taller" });
    const renderMode = (isPickup: boolean) =>
      render(BookingFieldsView, { isPickup, shop: vitacuraShop });

    for (const state of [workshopState, backToWorkshopState]) {
      const html = await render(BookingFieldsView, {
        isPickup: state.mode === "retiro",
        shop: vitacuraShop,
        errors: { comuna: "Elige Vitacura o Las Condes.", direccion: "Escribe la dirección." },
      });
      expect(html).not.toContain('id="f-comuna"');
      expect(html).not.toContain('for="f-comuna"');
      expect(html).not.toContain('name="comuna"');
      expect(html).not.toContain('id="f-dir"');
      expect(html).not.toContain('for="f-dir"');
      expect(html).not.toContain('name="direccion"');
      expect(html).not.toContain("Elige Vitacura o Las Condes.");
      expect(html).not.toContain("Escribe la dirección.");
      expect(html).not.toContain("Dirección de retiro");
    }

    const pickupHtml = await renderMode(pickupState.mode === "retiro");
    expect(pickupHtml).toContain('for="f-comuna">Comuna</label>');
    expect(pickupHtml).toContain("<option>Vitacura</option>");
    expect(pickupHtml).toContain("<option>Las Condes</option>");
    expect(pickupHtml).toContain('for="f-dir">Dirección de retiro</label>');
  });

  it("valida Vitacura y Las Condes para el retiro y arma el mensaje configurado", () => {
    const state: State = { ...initialState, mode: "retiro" };
    expect(validateForm(state, vitacuraShop).comuna).toBe("Elige Vitacura o Las Condes.");
    for (const comuna of vitacuraShop.pickupComunas) {
      const filled = { ...state, form: { ...state.form, comuna } };
      expect(validateForm(filled, vitacuraShop)).not.toHaveProperty("comuna");
    }
    const other = { ...state, form: { ...state.form, comuna: "Santiago" } };
    expect(validateForm(other, vitacuraShop).comuna).toBe("Elige Vitacura o Las Condes.");
  });

  it("no ofrece el retiro cuando el taller lo deshabilita", async () => {
    const html = await render(BookingIsland, { siteKey: "", shop: santiagoShop });
    expect(html).toContain('id="mode-taller"');
    expect(html).not.toContain('id="mode-retiro"');
    expect(html).not.toContain("Retiro y devolución");
    expect(html).not.toContain("$9.000");
    expect(html).toContain("Chiloé 1927, Santiago");
    expect(html).not.toContain('id="f-comuna"');
    expect(html).not.toContain("Dirección de retiro");
  });

  it("no monta ni envía campos de retiro en una sucursal que no lo ofrece", async () => {
    const html = await render(BookingFieldsView, { isPickup: true, shop: santiagoShop });
    expect(html).not.toContain('id="f-comuna"');
    expect(html).not.toContain('id="f-dir"');
  });

  it("usa el prefijo, la tarifa y la duración del taller en la boleta", async () => {
    const state: State = {
      ...initialState,
      mode: "retiro",
      selectedDate: "2026-11-20",
      selectedStart: "16:00",
    };
    function Ticket() {
      return createElement(ShopContext.Provider, {
        value: shop,
        children: createElement(BookingTicket, {
          state,
          chosen: selectedBlocks(state, shop),
          isPickup: true,
        }),
      });
    }
    const html = await render(Ticket, {});
    expect(html).toContain("TD-261120-1600");
    expect(html).toContain("$9.000");
    expect(html).toContain("16:00 – 16:40");
  });

  it("arma los dos textos de consentimiento con el nombre del taller", () => {
    expect(consentTexts("Taller Demo")).toEqual({
      privacy: "Acepto que Taller Demo use estos datos solo para gestionar mi reserva, según el",
      whatsapp:
        "Autorizo que Taller Demo me contacte por WhatsApp al número indicado para coordinar",
    });
  });

  it("solo incluye comuna y dirección en el envío de retiro habilitado", () => {
    const state: State = {
      ...initialState,
      mode: "taller",
      form: { ...initialState.form, comuna: "Vitacura", direccion: "Av. Kennedy 7666" },
    };
    const workshopPayload = JSON.parse(requestBody(state, "", vitacuraShop)) as Record<
      string,
      unknown
    >;
    expect(workshopPayload).not.toHaveProperty("comuna");
    expect(workshopPayload).not.toHaveProperty("direccion");

    const pickupPayload = JSON.parse(
      requestBody({ ...state, mode: "retiro" }, "", vitacuraShop),
    ) as Record<string, unknown>;
    expect(pickupPayload).toMatchObject({
      mode: "retiro",
      comuna: "Vitacura",
      direccion: "Av. Kennedy 7666",
    });

    const santiagoPayload = JSON.parse(
      requestBody({ ...state, mode: "retiro" }, "", santiagoShop),
    ) as Record<string, unknown>;
    expect(santiagoPayload).not.toHaveProperty("comuna");
    expect(santiagoPayload).not.toHaveProperty("direccion");
  });
});
