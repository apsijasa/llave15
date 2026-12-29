import { PLATFORM } from "./platform.ts";
import type { PlatformSiteContent } from "./platform-site.ts";

/** Datos estructurados (schema.org) de la portada comercial, ya seguros para un `<script>`. */
export function platformJsonLd(content: PlatformSiteContent, appUrl: string): string {
  const absolute = (path: string) => new URL(path, appUrl).href;
  const organization = absolute("/#organizacion");
  const graph = [
    {
      "@type": "Organization",
      "@id": organization,
      name: PLATFORM.name,
      url: absolute("/"),
      logo: absolute("/brand/llave15-apple-touch-icon.png"),
    },
    {
      "@type": "WebSite",
      name: PLATFORM.name,
      url: absolute("/"),
      publisher: { "@id": organization },
    },
    {
      "@type": "SoftwareApplication",
      name: PLATFORM.name,
      description: content.description,
      url: absolute(content.paths.home),
      inLanguage: content.htmlLang,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      publisher: { "@id": organization },
    },
  ];
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
  return json.replace(/</g, "\\u003c");
}
