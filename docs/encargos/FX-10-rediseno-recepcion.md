Rediseño de «Nueva recepción», paso 1 (Cliente y bicicleta)

## Contexto y autorización (Andrés, 06-12-2026)

Hoy `src/pages/taller/recepcion/nueva.astro` muestra a la vez la búsqueda de cliente (formulario GET aparte, con el botón separado del campo) y el formulario «Cliente nuevo»; el `h2` «Bicicleta nueva» cae dentro de la grilla `.fields` y desordena Marca, Modelo y «Servicio solicitado»; los pasos (`ReceptionSteps.astro`) son cajas punteadas que no muestran avance; el botón dice «Crear orden» en el paso 1 de 4; no se distinguen obligatorios ni formatos; los tipos de bici saltan de línea.

Andrés entrega el diseño nuevo (instrucciones «Rediseño de Nueva recepción, paso 1», artboard «Nueva recepción · paso 1»). No cambian el modelo de datos, las validaciones del servidor (`startReceptionSchema`, `customerFormSchema`, `bikeFormSchema`) ni los pasos 2 a 4. La orden se sigue creando en este paso (`startReception`); solo cambia la etiqueta del botón.

Decisiones de la sesión coordinadora, registradas como **BG-D61** en `blueprints/bike-garage/blueprint.md` §20.3:

- La página `/taller/recepcion/nueva` tiene un `<script>` de página (no es isla, `taller-ui.md` se actualiza): modo de cliente sin recargar, búsqueda en vivo, formato de RUT al salir, validación al salir y al continuar, confirmación de «Cancelar». **Sin JavaScript la página funciona igual** con formularios GET/POST y parámetros de URL.
- Búsqueda en vivo por un endpoint GET JSON del área, `src/pages/taller/recepcion/clientes.ts`, con sesión → `can(reception.perform)` → zod → `src/server/taller/reception-search.ts`. Filtrado por `branch_id`.
- `ReceptionSteps.astro` es compartido: el estilo nuevo rige en los cuatro pasos (mismo texto accesible «1 Cliente y bicicleta», etc.). Acepta una prop opcional `hrefs` para los pasos completados; los pasos 2 a 4 no se tocan y no la pasan todavía.
- Obligatorios: los que ya exige el servidor (nombre, teléfono, marca, modelo, tipo y servicio solicitado). Las instrucciones proponen nombre, teléfono, marca y tipo; modelo y servicio siguen obligatorios porque el servidor no cambia. Andrés lo confirma.
- Andrés autoriza ajustar solo estas afirmaciones de pruebas existentes: el botón «Crear orden» → «Continuar al checklist» en `e2e/recepcion-inicio.spec.ts`, `e2e/recepcion-checklist.spec.ts`, `e2e/recepcion-completa.spec.ts`, `e2e/lineas-guardar-cambios.spec.ts` y `e2e/firma-rotacion.spec.ts`; y en `tests/integration/recepcion-sin-bici-default.test.ts`, «Bicicleta nueva» → «Otra bicicleta» y «Elige la bicicleta o marca «Bicicleta nueva»» → «Elige la bicicleta o marca «Otra bicicleta»». Ningún otro valor esperado cambia.

## Lee antes

`AGENTS.md`, `CLAUDE.md`; `.claude/rules/taller-ui.md`, `.claude/rules/ui-design.md`, `.claude/rules/server-api.md`, `.claude/rules/taller-domain.md`, `.claude/rules/e2e.md`. Código: `src/pages/taller/recepcion/nueva.astro`, `src/components/taller/{ReceptionSteps,Card,PageHeader}.astro`, `src/styles/taller-components.css`, `src/styles/tokens.css`, `src/server/taller/{orders,search,customers,bikes}.ts`, `src/lib/rut.ts`, `normalizePhone` en `src/server/api/handlers.ts`, `src/pages/taller/compras/factura/index.astro` (ejemplo del único `<script>` de página actual), `e2e/recepcion-inicio.spec.ts`, `tests/integration/recepcion-sin-bici-default.test.ts`.

## Reglas decididas

