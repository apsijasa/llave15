---
description: Lógica de dominio del taller y capa de almacenamiento de imágenes
paths:
  - "src/server/taller/**"
  - "src/server/storage/**"
---

# Dominio del taller

- Cada función recibe `db: AppDb` (una transacción de Drizzle también lo es), el usuario de la sesión (`actor: SessionUser`) cuando hay autoría, y `now: Date`. Nunca `new Date()` ni `Date.now()` dentro de la lógica.
- Toda consulta filtra por `actor.branchId`; toda fila nueva lleva ese `branch_id`. También las lecturas de reservas (`bookings`, `booking_blocks`, `booking_bikes`) desde el tablero, los indicadores, la recepción desde reserva y los avisos. Las tareas sin actor recorren `activeShopScopes` y procesan cada taller con su alcance.
- El permiso se revisa al comienzo de cada función que escribe, con `can(actor.role, …)`; sin permiso devuelve `{ ok: false, code: "forbidden" }` sin tocar filas.
- Nunca se borra una orden, línea, accesorio, componente, aprobación, foto, venta, compra, gasto ni movimiento de caja: se marcan con `voided_at`/`voided_by` (y motivo cuando la pantalla lo pide).
- `total_clp` y `estimated_minutes` se recalculan desde las filas con `recomputeOrderTotals` (`order-totals.ts`, reexportado por `items.ts`) y `paid_clp` con `recomputePaid` (`payments.ts`), dentro de la misma transacción que cambia líneas o pagos.
- Régimen de precios: `work_orders.pricing_mode` se fija al crear la orden (`allocateNewOrder` en `order-creation.ts`, desde `branches.new_order_pricing_mode`) y nunca cambia. En `neto`, `subtotal_clp` = suma de líneas vigentes, `vat_clp = vatOfNet(subtotal)`, `total_clp = subtotal + vat`; en `final`, el cálculo de siempre. `total_clp` es siempre el monto a cobrar. La tasa vive en `VAT_RATE_PERCENT` (`rules.ts`).
- Stock: solo `applyStockMovement` (`stock.ts`) cambia `products.stock_qty`, bajo `select … for update`; un consumo que dejaría stock negativo devuelve `out_of_stock`. Las compras recalculan el costo promedio ponderado. Un repuesto ligado a producto congela `unit_cost_clp`; anular la línea revierte el stock con un movimiento `anulacion`.
- **Uso interno (F2-D35).** `products.for_sale = false`: sin precio de venta, fuera de la venta de mostrador y de los repuestos de la orden; el consumo se registra con `recordInternalUse` (`products.ts`) como `ajuste` negativo `Uso en taller`.
- Caja: todo pago, venta, gasto o devolución en efectivo consulta `requireOpenCashSession` (`cash.ts`) dentro de su transacción: interruptor apagado → como antes; habilitado sin sesión abierta → `cash_closed` sin escribir; con sesión → la fila lleva `cash_session_id` y se crea el `cash_movements` en la misma transacción. Anular algo cuya sesión ya cerró → `cash_session_closed`.
- Orden de locks: las filas de `branches`, y las de `products` y `users` que referencian otras tablas, con `.for("no key update")` (un `for update` choca con el `key share` de cada insert que las referencia); primero la orden o la venta, después la sesión de caja, después los productos ordenados por id. Las páginas leen el estado de la caja con `cashStatus` (sin transacción); `requireOpenCashSession` es solo para escribir. La guardia `tests/unit/lock-order.test.ts` lo fija.
- Un error descubierto dentro de una transacción después de escribir se lanza (error centinela) y se traduce a `{ ok: false, code }` fuera de ella: devolverlo no revierte.
- Todo cambio de estado valida `ORDER_TRANSITIONS` de `rules.ts` y escribe historial con `recordStatusChange` (`orders.ts`). Los saltos que solo ocurren por un flujo (`MANUAL_TRANSITIONS` no los incluye: cierre de recepción, propuesta y respuesta de adicional, control de calidad, entrega) nunca aparecen como botón manual.
- `recordAudit(tx, …)` se llama dentro de la misma transacción del cambio auditado; `details` pasa por `redactDetails`, que quita correos, teléfonos, RUT, tokens y claves (también de proveedores).
- Nada de red, correo ni almacenamiento dentro de una transacción: subir el objeto primero, escribir la fila después; si la fila falla, borrar el objeto. Los correos van después del commit.
- Las claves de almacenamiento las arman `photos.ts`, `reception.ts`, `purchase-import.ts` y `src/server/shops/**` con ids generados por el servidor (`orders/<orderId>/<photoId>-full.jpg`, `-thumb.jpg`, `orders/<orderId>/signature-<recepcion|entrega>-<id>.png`, `shops/<shopId>/logo.png`, `purchases/imports/<id>/documento.(pdf|jpg)`); nunca con texto del usuario.
- Errores esperables se devuelven como `{ ok: false, code }`; solo lo inesperado se lanza.
- Tokens de aprobación e informe: `newShareToken()` y `hashShareToken()` de `share-tokens.ts`; en base solo el hash.
- Constantes del taller (estados, etiquetas, transiciones, checklists, capacidad diaria, ancho de etiqueta, categorías de producto y de gasto, medios de pago, IVA) solo en `src/server/taller/rules.ts`. La configuración de reserva y el perfil de cada taller viven en `shops`.
- Ningún texto para el usuario (correo, asunto, aviso) escribe el nombre del taller literal: lo del cliente usa el perfil del taller (`profileForBranch(db, order.branchId)` y `emailBrand`), con remitente `<Taller> · Llave 15`, `Reply-To` y copias del taller y el pie `Gestionado con Llave 15`; lo del personal, `PLATFORM.name`.
- Los costos existen desde la fase 2 (decisión 55): `cost_clp`, `unit_cost_clp`, `fee_clp` y `net_clp` solo salen de `src/server/**` para roles con `costs.view` (dueño y administración); sin ese permiso un costo con valor se omite (la clave no aparece); un costo `null` de una línea sin producto se deja tal cual (F2-D28). Cada función que los devuelve tiene una prueba de omisión por rol; el mecánico nunca los recibe.

- IA fuera de la biblioteca solo con decisión registrada (F2-D34): el extractor se inyecta, nunca se llama dentro de una transacción, su salida se normaliza y se guarda sin datos del comprador, y la cuota vive en `rules.ts`.
- El agente de WhatsApp (`src/server/agent/**`) solo llama a funciones de este módulo con el `SessionUser` real; ninguna función del dominio sabe que existe. Las escrituras por ese canal son las siete de BG-D62 y pasan por `agent_pending_actions`.
