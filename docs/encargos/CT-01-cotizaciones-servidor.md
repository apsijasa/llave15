Cotizaciones sin orden, parte 1: esquema, servidor y conversión en la recepción

## Contexto y autorización (Andrés, 28-nov)

Hoy la única cotización es el correo de la orden (decisión 50, `src/server/taller/quotes.ts`, `quoteEmail` en `src/server/email/order-templates.ts`): exige una orden con la bici ya recibida. Un cliente que pregunta precio y no deja la bici no tiene dónde quedar. La pregunta 2 de `blueprints/roadmap/dashboard-financiero.md` y la fila "Cotizaciones sin orden de trabajo" de `blueprints/vector-taller-f2/FASE2.md` §2.5 seguían "por definir". Andrés decidió el 28-11-2026:

- **Cliente:** se busca o se crea en la ficha de clientes que ya existe (`customers`), con las mismas reglas de duplicado.
- **Envío:** correo con la marca del taller, como la cotización de la orden, más una página para imprimir. Sin enlace público ni token.
- **Conversión:** cuando el cliente trae la bici, la recepción elige la cotización y sus líneas pasan a la orden nueva con los mismos precios; la cotización queda ligada a la orden.
- **Validez:** 15 días por defecto, editable al crearla. Vencida, no se convierte ni se edita.

Este encargo (CT-01) hace el esquema y todo `src/server/**`, sin páginas. CT-02 hace las pantallas, el menú, la prueba de tablet y la documentación. En la interfaz se llama "Cotización"; en el código, `estimate`, para no confundirla con `quotes.ts` (el correo de la orden), que no cambia.

La decisión BG-D59 la registra CT-02.

## Lee antes

`AGENTS.md`; `.claude/rules/database.md`; `.claude/rules/server-api.md`; `.claude/rules/taller-domain.md`; `src/server/taller/sales.ts` (numeración `VM-00001` con `branches.next_sale_number`); `src/server/taller/items.ts` (esquemas de precio y cantidad, `insertCatalogItem`); `src/server/taller/catalog.ts` (`getService`, `priceFor`); `src/server/taller/part-stock.ts` (`addProductPartItem`, `insertPart`, `moveItemStock`, `StockFailure`); `src/server/taller/order-totals.ts` (`recomputeOrderTotals`, régimen `final`/`neto`); `src/server/taller/order-creation.ts` (`allocateNewOrder`); `src/server/taller/orders.ts` (`startReceptionSchema`, `startReception`, `ReceptionError`); `src/server/taller/customers.ts`; `src/server/taller/quotes.ts` y `src/server/email/order-templates.ts` (patrón de envío con `NotifyDeps`, `emailBrand`, `senderFor`, `sendShopCopy`); `src/server/taller/paging.ts`; `src/server/db/schema-goals.ts` (último archivo de la cadena).

## No negociables que tocan este encargo

- Regla de código 5: toda entrada externa pasa por zod antes de tocar `src/server/**`.
- No negociables 8 y 20: `branch_id` NOT NULL en las dos tablas nuevas; ninguna consulta sin el `branch_id` del actor; prueba de dos talleres.
- No negociable 9: nada se borra. Una línea quitada y una cotización anulada se marcan con `voided_at`.
- No negociable 12: el mecánico no entra (sin permiso en todo); los precios los fija el catálogo o quien tiene `estimates.manage`.
- No negociable 14: el stock solo cambia por `applyStockMovement`. La cotización **no** mueve stock; solo la conversión, dentro de la transacción de la recepción.
- No negociable 17: la cotización no guarda ni devuelve costos. Al convertir, `unit_cost_clp` se congela desde el producto como en `insertPart`.
- No negociable 18: el régimen de la cotización se fija al crearla y no cambia; la orden mantiene la regla de `allocateNewOrder`.
- Regla de código 6: el correo va después del commit, nunca dentro de la transacción.
- Regla de código 13: un error descubierto dentro de la transacción después de escribir se lanza (error centinela) y se traduce afuera.
- Regla de código 14: ningún dato de un taller en `src/`.
- No negociables 2, 4 y 5: no editar `drizzle/` a mano (solo `pnpm db:generate`), no migrar, no commitear secretos ni `.env`.
- Archivos < 400 líneas, funciones < 50; `now` por parámetro, nunca `new Date()` en `src/server/**`.

## Rama y reparto

