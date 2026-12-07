Agente de WhatsApp, Etapa W: escrituras de órdenes y reservas con confirmación

## Contexto y autorización (Andrés, 04-dic)

Desde W-03 el agente responde consultas. Andrés decidió (04-12-2026) que en la etapa 1 también **ejecute siete acciones** sobre órdenes y reservas, **siempre con confirmación explícita**: el modelo propone, el servidor valida sin escribir, guarda la propuesta en `agent_pending_actions`, responde con un resumen que termina en "¿Confirmo? Responde SÍ." y el **siguiente** mensaje lo decide el servidor con una expresión regular, nunca el modelo. Nada de pagos, ventas, stock ni precios: la política lo dice si lo piden.

Decisión que rige: **BG-D62** (`blueprints/bike-garage/blueprint.md` §20.3), que nombra las siete escrituras. No negociable 6: este canal no agrega escrituras fuera de esas siete.

## Lee antes

`AGENTS.md`; `.claude/rules/agent.md`; `.claude/rules/taller-domain.md`; `.claude/rules/booking-engine.md`; `.claude/rules/server-api.md`; `src/server/agent/{rules,tool-schema,tools-read,loop,process,inbox,auth-phone,redact,errors}.ts` (W-01 a W-03); `src/server/taller/rules.ts` (`MANUAL_TRANSITIONS`, `isManualTransition`, `ORDER_STATUS_LABELS` o equivalente); `src/server/taller/status.ts` (`changeOrderStatus`, `assignMechanic`, `updateOrderNotes`, `orderNotesSchema`, `listMechanics`, `lockOrder`); `src/server/taller/orders.ts` (`startReception`, `startReceptionSchema`, `customerFormSchema`, `bikeFormSchema`); `src/server/taller/manual-booking.ts` (`manualBookingSchemaFor`, `createManualBooking`, `freeBlocks`); `src/server/admin/agenda.ts` (`applyAdminAction`, `bookingDetail`); `src/server/booking/reschedule-booking.ts` (`rescheduleBooking`); `src/server/booking/rules.ts` (`MAX_BIKES_PER_BOOKING`, `blocksFor`); `src/server/taller/audit.ts`; `tests/integration/manual-booking.test.ts` y `tests/integration/orders.test.ts` (o los que siembren órdenes y reservas: cópiales la siembra).

## No negociables que tocan este encargo

- No negociable 1: `crear_reserva` y `reprogramar_reserva` pasan por `createManualBooking`/`rescheduleBooking`, que ya respetan el índice único y los locks; el agente no inserta reservas.
- No negociable 3: `cancelar_reserva` cambia `status` por `applyAdminAction(…, "cancelar", …)`; nunca borra.
- No negociable 9: nada se borra; `anotar_orden` concatena o reemplaza texto, no elimina filas.
- No negociable 12: el mecánico nunca cambia un precio; aquí no hay herramienta que toque montos, y `changeOrderStatus` ya devuelve `forbidden` según el rol.
- No negociable 20: todo traductor número/código → id filtra por `actor.branchId`; prueba `agent-write-isolation.test.ts`.
- No negociable 4: logs sin teléfonos ni cuerpos; `summary` se guarda en la base (acotado por `branch_id`), no en logs.
- No negociables 2, 4 y 5: no editar `drizzle/`, no migrar, no commitear secretos ni `.env`. Sin esquema.
- Regla de código 6: `describeWriteAction` y `executeWriteAction` no llaman al modelo ni a Meta; los correos de `createManualBooking`/`rescheduleBooking` siguen saliendo después de su commit, como hoy.
- Regla de código 14: nombres del taller por `profileForBranch`.
- Archivos < 400 líneas, funciones < 50; `now` por parámetro.

## Rama y reparto

Rama `feat/agente-whatsapp`, sobre el commit de W-03 (árbol limpio). Pruebas primero, en rojo. Sin esquema. **No** corras `db:migrate`, `db:check`, `test:tablet`, `smoke` ni `gate`. Cierre: `pnpm format && pnpm check && pnpm test && pnpm build` en verde; sin commits ni push (Claude corre `pnpm gate`, prueba con el teléfono real y commitea: `feat: let the WhatsApp agent act on orders and bookings after confirmation (W-04)`).

## Reglas de negocio decididas

