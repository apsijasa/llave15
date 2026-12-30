import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// El setup del build pide cada archivo con `x-forwarded-host` de cada dominio.
function read(name: string): string {
  return readFileSync(`dist/test-pages/${name}`, "utf8");
}

describe("SEO de llave15.cl en el build", () => {
  it("robots.txt anuncia el sitemap de llave15.cl y nunca el del dominio heredado", () => {
    const robots = read("platform-robots.txt");
    expect(robots).toContain("Sitemap: https://llave15.cl/sitemap-index.xml");
    expect(robots).not.toContain("vectorbikes.cl");
    for (const path of [
      "/admin",
      "/taller",
      "/plataforma",
      "/seguimiento",
      "/informe",
      "/aprobacion",
    ]) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
  });

  it("el sitemap lista la landing, /demo y el aviso de Llave 15, en español y en inglés", () => {
    expect(read("platform-sitemap-index.xml")).toContain(
      "<loc>https://llave15.cl/sitemap-0.xml</loc>",
    );
    const sitemap = read("platform-sitemap-0.xml");
    expect(sitemap).toContain("<loc>https://llave15.cl/</loc>");
    expect(sitemap).toContain("<loc>https://llave15.cl/demo</loc>");
    expect(sitemap).toContain("<loc>https://llave15.cl/aviso-de-privacidad</loc>");
    expect(sitemap).toContain("<loc>https://llave15.cl/en</loc>");
    expect(sitemap.split("<loc>").length - 1).toBe(18);
    expect(sitemap).toContain("<loc>https://llave15.cl/funciones/ordenes-de-trabajo</loc>");
    expect(sitemap).not.toContain("vectorbikes.cl");
  });

  it("el dominio heredado conserva su robots y su sitemap", () => {
    expect(read("legacy-robots.txt")).toContain(
      "Sitemap: https://vectorbikes.cl/sitemap-index.xml",
    );
    expect(read("legacy-sitemap-index.xml")).toContain(
      "<loc>https://vectorbikes.cl/sitemap-0.xml</loc>",
    );
  });

  it("la landing de Llave 15 declara su canonical en llave15.cl", () => {
    expect(read("platform-home.html")).toContain(
      '<link rel="canonical" href="https://llave15.cl/"',
    );
  });

  it("la landing de Llave 15 describe el producto con datos estructurados", () => {
    const html = read("platform-home.html");
    const json = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] ?? "{}";
    const types = JSON.parse(json)["@graph"].map((node: { "@type": string }) => node["@type"]);
    expect(types).toEqual(["Organization", "WebSite", "SoftwareApplication"]);
    expect(html).toContain("Software para talleres de bicicletas en Chile</h1>");
  });

  it("cada función tiene su página, enlazada con la del otro idioma", () => {
    // Prerenderizada: el dominio del canonical sale de `APP_URL` al construir, como el del aviso.
    const html = readFileSync("dist/client/funciones/ordenes-de-trabajo/index.html", "utf8");
    expect(html).toMatch(/rel="canonical" href="[^"]+\/funciones\/ordenes-de-trabajo"/);
    expect(html).toMatch(/hreflang="en" href="[^"]+\/en\/features\/work-orders"/);
    expect(html).not.toContain("application/ld+json");
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(existsSync("dist/client/en/features/work-orders/index.html")).toBe(true);
  });

  it("la landing de Llave 15 se comparte con su imagen y su firma", () => {
    const html = read("platform-home.html");
    expect(html).toContain(
      '<meta property="og:image" content="https://llave15.cl/brand/llave15-og.png"',
    );
    expect(html).toContain('<meta property="og:url" content="https://llave15.cl/"');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"');
    expect(html).toContain('href="/brand/llave15-apple-touch-icon.png"');
  });

  it("no quedan robots.txt ni sitemaps estáticos que tapen las rutas por dominio", () => {
    for (const file of ["robots.txt", "sitemap-index.xml", "sitemap-0.xml"]) {
      expect(existsSync(`dist/client/${file}`), file).toBe(false);
    }
  });

  it("la 404 no declara canonical ni og:url", () => {
    const notFound = readFileSync("dist/client/404.html", "utf8");
    expect(notFound).toContain('<meta name="robots" content="noindex"');
    expect(notFound).not.toContain('rel="canonical"');
    expect(notFound).not.toContain('property="og:url"');
  });
});