Rama `feat/cotizaciones`, sobre el último commit (árbol limpio). Pruebas primero, en rojo. Corre `pnpm db:generate` una vez después de escribir el esquema y anota el archivo generado: debe ser `drizzle/0051_*.sql` (o el siguiente libre), con solo `ALTER TABLE branches ADD COLUMN next_estimate_number`, `CREATE TABLE estimates`, `CREATE TABLE estimate_items`, sus índices, CHECK y FK. Si propone tocar otra tabla, detente y reporta. **No** corras `pnpm db:migrate`, `db:check`, `test:tablet`, `smoke` ni `gate` (sin red). Cierre: `pnpm format && pnpm check && pnpm test && pnpm build` en verde; sin commits ni push. Claude migra la base dev, corre `pnpm gate` y commitea: `feat: store standalone quotes and convert them at reception`.

## Reglas de negocio decididas

| Tema | Regla |
|---|---|
| Qué es | Una cotización suelta por sucursal, numerada `COT-00001`, con un cliente de la ficha, un tipo de bici y líneas con precio. No es una orden: no toca stock, caja, pagos ni indicadores. |
| Permiso | Acción nueva `estimates.manage` en `src/server/auth/permissions.ts` = `staff` (dueño, administración, recepción). Toda función de este encargo empieza con `can(actor.role, "estimates.manage")`; sin permiso, `{ ok: false, code: "forbidden" }` (las que escriben) o `null` (las que leen), sin tocar filas. El mecánico no tiene acceso. |
| Número | `branches.next_estimate_number integer not null default 1`, asignado con el mismo `update … set next = next + 1 returning next - 1` que las ventas, dentro de la transacción de creación. `formatEstimateNumber(n)` → `COT-00001` (cinco dígitos, como `formatSaleNumber`). |
| Cliente | `customer_id` obligatorio. `createEstimate` recibe `customerId` (de la sucursal del actor) **o** `customer` (`customerFormSchema`), igual que `startReceptionSchema`; un cliente nuevo pasa por `findDuplicates` e `insertCustomer`, con el mismo resultado `duplicate` que la recepción. |
| Bici | `bike_type` obligatorio (uno de `BIKE_TYPES`), porque el precio del catálogo depende de él. `bike_label` texto opcional (marca y modelo), 0 a 120 caracteres, vacío → `null`. No se crea fila en `bikes`. |
| Régimen y totales | `pricing_mode` se copia de `branches.new_order_pricing_mode` al crear y nunca cambia. `subtotal_clp`, `vat_clp` y `total_clp` se recalculan desde las líneas vigentes dentro de cada transacción que las cambia, con la misma regla que `recomputeOrderTotals` (en `neto`: subtotal = Σ líneas, `vat = vatOfNet(subtotal)`, total = subtotal + vat; en `final`: la regla actual de las órdenes en `final`). Extrae la aritmética a una función pura si hace falta; no cambies `order-totals.ts`. |
| Líneas | Tres tipos, en `estimate_items`: **servicio** del catálogo (`service_id`, descripción = nombre del servicio, precio = `priceFor(serviceId, bikeType)`, `no_price` si no tiene, `estimated_minutes` del servicio); **producto** del inventario activo y con `for_sale = true` (`product_id`, descripción = nombre, precio con la misma regla de régimen que `insertPart`: `neto` → `price_clp`, `final` → `grossOfNet(price_clp)`; sin mover stock); **repuesto** en texto libre (descripción de 2 a 200 caracteres, precio entero). Cantidad 1 a 100 y precio 0 a 10.000.000, con los mismos mensajes de `items.ts`. El precio queda congelado en la línea. Quitar una línea la marca con `voided_at`/`voided_by`. |
| Validez | `valid_until date` = hoy local + días. Días por defecto `ESTIMATE_VALIDITY_DAYS = 15` en `src/server/taller/rules.ts`; al crear se aceptan de 1 a 90. Vencida = `valid_until < localToday(now)`; se calcula, no se guarda. |
| Estados | Guardados: `vigente`, `convertida`, `anulada` (CHECK). Para mostrar, `estimateDisplayStatus(row, today)` devuelve además `vencida` cuando está `vigente` y vencida. Etiquetas en `rules.ts`: Vigente, Vencida, Convertida, Anulada. |
| Edición | Agregar o quitar líneas y cambiar `notes` (0 a 1000 caracteres) solo si está `vigente` y no vencida; si no, `{ ok: false, code: "not_editable" }` sin escribir. Toda escritura bloquea la fila de la cotización con `select … for update` antes de validar el estado. |
| Anular | Solo `vigente` (vencida o no). Motivo de 3 a 300 caracteres. Marca `status = anulada`, `voided_at`, `voided_by`, `void_reason`. Nunca se borra una fila. |
| Envío por correo | `sendEstimate(db, actor, id, now, deps)` con `deps: NotifyDeps`, como `quotes.ts`. Requiere `vigente`, no vencida, al menos una línea vigente y cliente con correo (`not_editable`, `no_items`, `no_email`). En una transacción corta guarda `last_sent_at = now` y `recordAudit` `estimate.sent` con `{ totalClp, items }` (cantidad de líneas). Después del commit: correo al cliente con `estimateEmail` (marca y remitente de `emailBrand`/`senderFor` del perfil de la sucursal, `Reply-To` del taller) y `sendShopCopy`. Un fallo de envío devuelve `send_failed` y se registra con `log` sin correo ni teléfono; la auditoría ya escrita se queda. |
| Correo | `estimateEmail` en `src/server/email/estimate-templates.ts` (nuevo): asunto `Cotización COT-00012 · <Taller>`; cuerpo con el primer nombre del cliente, la bici (tipo y `bike_label`), las líneas (descripción, cantidad, precio unitario, total de línea), neto, IVA y total si el régimen es `neto` (solo total si es `final`), "Válida hasta el <fecha larga es-CL>", las notas si hay y los datos de contacto del perfil del taller. Pie `Gestionado con Llave 15`. Sin enlaces de seguimiento ni tokens. Texto y HTML, como `quoteEmail`. |
| Conversión | En la recepción. `startReceptionSchema` acepta `estimateId: uuid \| null` (por defecto `null`). Con `estimateId`, el input debe traer `customerId` (no `customer`) igual al `customer_id` de la cotización. En la **misma transacción** de `startReception`, después de crear la orden: bloquear la cotización `for update`; exigir `vigente`, no vencida y de la sucursal del actor (si no, `estimate_unavailable`); exigir que el `pricing_mode` de la orden recién creada sea el de la cotización (si no, `pricing_mode_changed`); copiar cada línea vigente a `work_order_items` con `origin = inicial` y **el mismo `unit_price_clp`**, aunque el catálogo haya cambiado o la bici recibida sea de otro tipo: servicio con `service_id` y `estimated_minutes`; repuesto de texto libre sin producto; producto con `product_id` y `unit_cost_clp` = costo actual del producto (bloqueado `for update`, activo y `for_sale`; si no, `product_unavailable`), descontando stock con `applyStockMovement` `consumo_orden` y `referenceKind: "work_order_item"`, como `moveItemStock` (`out_of_stock` si falta). Luego `recomputeOrderTotals`, marcar la cotización `convertida` con `work_order_id` y `converted_at`, y `recordAudit` `estimate.converted` con `{ workOrderId, number }`. Cualquier fallo se lanza como `ReceptionError` y revierte **toda** la recepción: no queda orden, cliente nuevo, línea ni movimiento. Una cotización se convierte una sola vez (índice único parcial sobre `work_order_id`). |
| Mostrar en la orden | `estimateForOrder(db, actor, orderId)` → `{ id, number } \| null`, para que CT-02 muestre "Desde la cotización COT-00012". |
| Auditoría | Acciones nuevas en el tipo de `src/server/taller/audit.ts`: `estimate.created`, `estimate.item_added`, `estimate.item_voided`, `estimate.updated`, `estimate.voided`, `estimate.sent`, `estimate.converted`. `entity: "estimate"`. Sin datos personales en `details`. |