| Tema | Regla |
|---|---|
| Proponer | Cuando el modelo llama a una herramienta de `WRITE_TOOLS`, el bucle **se detiene**: `describeWriteAction` valida los args con el `input` zod de la herramienta y comprueba lo que se pueda sin escribir (orden existe y es accesible, transición permitida, mecánico único, hora libre). Si `ok`, `proposeAction` guarda la fila `pending` y la respuesta del turno es `"${summary}\n\n¿Confirmo? Responde SÍ."`; si no, el `{ error: code }` vuelve al modelo como `function_call_output` y el bucle sigue (el modelo explica). |
| Una pendiente | `proposeAction` cancela (`cancelled`, `result_code: "replaced"`) la pendiente anterior del teléfono en la misma transacción antes de insertar la nueva (el índice único lo exige). |
| Resolver | Al llegar un mensaje, **antes** de llamar al modelo, `pendingFor(db, phoneId, now)`. Si hay una `pending` no vencida: `CONFIRM_PATTERN` → `executeWriteAction`, la fila pasa a `confirmed` (o `failed` con `result_code`) y se audita `agent.action_confirmed` con `details: { tool, pendingId, resultCode }`; `CANCEL_PATTERN` → `cancelled`, respuesta "Listo, no hice nada."; **cualquier otro texto** → `cancelled` con `result_code: "superseded"`, y el mensaje se procesa normalmente con el prefijo "Dejé sin hacer la acción anterior.\n\n" delante de la respuesta. Vencida (`expires_at < now`) → `expired` y se procesa normal con el prefijo "La acción anterior venció." |
| Ejecutar | `executeWriteAction` llama a la función del dominio con el `SessionUser` real y traduce `{ ok:false, code }` con `userTextForCode`. Si entre proponer y confirmar cambió el estado (por ejemplo, la transición ya no es válida), el dominio lo rechaza y el texto lo dice; no se reintenta. |
| Textos de confirmación | `summary` en español de Chile, concreto, con los datos que se van a escribir: "Voy a pasar la orden OT-00012 (Juan, Trek Marlin) de En progreso a En pausa, con la nota: «…»." Fechas `dd-mm-aaaa`, horas `HH:mm`. |
| Vencimiento | `expires_at = now + AGENT_PENDING_MINUTES`. |

### Las siete herramientas (`kind: "write"`)

| Herramienta | Args (`strictObject`) | `describe` valida | `execute` llama |
|---|---|---|---|
| `cambiar_estado_orden` | `numero: str`, `estado: enumOf(diagnostico, en_progreso, esperando_repuesto, en_pausa, cancelada)`, `nota: nullable(str)` | `orderIdByNumber`; `isManualTransition(actual, estado)` (si no, `invalid_transition`); `cancelada` exige `can(role, "orders.cancel")` | `changeOrderStatus(db, actor, id, estado, nota, now)` |
| `asignar_mecanico` | `numero: str`, `mecanico: nullable(str)` (nombre o parte; `null` = quitar) | `orderIdByNumber`; `listMechanics` → exactamente una coincidencia (0 → `not_found`, 2+ → `ambiguous` con los nombres en el error) | `assignMechanic(db, actor, id, mechanicId, now)` |
| `anotar_orden` | `numero: str`, `campo: enumOf(diagnosis, observations, notes)`, `texto: str`, `modo: enumOf(agregar, reemplazar)` | `orderIdByNumber`; `texto` ≤ el máximo de `orderNotesSchema` | `updateOrderNotes(db, actor, id, { [campo]: valor }, now)` donde `agregar` = `${actual}\n— ${dd-mm} vía WhatsApp: ${texto}` (sin el actual si estaba vacío) |
| `crear_reserva` | `fecha: str`, `hora: str (HH:mm)`, `nombre: str`, `telefono: str`, `bicicleta: str`, `descripcion: str`, `modo: enumOf(taller, retiro)`, `comuna: nullable(str)`, `direccion: nullable(str)`, `bicis: int 1..MAX_BIKES_PER_BOOKING` | arma el objeto del formulario que espera `manualBookingSchemaFor(scope.config)` (mira sus nombres de campo reales) y lo valida con ese esquema; `freeBlocks(db, fecha, modo, now, bicis, undefined, actor.branchId)` debe contener `hora` (si no, `slot_unavailable`) | `createManualBooking(db, actor, form, now)` |
| `cancelar_reserva` | `codigo: str` | `bookingIdByCode(db, actor, codigo)` (por `branch_id` + `code`); `status === "confirmed"` (si no, `invalid_transition`) | `applyAdminAction(db, id, "cancelar", now, actor, actor.branchId)` |
| `reprogramar_reserva` | `codigo: str`, `fecha: str`, `hora: str` | `bookingIdByCode`; `freeBlocks(db, fecha, modo de la reserva, now, bicis de la reserva, id, actor.branchId)` contiene `hora` | `rescheduleBooking(db, actor, { bookingId, serviceDate: fecha, start: hora }, now)` |
| `recibir_bicicleta` | `cliente: strictObject({ telefono: str, nombre: nullable(str), correo: nullable(str) })`, `bici: strictObject({ marca: str, modelo: str, tipo: str, anio: nullable(int) })`, `servicio: str` | `normalizePhone`; si `findCustomerByPhone` encuentra al cliente, `customerId`, si no exige `nombre` y arma `customer` según `customerFormSchema`; `bike` según `bikeFormSchema` (mira el enum de `tipo` real y devuélvelo en el error si no coincide); valida con `startReceptionSchema` | `startReception(db, actor, input, now)` → orden en `creado`; texto final: "Orden OT-000NN creada. La firma y las fotos se completan en la tablet: /taller/ordenes/<id>/recepcion" |

