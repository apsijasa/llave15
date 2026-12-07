Rediseño del informe de servicio (`/informe/[token]` y vista previa del personal)

## Contexto y autorización (Andrés, 05-12-2026)

Hoy `src/components/taller/ReportView.astro` muestra el informe como lista plana: nueve `h2` seguidos, filas "Sin registro", secciones vacías con "Sin …", el total al final y la próxima mantención fuera del componente. El cliente lo abre casi siempre desde WhatsApp en el teléfono y debe responder en 5 segundos qué se hizo, cuánto es y qué hacer después.

Decisiones del dueño (05-12-2026):

- El rediseño aplica al componente compartido: la vista previa del personal muestra lo mismo que recibe el cliente.
- "Agendar mantención" enlaza a `/<slug>/reservar` del mismo taller.
- Sin precio por ítem: el snapshot guarda solo descripción y cantidad, y no se cambian datos.
- Autoriza por escrito ajustar solo las afirmaciones listadas en "Pruebas".

Registrada como **BG-D60** en `blueprints/bike-garage/blueprint.md` §20.3.

Este pase lo construyó la sesión coordinadora (el subagente de Codex no estaba disponible en la sesión en la nube) con la misma lista de revisión de `docs/encargos/README.md`.

## Lee antes

`AGENTS.md`; `.claude/rules/ui-design.md`; `.claude/rules/server-api.md` (páginas públicas por token); `.claude/rules/taller-ui.md` (vista previa del personal).

## Reglas decididas

| Tema | Regla |
|---|---|
| Orden de lectura | Encabezado (solo público): logo 72 px, "{Taller} · Informe de servicio", `h1` marca y modelo, "OT-… · {primer nombre}", estado "Entrega pendiente" o "Entregada el {fecha}". Resumen primero en el DOM (total, próxima mantención, fechas). Trabajo realizado, Lo que encontramos, Recomendaciones del mecánico, Próximas revisiones, Componentes reemplazados, Trabajos rechazados, Antes y después, Datos de la bicicleta, contacto |
| Secciones vacías | No se muestran. Única excepción: "Después" sin fotos, con fotos del antes, muestra el recuadro punteado "Las fotos del después se agregan al entregar la bicicleta." |
| Fechas | `5 dic 2026, 11:44`; fecha sola `5 mar 2027` (`src/lib/report-format.ts`, meses fijos) |
| Montos | `$153.656`, `tabular-nums`. En órdenes `neto`, Neto / IVA (x%) / Total dentro de la tarjeta del total |
| Textos del mecánico | Tal cual, `white-space: pre-wrap`; recomendaciones con una viñeta por línea, o un párrafo si es una |
| Chips de inspección | Punto de 8 px `--accent` + nombre + "· Revisar"/"· Malo"; contador "{n} por revisar" |
| Ampliación | `<dialog>` con Anterior, Siguiente y Cerrar visibles, flechas, Esc y foco devuelto a la miniatura; script de página solo en `/informe/[token]` (`ReportZoom.astro`); amplía la miniatura guardada |
| Estilos | `src/styles/report.css`, clases `report-`, solo variables de `tokens.css`; impresión sin fondo grafito ni botones |

## Qué se hizo

- `src/lib/report-format.ts` (nuevo): fechas, montos, recomendaciones, datos de la bicicleta y etiquetas.
- `src/components/report/` (nuevo): `types.ts`, `ReportSummary`, `ReportFindings`, `ReportPhotos`, `ReportBike`, `ReportContact`, `ReportHeader` (público), `ReportZoom` (público).
- `src/components/taller/ReportView.astro`: orquestador; props nuevas opcionales `plan`, `bookingHref`, `footerLine`, `zoom`.
- `src/pages/informe/[token].astro`: contenedor de 1040 px, encabezado, informe y ampliación; mismas cabeceras, rate limit y respuestas 404/429.
- `src/pages/taller/ordenes/[id]/informe.astro`: sin el `Card` que envolvía el informe; pasa el plan guardado (nunca el de un POST rechazado).

## No cambiar

Datos, rutas, token, consultas, `ReportSnapshot`, `viewReportByToken`, `maintenancePlanByToken`, `profileForShareToken`, cabeceras, `tokens.css`, `global.css`.

## Pruebas

Nuevas: `tests/unit/report-format.test.ts`, `tests/integration/report-redesign.test.ts`.

Ajustes autorizados:

| Archivo | Antes | Después |
|---|---|---|
| `informe-mantencion-page.test.ts` | `12 de mayo de 2027` | `12 may 2027` |
| `informe-mantencion-page.test.ts` | mantención después de "Próximas revisiones" | mantención antes de "Datos de la bicicleta" |
| `report-page-brand.test.ts` | dirección y correo seguidos | dirección y `href="mailto:…"` |
| `report-view-brand.test.ts` | línea de contacto seguida | nombre, dirección, `mailto:`, `tel:` y teléfono por separado |
| `report-brand-isolation.test.ts` | línea de contacto seguida (personal) | nombre, dirección, `mailto:` y teléfono por separado |
| `reports.test.ts` | los 9 `h2` de antes | los 10 `h2` nuevos |
| `report-pricing.test.ts` | `<h2>Total</h2>` | `<h2>Total del servicio</h2>` |

## Verificación

`pnpm format && pnpm gate`; capturas a 390 y 1280 px de la página pública, sin fotos y en impresión, y de la vista del personal.