## Esquema

`src/server/db/schema.ts`: en `branches`, `nextEstimateNumber: integer("next_estimate_number").notNull().default(1)` junto a `nextSaleNumber`. Nada más en ese archivo.

`src/server/db/schema-estimates.ts` (nuevo, archivo dieciocho de la cadena; importa de `./schema.ts`, `./schema-taller.ts`, `./schema-inventory.ts` y `./schema-orders.ts`, y usa los mismos ayudantes de columnas que esos archivos):

- `estimates`: `id uuid` pk `defaultRandom()`; `branch_id` NOT NULL FK `branches` restrict; `number integer not null`; `customer_id` NOT NULL FK `customers` restrict; `bike_type text not null`; `bike_label text`; `notes text`; `pricing_mode text not null`; `subtotal_clp`, `vat_clp` y `total_clp integer not null default 0`; `valid_until date not null`; `status text not null default 'vigente'`; `last_sent_at`; `work_order_id uuid` FK `work_orders` restrict; `converted_at`; `voided_at`, `voided_by` FK `users`, `void_reason text`; `created_by` NOT NULL FK `users`; `created_at`, `updated_at`. Índices: único `uq_estimates_branch_number (branch_id, number)`; único parcial `uq_estimates_work_order (work_order_id) where work_order_id is not null`; `idx_estimates_branch_created (branch_id, created_at)`; `idx_estimates_customer (customer_id)`. CHECK: `estimates_status_check` (`vigente`, `convertida`, `anulada`); `estimates_bike_type_check` (los valores de `BIKE_TYPES`); `estimates_pricing_mode_check` (`final`, `neto`); `estimates_totals_check` (los tres ≥ 0); `estimates_converted_check` (`(status = 'convertida') = (work_order_id is not null and converted_at is not null)`); `estimates_voided_check` (`(status = 'anulada') = (voided_at is not null)`).
- `estimate_items`: `id`; `branch_id` NOT NULL FK; `estimate_id` NOT NULL FK `estimates` restrict; `kind text not null` (`servicio`, `repuesto`); `service_id` FK `services`; `product_id` FK `products`; `description text not null`; `quantity integer not null default 1`; `unit_price_clp integer not null`; `estimated_minutes integer not null default 0`; `voided_at`, `voided_by`; `created_by`; `created_at`, `updated_at`. Índice `idx_estimate_items_estimate (estimate_id)`. CHECK: tipo; `quantity between 1 and 100`; `unit_price_clp >= 0 and estimated_minutes >= 0`; `estimate_items_service_check` (`service_id is null or kind = 'servicio'`); `estimate_items_product_check` (`product_id is null or kind = 'repuesto'`).
- `export const estimateTables = [estimates, estimateItems] as const;` y `...estimateTables` en `scripts/db-check.ts` después de `...goalTables`.

