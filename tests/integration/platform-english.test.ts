import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import { demoRequestAckEmail } from "../../src/server/email/platform/demo-request.ts";
import type { DemoRequestRow } from "../../src/server/shops/demo-requests.ts";

async function render(path: string, url: string): Promise<string> {
  const { default: page } = await import(path);
  const container = await AstroContainer.create();
  return container.renderToString(page, { request: new Request(url) });
}

describe("sitio de Llave 15 en inglés", () => {
  it("la landing está en inglés, con anclas propias y enlace al español", async () => {
    const html = await render("../../src/pages/en/index.astro", "https://llave15.cl/en");
    expect(html).toContain('<html lang="en"');
    expect(html).toContain("Every bike, from drop-off to pickup.");
    expect(html).toContain('id="features"');
    expect(html).toContain('href="/en/demo"');
    expect(html).toContain('hreflang="es-CL"');
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it("el formulario de demo envía a /en/demo", async () => {
    const html = await render("../../src/pages/en/demo.astro", "https://llave15.cl/en/demo");
    expect(html).toContain('action="/en/demo"');
    expect(html).toContain('href="/en/privacy-notice"');
    expect(html).toContain("Shop name");
  });

  it("el aviso de privacidad nombra al responsable", async () => {
    const html = await render(
      "../../src/pages/en/privacy-notice.astro",
      "https://llave15.cl/en/privacy-notice",
    );
    expect(html).toContain("Sociedad Tamarugal");
    expect(html).toContain("Privacy notice");
  });

  it("el acuse de la demo va en inglés", () => {
    const request = { name: "Paula Rojas" } as DemoRequestRow;
    const mail = demoRequestAckEmail(request, "en");
    expect(mail.subject).toBe("We received your request · Llave 15");
    expect(mail.text).toContain("Hi Paula");
  });
});

describe("menú de idiomas", () => {
  it("lista ESP y ENG con bandera y marca el idioma de la página", async () => {
    const html = await render("../../src/pages/en/index.astro", "https://llave15.cl/en");
    expect(html).toContain('<details class="s-lang"');
    expect(html).toContain("/brand/flag-es.svg");
    expect(html).toContain("/brand/flag-en.svg");
    expect(html).toMatch(/aria-current="true"[^>]*aria-label="ENG English"/);
  });
});