## Qué hacer

**`src/server/agent/tools-write.ts` (nuevo, < 400 líneas; si no cabe, `tools-write-orders.ts` + `tools-write-bookings.ts` con un `WRITE_TOOLS` que los una):**
- `export const WRITE_TOOLS: readonly ToolDef<unknown>[]`.
- `export type WriteProposal = { tool: string; args: unknown; summary: string }`.
- `describeWriteAction(db, actor, name: string, rawArgs: string, now): Promise<{ ok: true; proposal: WriteProposal } | { ok: false; code: string; detail?: string }>`.
- `executeWriteAction(db, actor, proposal: WriteProposal, now): Promise<{ ok: true; text: string } | { ok: false; code: string }>`.
- `bookingIdByCode(db, actor, code): Promise<{ id; mode; bikeCount; status } | null>`.
- Textos de `summary` con `ORDER_STATUS_LABELS` (o el mapa de etiquetas que exista en `rules.ts`) y nombres por `wrapData` **no** (el resumen va a WhatsApp, no al modelo).

**`src/server/agent/confirm.ts` (nuevo):**
- `pendingFor(db, phoneId, now): Promise<PendingAction | null>` (solo `status = 'pending'`; si está vencida la marca `expired` y devuelve `{ …, expired: true }`).
- `proposeAction(db, identity: AgentIdentity, inboundId: string, proposal: WriteProposal, now): Promise<string>` → transacción (cancelar anterior + insertar) → devuelve el texto `"${summary}\n\n¿Confirmo? Responde SÍ."`.
- `resolvePending(db, identity, pending, text: string, now): Promise<{ handled: true; reply: string } | { handled: false; prefix: string }>`; en el camino `confirmed`, `recordAudit` dentro de la transacción que actualiza la fila (`executeWriteAction` corre **antes**, con su propia transacción del dominio; luego una transacción corta actualiza `agent_pending_actions` y audita).

**`src/server/agent/loop.ts`:** `runAgentTurn` acepta `deps.writeTools?: readonly ToolDef<unknown>[]` (por defecto `WRITE_TOOLS`) y las publica junto a `READ_TOOLS`; cuando una `toolCall` es de escritura → `describeWriteAction`; `ok` → `TurnResult.proposal = proposal` y corta el bucle con `reply = ""`; error → `function_call_output` y sigue. `buildSystemPrompt` recibe `writesEnabled: true` y `hasPending`.

**`src/server/agent/process.ts`:** antes de `runAgentTurn`, `pendingFor` → `resolvePending`; si `handled`, la respuesta es `reply` (sin modelo, `tokens 0`, `steps: [{ tool: "confirm", … }]`); si no, `prefix + runAgentTurn(...)`. Si el turno trae `proposal`, la respuesta es `proposeAction(...)`.

**`src/server/agent/policy.ts`:** con `writesEnabled`, la política dice: "Para actuar (cambiar estado, asignar, anotar, reservar, cancelar, reprogramar, recibir una bici) llama a la herramienta con los datos completos; el sistema le pedirá confirmación a la persona. **Nunca digas que algo ya se hizo**: el sistema lo confirma. Si falta un dato (hora, teléfono), pregúntalo antes de llamar."

## No cambiar