## Qué hacer, archivo por archivo

- `src/server/auth/permissions.ts`: acción `estimates.manage` = `staff`.
- `src/server/taller/rules.ts`: `ESTIMATE_VALIDITY_DAYS = 15`, `ESTIMATE_MAX_VALIDITY_DAYS = 90`, `ESTIMATE_STATUSES`, `ESTIMATE_STATUS_LABELS` (incluye `vencida`).
- `src/server/taller/audit.ts`: solo las siete acciones nuevas.
- `src/server/taller/estimate-rules.ts` (nuevo, puro): `formatEstimateNumber`, `estimateValidUntil(today, days)`, `isEstimateExpired(validUntil, today)`, `estimateDisplayStatus(row, today)`, `estimateTotals(lines, mode)`.
- `src/server/taller/estimates.ts` (nuevo): `createEstimateSchema`; `createEstimate(db, actor, input, now)` → `{ ok: true, estimateId, number }` o `forbidden | validation_error | not_found | duplicate`; `getEstimate(db, actor, id, now)` → `{ estimate, customer: { id, name, email }, lines, displayStatus, canEdit } | null`; `listEstimates(db, actor, { status, page }, now)` con `paging.ts` (filtros `vigente`, `vencida`, `convertida`, `anulada`, `todas`; orden por `created_at` descendente; con el nombre del cliente y el total); `updateEstimateNotes`; `voidEstimate(db, actor, id, { reason }, now)`.
- `src/server/taller/estimate-items.ts` (nuevo): `addEstimateService`, `addEstimateProduct`, `addEstimatePart`, `voidEstimateItem`, cada una `(db, actor, estimateId | itemId, input, now)`, en una transacción con bloqueo, recálculo de totales y auditoría.
- `src/server/taller/estimate-send.ts` (nuevo): `sendEstimate`.
- `src/server/email/estimate-templates.ts` (nuevo): `estimateEmail`.
- `src/server/taller/estimate-convert.ts` (nuevo): `prefillFromEstimate(db, actor, id, now)` → `{ estimateId, number, customerId, bikeType, requestedService } | null` (`null` si no es convertible; `requestedService` = las descripciones de las líneas vigentes separadas por coma, máximo 2000 caracteres) y `convertEstimateIntoOrder(tx, actor, estimateId, order, now)`, que lanza `EstimateConversionError` con su código.
- `src/server/taller/part-stock.ts`: exporta un ayudante que inserta una línea de producto con un precio dado y descuenta stock dentro de una transacción ajena (por ejemplo `insertProductPartWithPrice(tx, actor, order, product, quantity, unitPriceClp, now)`), reutilizando `insertPart` y `moveItemStock`. `addProductPartItem` conserva exactamente su comportamiento y su firma.
- `src/server/taller/orders.ts` tiene 399 líneas. Mueve `startReceptionSchema`, `ReceptionInput`, `ReceptionFailure`, `ReceptionResult` y `ReceptionError` a `src/server/taller/reception-input.ts` (nuevo) y reexpórtalos desde `orders.ts` con los mismos nombres, para que ningún import existente cambie. Luego agrega `estimateId` al esquema, sus dos refinamientos (con `estimateId`, `customerId` obligatorio y `customer` prohibido) y la llamada a `convertEstimateIntoOrder` dentro de la transacción de `startReception`, traduciendo `EstimateConversionError` a `ReceptionError`. `ReceptionFailure` suma `estimate_unavailable`, `pricing_mode_changed`, `product_unavailable` y `out_of_stock`. Sin `estimateId`, `startReception` se comporta igual que hoy.