| Tema | Regla |
|---|---|
| Encabezado | `PageHeader` con `h1` «Nueva recepción» y a la derecha (slot `actions`) `<p>` «Paso 1 de 4 · Cliente y bicicleta» |
| Pasos | `<ol>` de 4 columnas iguales; barra superior 4px (`--accent` actual y completados, `--rule` pendientes), número en círculo de 24px y nombre; `aria-current="step"` en el actual; completados con `href` son `<a>`, pendientes texto |
| Modo de cliente | Control segmentado con dos `<button type="submit" name="modo" value="existente|nuevo" aria-pressed>` dentro de un form GET (sin JS recarga con `?modo=`; con JS cambia en el lugar y actualiza la URL con `history.replaceState`). Solo un modo visible. Inicial «Ya es cliente» con foco en el buscador (`autofocus` solo si no hay cliente, reserva ni error) |
| Reserva con cliente nuevo | Si la reserva trae datos de un cliente que no existe (`prefill`), el modo inicial es «Cliente nuevo» con los datos precargados (el spec `recepcion-inicio` lo espera) |
| Ya es cliente | `type="search"` «Buscar por nombre, teléfono o RUT» + botón «Buscar» en la misma fila (form GET `q`, funciona sin JS). Con JS: desde 3 caracteres y 250 ms de espera, `fetch` a `/taller/recepcion/clientes?q=`, lista `role="list"` bajo el campo con nombre, teléfono y bicicletas; cada resultado es un enlace a `?cliente=<id>` (y `&reserva=` si hay). Región `aria-live="polite"` con el conteo |
| Sin resultados | «No encontramos a ese cliente» + botón/enlace «Registrar cliente nuevo» → `?modo=nuevo&desde=<q>`; el servidor copia `desde` al campo según `normalizeRut` → RUT, `normalizePhone` → teléfono, si no → nombre |
| Cliente elegido | La tarjeta se resume en una fila: nombre, teléfono y «Cambiar» (enlace a la página sin `cliente`, conservando `reserva`) |
| Cliente nuevo | Grilla 2 columnas: Nombre, Teléfono, «Correo (opcional)», «RUT (opcional)». Sin asteriscos. Teléfono `type="tel" inputmode="tel"`, placeholder `+56 9 1234 5678`, ayuda «Celular chileno, por ejemplo +56 9 1234 5678». RUT: al salir se formatea con `formatRut(normalizeRut())` (de `src/lib/rut.ts`, que no importa nada del servidor) y si no valida muestra «Revisa el RUT: el dígito verificador no coincide.». Correo `type="email"` |
| Bicicleta | `h2` «Bicicleta» fuera de la grilla. Si el cliente tiene bicis: `fieldset` «¿Qué bicicleta trae?» con radios por bici + «Otra bicicleta» (`value="nueva"`), ninguno marcado al inicio; los campos de bici nueva se muestran con «Otra bicicleta» (sin JS siempre visibles). Fila 1 Marca y Modelo; fila 2 `fieldset` «Tipo de bicicleta» con 5 radios nativos ocultos visualmente dentro de `label` con forma de botón en una sola fila (MTB, Ruta, Gravel, Urbana, E-bike); marcado: fondo `--ink`, texto `--on-ink`; foco visible en la etiqueta |
| Datos opcionales | `<details>` con `<summary>` «Agregar color, talla y número de serie (opcional)»: Color, Talla, Año (`inputmode="numeric"`), Número de serie, Kilometraje (`inputmode="numeric"`) en 3 columnas; se envían como `color`, `size`, `year`, `serialNumber`, `kmNoted` dentro de `bike` (ya los acepta `bikeFormSchema`). Abierto si alguno trae valor o error |
| Servicio solicitado | Tarjeta propia a ancho completo, `textarea` 4 filas, ayuda «Qué pide el cliente y qué falla nota, en sus palabras. El detalle de servicios se elige en el paso 2.» unida con `aria-describedby` |
| Acciones | Izquierda enlace «Cancelar» (`/taller`; con JS, si hay datos escritos, `confirm("¿Salir sin guardar? Se pierden los datos escritos.")`). Derecha único `.btn` «Continuar al checklist». Barra `position: sticky; bottom: 0` con fondo `--ground` y borde superior `--rule` por debajo de 1024px |
| Validación | Servidor igual que hoy. Con JS: `novalidate` en el form, valida al salir de cada campo y al continuar (no al escribir) con las mismas reglas visibles (obligatorio, teléfono chileno, RUT, correo); mensaje bajo el campo `<p class="field-error" id="<campo>-error">` con ícono SVG `aria-hidden` y texto `--ink`, borde del campo 2px `--status-blocking-ink`, `aria-invalid` + `aria-describedby`. Al continuar con errores, foco al primer campo con error. El aviso general del servidor queda `role="alert"` arriba del form |
| Estilos | Contenedor `max-width: 880px`; tarjetas `--surface`, borde 1px `--rule`, `--radius-card`, relleno 24px, 24px entre tarjetas. Campos 48px de alto, borde 1px `--field-border`, `--radius-control`, texto 16px; etiquetas 14/20 peso 600. Foco: `outline: 2px solid var(--focus); outline-offset: 2px`. < 640px todas las grillas a 1 columna (los 5 tipos pueden envolver). Solo variables de `tokens.css`; ningún hex nuevo; `prefers-reduced-motion` respetado |