- `src/server/taller/status.ts`, `orders.ts`, `manual-booking.ts`, `customers.ts`, `src/server/admin/agenda.ts`, `src/server/booking/*.ts`, `src/server/taller/rules.ts` (`MANUAL_TRANSITIONS` intacto), `permissions.ts`, `audit.ts` (ya tiene `agent.action_confirmed`).
- `tools-read.ts`, `openai-client.ts`, `inbox.ts`, `auth-phone.ts`, `webhook.ts`, `sweeper.ts`, `task-handlers-agent.ts`: solo agregas si hace falta y lo reportas.
- Esquema y `drizzle/`; `.env.example`; `package.json`.
- Ninguna prueba existente. Si una falla, detente y reporta con el diff.

## Pruebas (nuevas, primero en rojo)

- `tests/unit/agent-confirm-patterns.test.ts`: `CONFIRM_PATTERN` acepta "sí", "Si", "SÍ.", "dale", "ok", "confirmo"; rechaza "sí pero mañana", "no", "", "síganme"; `CANCEL_PATTERN` acepta "no", "cancela", "No."; rechaza "no sé".
- `tests/integration/agent-confirm.test.ts` (PGlite, `createTestDb()`, dueño enlazado, `fetch` de OpenAI guionado, `sender` falso, `now` fijo que avanza con `addMinutes` donde haga falta): modelo pide `cambiar_estado_orden` a `en_pausa` sobre una orden `en_progreso` → fila `pending` con `tool`, `args`, `summary`, `expires_at = now + 10 min`, y el `sender` recibió un texto que termina en "¿Confirmo? Responde SÍ."; `fetch` **no** fue llamado una segunda vez; "sí" → `changeOrderStatus` aplicado (estado `en_pausa`, fila en el historial de estados, auditoría del dominio **y** `agent.action_confirmed`), `pending` → `confirmed`, `fetch` no llamado; "no" → `cancelled` y "Listo, no hice nada."; otro texto ("qué hora es") → `cancelled` `superseded`, se llama al modelo y la respuesta empieza con "Dejé sin hacer la acción anterior."; pendiente vencida (`now + 11 min`) → `expired` y prefijo "La acción anterior venció."; segunda propuesta mientras hay una `pending` → la anterior `cancelled` `replaced`, una sola `pending`; transición inválida (`pagado` → `en_pausa`) → `function_call_output` con `invalid_transition`, ninguna `pending`, el modelo responde; `cancelada` con un usuario sin `orders.cancel` (siembra un `administracion` o `recepcion` enlazado por `seed` directo) → `forbidden`; `asignar_mecanico` con nombre ambiguo → `ambiguous` con los nombres; `anotar_orden` `agregar` concatena con "— dd-mm vía WhatsApp:"; `crear_reserva` en una hora libre → al confirmar, fila en `bookings` y `booking_blocks` y la misma hora ya no está en `freeBlocks`; en una hora ocupada → `slot_unavailable` sin `pending`; `cancelar_reserva` → `status` `cancelled` (la fila sigue); `reprogramar_reserva` → nueva fecha y hora; `recibir_bicicleta` con cliente nuevo → orden en `creado`, cliente y bici creados, texto con `/taller/ordenes/<id>/recepcion`; con teléfono de cliente existente → reutiliza el cliente.
- `tests/integration/agent-write-isolation.test.ts` (`seedTwoShops()`): el dueño de A propone `cambiar_estado_orden` con el número de una orden de B → `not_found`, ninguna `pending`; `cancelar_reserva` con un código de B → `not_found`; `pendingFor` del teléfono de A no ve la `pending` de B.

## Documentación

Ninguna en este pase (W-05).

## Verificación

1. Codex: `pnpm format && pnpm check && pnpm test && pnpm build` → exit 0.
2. Claude: `pnpm test isolation`, `pnpm format && pnpm gate` → exit 0; prueba real desde el celular enlazado: "pasa la OT-00001 a en pausa" → resumen → "sí" → la tablet muestra el cambio; "reserva para mañana a las 10 a Juan +569…" → resumen → "no".

## Reporte

Archivo por archivo: qué cambió y por qué; la tabla final de las siete herramientas con la función del dominio; pruebas nuevas (una línea cada una); tamaño en líneas de `tools-write*.ts`, `confirm.ts`, `loop.ts`, `process.ts`; lo que no pudiste resolver (por ejemplo, un campo del formulario de reserva manual que el agente no puede inferir).