## No cambiar

`quotes.ts`, `order-templates.ts`, `order-totals.ts`, `items.ts`, el comportamiento y la firma de `addProductPartItem`, `startReception` sin `estimateId`, los indicadores, ninguna página ni componente, ninguna prueba existente y nada de `drizzle/` salvo lo generado.

## Pruebas (primero, verlas fallar)

- `tests/unit/estimate-rules.test.ts`: número `COT-00001`; validez de 15 días y límites 1 y 90; vencida al día siguiente de `valid_until` y no el mismo día; estado mostrado; totales `final` y `neto` iguales a los de una orden con las mismas líneas.
- `tests/integration/estimates.test.ts` (PGlite, como `income-goals.test.ts`): mecánico → `forbidden`/`null` en todo; números correlativos por sucursal; cliente existente, cliente nuevo y `duplicate`; servicio con precio por tipo de bici y `no_price`; producto `for_sale` con precio por régimen, producto sin `for_sale` → `not_found`, y `stock_qty` sin cambio; repuesto libre; quitar una línea marca `voided_at` y recalcula; vencida → `not_editable`; anular con motivo y `not_editable` después; ninguna función devuelve claves de costo (`cost_clp`, `unit_cost_clp`) para ningún rol; auditoría de cada acción.
- `tests/integration/estimate-send.test.ts`: transporte falso; `no_email`, `no_items`, vencida; asunto y cuerpo con el nombre del taller del perfil, y neto/IVA/total en `neto`; copia al taller; `last_sent_at` y auditoría; el transporte no corre dentro de la transacción.
- `tests/integration/estimate-convert.test.ts`: `startReception` con `estimateId` crea la orden con las líneas y los precios de la cotización aunque el precio del catálogo haya cambiado después; la línea de producto descuenta stock y congela el costo; la cotización queda `convertida` con `work_order_id`; segunda conversión → `estimate_unavailable`; vencida → `estimate_unavailable`; otro cliente → rechazo sin escribir; régimen de la sucursal cambiado → `pricing_mode_changed`; `out_of_stock` → no queda orden, cliente, línea ni movimiento; `prefillFromEstimate`; `estimateForOrder`.
- `tests/integration/estimates-isolation.test.ts` (`seedTwoShops`): ninguna función lee, edita, envía ni convierte una cotización del otro taller; los números son independientes por sucursal.

## Documentación (en este pase, por el esquema)

`CLAUDE.md`, `AGENTS.md` y `.claude/rules/database.md`: la cadena de esquema pasa a dieciocho archivos (`← schema-estimates.ts` con `estimates` y `estimate_items`, `branch_id` NOT NULL, BG-D59) y `estimateTables` en `db-check.ts`. El resto de la documentación la hace CT-02.

## Reporte

Archivo por archivo, el SQL generado completo, la salida de `pnpm check`, `pnpm test` y `pnpm build`, y cualquier archivo fuera de esta lista que hayas necesitado tocar (si hace falta uno, detente y pregunta antes).