## Qué hacer, archivo por archivo

- `src/server/taller/reception-search.ts` (nuevo): `export const receptionSearchSchema` (zod: string trim min 3 max 80) y `export async function searchReceptionCustomers(db: AppDb, actor: SessionUser, q: string): Promise<ReceptionCustomerHit[]>` — mismo filtro que `searchTaller` (RUT, teléfono o nombre `ilike` escapado), `eq(customers.branchId, actor.branchId)`, sin `voided` si aplica, máx. 8, con sus bicis (`brand`, `model`, `bikeType`) en una segunda consulta filtrada por sucursal. Devuelve `[]` sin `can(actor.role, "reception.perform")`. Reutiliza/exporta el filtro de `search.ts` en lugar de copiarlo si se puede sin cambiar firmas exportadas existentes. Teléfono sale formateado para mostrar.
- `src/pages/taller/recepcion/clientes.ts` (nuevo): `GET` → `requireAdmin` (401 JSON sin sesión) → `can(reception.perform)` (403) → `receptionSearchSchema` (400) → JSON `{ customers }`, `cache-control: no-store`.
- `src/pages/taller/recepcion/nueva.astro`: mismo flujo POST, mismas respuestas y redirecciones; agrega `modo`, `desde`, las cinco extras de bici; marcado nuevo en componentes. < 400 líneas.
- `src/components/taller/reception/` (nuevo): `CustomerCard.astro`, `BikeCard.astro`, `ServiceCard.astro`, `ReceptionActions.astro`, `FormField.astro` (etiqueta, ayuda, error), `ReceptionStartScript.astro` (el `<script>`), y `reception-start.css` (o `<style is:global>` bajo `.taller .reception-start`). No importan `src/server/**` (sí `src/lib/rut.ts` en el script).
- `src/components/taller/ReceptionSteps.astro`: diseño nuevo + prop opcional `hrefs?: Partial<Record<1|2|3|4, string>>`.
- `.claude/rules/taller-ui.md`: la recepción paso 1 tiene el segundo `<script>` de página del área (progresivo).
- `blueprints/bike-garage/blueprint.md` §20.3: fila **BG-D61** con el formato de BG-D60.

## No cambiar

Esquema, `drizzle/`, `startReceptionSchema`, `startReception`, `customerFormSchema`, `bikeFormSchema`, `searchTaller` (firma y resultado), páginas de los pasos 2 a 4, `global.css`, `tokens.css`, otras pruebas. Ninguna isla nueva.

## Pruebas (primero)

- `tests/integration/reception-search.test.ts` (nuevo, pglite): busca por nombre, teléfono y RUT; devuelve bicis; no devuelve clientes de otra sucursal; `< 3` caracteres → error de esquema.
- `tests/integration/recepcion-rediseno.test.ts` (nuevo, mismo patrón de render que `recepcion-sin-bici-default.test.ts`): `h2` «Bicicleta» no está dentro de `.fields`; botón «Continuar al checklist»; `?modo=nuevo&desde=+56911112222` precarga teléfono y `desde=12.345.678-5` el RUT; con cliente elegido aparece «Cambiar» y «Otra bicicleta»; el POST con `color`, `size`, `year`, `serialNumber`, `kmNoted` los guarda en `bikes`.
- `e2e/recepcion-rediseno.spec.ts` (nuevo, tablet 768px): cliente existente del seed buscado en vivo, elegido, bici registrada elegida, sin escribir sus datos, llega a `/recepcion`; recorrido solo con teclado (Tab/Espacio/Enter) de cliente nuevo; continuar vacío lleva el foco al primer campo con error y marca `aria-invalid`.
- Ajustes autorizados listados arriba, y nada más.

## Verificación

`pnpm format && pnpm check && pnpm test && pnpm build`. La sesión coordinadora corre `pnpm gate` completo (con Postgres local) y revisa en 768px y 390px.

## Reporte

Archivo por archivo, pruebas nuevas, y cualquier desviación del encargo con su motivo.

## Revisión de la sesión coordinadora (06-12-2026)

El constructor (subagente; Codex no estaba disponible en la sesión en la nube) dejó el modo inicial en «Cliente nuevo» para no tocar dos specs. La coordinadora lo devuelve a «Ya es cliente», como pide el diseño, y agrega un toque en «Cliente nuevo» en `e2e/recepcion-inicio.spec.ts` (mecánico) y `e2e/firma-rotacion.spec.ts` (`createOrder`), consecuencia directa del diseño aprobado. El endpoint de búsqueda responde 422 `validation_error` (no 400), como manda `server-api.md`.
