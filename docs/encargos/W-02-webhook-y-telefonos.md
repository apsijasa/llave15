Agente de WhatsApp, Etapa W: identidad por teléfono, ingreso idempotente y webhook

## Contexto y autorización (Andrés, 04-dic)

W-01 dejó las tres tablas (`agent_phones`, `agent_messages`, `agent_pending_actions`), las variables de entorno, el permiso `agent.use`, el cliente de OpenAI y las funciones puras de firma y extracción (`src/server/whatsapp/inbound.ts`). Falta que un mensaje de WhatsApp **entre** al sistema: resolver el teléfono a un usuario con los mismos chequeos que `requireAdmin`, guardar el mensaje una sola vez aunque Meta reintente, enlazar y desenlazar teléfonos desde el servidor y exponer el webhook `GET`/`POST /api/whatsapp/webhook`. En este pase el webhook **no responde por WhatsApp**: ingresa y llama a un `runner` inyectado que por defecto no hace nada (`noopRunner`); W-03 pone el bucle real.

Decisión que rige: **BG-D59** en `blueprints/bike-garage/blueprint.md` §20.3 (léela). Un teléfono desconocido no recibe respuesta ni deja fila: no confirmamos que el número existe.

## Lee antes

`AGENTS.md`; `.claude/rules/server-api.md`; `.claude/rules/agent.md`; `.claude/rules/taller-domain.md`; `src/server/auth/admin-auth.ts` (`requireAdmin`, cómo arma `SessionUser` desde `users` + `branches` + `shops`, `libraryCurator`, `isPlatformAdmin`); `src/server/auth/permissions.ts`; `src/server/taller/audit.ts` (`recordAudit`); `src/server/library/assistant.ts` (`overQuota`: patrón de cuota contando filas); `src/server/api/handlers.ts` (`normalizePhone`, solo para importarla); `src/server/api/task-handlers.ts` (patrón de handler que recibe `request`, `db`, `now`, `deps`); `src/pages/api/tareas/*.ts` (patrón de endpoint `prerender = false`); `src/server/whatsapp/inbound.ts`, `src/server/agent/rules.ts`, `src/server/db/schema-agent.ts` (W-01); `tests/helpers/pglite.ts`, `tests/helpers/two-shops.ts`; `tests/integration/whatsapp.test.ts`.

## No negociables que tocan este encargo

- No negociable 20: ninguna consulta sobre `agent_*` sin `branch_id` (o sin pasar por el `phone_id` ya resuelto a su sucursal); prueba `agent-isolation.test.ts` con `seedTwoShops`.
- No negociable 8: toda fila nueva lleva `branch_id`.
- No negociables 2, 4 y 5: no editar `drizzle/`, no migrar, no commitear secretos ni `.env`. Este pase **no** toca el esquema.
- No negociable 4 además: nunca registrar teléfonos ni cuerpos en logs; solo `phoneHash` (sha256 truncado a 12 hex), `messageId`, `code`.
- Regla de código 11: el permiso se decide en el servidor (`can(role, "agent.use")` al resolver; `shop.manage` al enlazar).
- Regla de código 14: ningún dato de un taller en `src/`.
- Regla de código 6: nada de red ni de espera larga dentro de una transacción.
- Archivos < 400 líneas, funciones < 50; `now` por parámetro.

## Rama y reparto

Rama `feat/agente-whatsapp`, sobre el commit de W-01 (árbol limpio). Pruebas primero, en rojo. Sin esquema, sin `pnpm db:generate`. **No** corras `db:migrate`, `db:check`, `test:tablet`, `smoke` ni `gate`. Cierre: `pnpm format && pnpm check && pnpm test && pnpm build` en verde; sin commits ni push (Claude corre `pnpm gate` y commitea: `feat: ingest WhatsApp messages from linked staff phones (W-02)`).

## Reglas de negocio decididas

| Tema | Regla |
|---|---|
| Resolver identidad | `agent_phones` activo por `phone_e164` → `users` activo → `branches` → `shops.status = 'activo'` → `SessionUser` con los mismos campos que arma `requireAdmin` (incluidos `libraryCurator` e `isPlatformAdmin`). Si falta cualquier eslabón, o `!can(role, "agent.use")`, el resultado es `null`. |
| Desconocidos | `null` → el webhook devuelve 200, no escribe fila y registra `log.warn("agent.unknown_sender", { phoneHash })`. |
| Idempotencia | `insert … onConflictDoNothing({ target: agentMessages.wamid })`; si no insertó, `duplicate`. |
| Cuotas | Antes de insertar: filas `in` del mismo `phone_id` en los últimos 10 minutos ≥ `AGENT_PER_PHONE_PER_10MIN` → se inserta igual con `status: "ignored"` y `error_code: "rate_limited"` y se devuelve `rate_limited` (la fila queda para auditoría); filas `in` de la sucursal en el día local ≥ `AGENT_DAILY_QUOTA_PER_BRANCH` → ídem con `error_code: "quota"`. |
| `last_seen_at` | Se actualiza en `agent_phones` en cada ingreso aceptado. |
| Reclamo | `claimNext(db, phoneId, now)`: en una transacción, selecciona `for update skip locked` el `received` más antiguo del teléfono **solo si** no hay otro del mismo teléfono en `processing` con `claimed_at` posterior a `now − AGENT_PROCESSING_STALE_MINUTES`; lo pasa a `processing` con `claimed_at = now` y lo devuelve; si no hay, `null`. (PGlite es de una conexión: la prueba verifica el estado, no la concurrencia.) |
| Enlazar | Solo `shop.manage`; el usuario debe ser de `actor.branchId`, estar activo y tener `agent.use`; el teléfono se normaliza con `normalizePhone`; `uq_agent_phones_phone` violado → `phone_taken`; un teléfono inactivo del **mismo** usuario y sucursal se reactiva en vez de crear otra fila. Audita `agent.phone_linked` con `details: { label, userId }` (nunca el número). |
| Desenlazar | `is_active = false`, audita `agent.phone_unlinked`; solo de `actor.branchId`. |
| Webhook POST | método → `request.text()` → `getWhatsAppInboundEnv()` (falta: 503 `{ ok:false, code:"not_configured" }`) → `verifySignature` (falla: 401, `log.warn("agent.bad_signature")`) → `JSON.parse` (falla: 400) → `inboundSchema.safeParse` (falla: 200 `{ ok:true, ignored:true }`) → `extractInbound` → por cada texto `ingestInbound` → por cada `phoneId` con un `stored`, `deps.runner(db, phoneId, deps, now)` → 200 `{ ok:true, received, duplicates, ignored, answered }`. Sin `isAllowedOrigin` (servidor a servidor; la firma es la defensa). `cache-control: no-store`. Un fallo del `runner` se registra con `log.error("agent.runner_failed", { code })` y **no** cambia el 200. |
| Webhook GET | `challengeResponse(new URL(request.url), verifyToken)`; sin secretos configurados, 503. |

## Qué hacer

**`src/server/agent/auth-phone.ts` (nuevo, < 400 líneas):**
- `export type AgentIdentity = { phoneId: string; phoneE164: string; user: SessionUser }`.
- `resolveAgentUser(db: AppDb, phoneE164: string, now: Date): Promise<AgentIdentity | null>` (una consulta con joins; `now` queda para `last_seen_at` en el ingreso, aquí no escribe).
- `phoneLinkSchema = z.object({ userId: z.string().uuid(), phone: z.string().min(8).max(20), label: z.string().trim().max(60).default("") })`.
- `linkAgentPhone(db, actor: SessionUser, input: unknown, now: Date): Promise<{ ok: true; id: string } | { ok: false; code: "forbidden" | "validation_error" | "user_not_found" | "user_without_permission" | "phone_taken" }>`; transacción con `recordAudit`.
- `unlinkAgentPhone(db, actor, input: unknown, now): Promise<{ ok: true } | { ok: false; code: "forbidden" | "validation_error" | "not_found" }>` (`input` = `{ id }`).
- `listAgentPhones(db, actor): Promise<Array<{ id; userName; userEmail; phoneMasked; label; isActive; lastSeenAt: Date | null }>>` solo de `actor.branchId`; `phoneMasked` = `+569•••• 5678` (prefijo de 4 y últimos 4 dígitos); `[]` sin `shop.manage`.
- `phoneHash(phoneE164: string): string` (sha256 hex, 12 caracteres) para logs.

**`src/server/agent/inbox.ts` (nuevo, < 400 líneas):**
- `export type IngestResult = { kind: "stored"; messageId: string; identity: AgentIdentity } | { kind: "duplicate" } | { kind: "unknown_sender" } | { kind: "rate_limited"; identity: AgentIdentity } | { kind: "quota"; identity: AgentIdentity }`.
- `ingestInbound(db, text: InboundText, now): Promise<IngestResult>`.
- `claimNext(db, phoneId, now): Promise<{ id: string; body: string; createdAt: Date; metaTimestamp: Date | null } | null>`.
- `conversationWindow(db, phoneId, now): Promise<Array<{ direction: "in" | "out"; body: string; createdAt: Date }>>`: últimas `AGENT_WINDOW_MESSAGES` filas `answered`/`sent`/`received`-ya-respondidas con `purged_at` nulo y `created_at` ≥ `now − AGENT_WINDOW_HOURS`, en orden cronológico.
- `recordReply(db, inbound: { id; phoneId; branchId; userId }, reply: { body; wamid: string | null; model; promptVersion; tokensIn; tokensOut; steps: unknown[] }, now): Promise<string>`: en una transacción, inserta la fila `out` (`status: "sent"`, `reply_to_id`) y pasa la `in` a `answered` con `answered_at`.
- `markFailed(db, id, code, now)`: `status: "failed"`, `error_code`.
- `markIgnored(db, id, code, now)`.

**`src/server/whatsapp/webhook.ts` (nuevo):**
- `export type AgentRunner = (db: AppDb, phoneId: string, deps: WebhookDeps, now: Date) => Promise<{ answered: number; failed: number }>`.
- `export type WebhookDeps = { secrets?: { appSecret: string; verifyToken: string }; phoneNumberId?: string; runner: AgentRunner }`.
- `export const noopRunner: AgentRunner = async () => ({ answered: 0, failed: 0 });`
- `handleWebhookVerify(request: Request, deps: Pick<WebhookDeps, "secrets">): Response`.
- `handleWebhookEvent(request: Request, db: AppDb, now: Date, deps: WebhookDeps): Promise<Response>` con el orden de la tabla. `deps.secrets` por defecto sale de `getWhatsAppInboundEnv()` capturando `EnvError` → 503; `deps.phoneNumberId` por defecto de `getWhatsAppSendEnv().phoneNumberId` si está habilitado, si no `undefined` (acepta cualquier número).
- `defaultWebhookDeps(): WebhookDeps` → `{ runner: noopRunner }` (W-03 lo cambia por el bucle real).

**`src/pages/api/whatsapp/webhook.ts` (nuevo):** `export const prerender = false;` `GET` → `handleWebhookVerify(request, defaultWebhookDeps())`; `POST` → `handleWebhookEvent(request, getDb(), new Date(), defaultWebhookDeps())`. Nada más.

## No cambiar

- `src/server/auth/admin-auth.ts` (se **copia** el mapeo a `SessionUser`, no se refactoriza), `permissions.ts`, `audit.ts` (ya tienen lo de W-01).
- `src/server/api/handlers.ts` (solo se importa `normalizePhone`), `task-handlers.ts`, `src/server/whatsapp/service.ts`, `cron.ts`, `inbound.ts`, `text.ts`.
- Esquema y `drizzle/`; `.env.example`; `package.json`.
- Ninguna prueba existente. Si una falla, detente y reporta con el diff.

## Pruebas (nuevas, primero en rojo)

- `tests/integration/agent-phones.test.ts` (PGlite, `createTestDb()`, `now` fijo): el dueño enlaza su teléfono → fila con `phone_e164` normalizado y auditoría `agent.phone_linked` sin el número en `details`; administración → `forbidden` y cero filas; enlazar un usuario de otra sucursal → `user_not_found`; un mecánico (sin `agent.use`) → `user_without_permission`; el mismo número dos veces → `phone_taken`; desenlazar deja `is_active=false` y audita; `listAgentPhones` enmascara el número; `resolveAgentUser` devuelve el `SessionUser` del dueño con `branchId` y `role: "owner"`; con el usuario inactivo, el teléfono inactivo o el taller `suspendido` → `null`.
- `tests/integration/agent-inbox.test.ts`: `ingestInbound` guarda `in`/`received` con `wamid`, `branch_id`, `meta_timestamp` y actualiza `last_seen_at`; el mismo `wamid` dos veces → `duplicate` y una sola fila; número no enlazado → `unknown_sender` y cero filas; 21 mensajes en 10 min → el 21º queda `ignored` con `rate_limited`; `claimNext` devuelve el más antiguo y lo deja `processing`; un segundo `claimNext` con uno `processing` reciente → `null`; con `claimed_at` de hace 5 min, lo devuelve; `recordReply` crea la `out` y pasa la `in` a `answered`; `conversationWindow` devuelve en orden y excluye purgados y viejos.
- `tests/integration/agent-webhook.test.ts` (`handleWebhookEvent` con `deps.secrets` fijos y un `runner` `vi.fn`): sin firma → 401 y cero filas; firma válida (calculada en la prueba sobre el cuerpo crudo) → 200 y una fila; mismo cuerpo dos veces → segunda `duplicates: 1`; remitente desconocido → 200, cero filas, `runner` no llamado; cuerpo con `statuses` solo → 200 `received: 0`; JSON roto → 400; `object: "page"` → 200 `ignored: true`; sin `secrets` → 503; `GET` con el token correcto → 200 con el reto, con otro → 403; el `runner` lanza → sigue 200.
- `tests/integration/agent-isolation.test.ts` (`seedTwoShops()`): el teléfono del dueño del taller A no aparece en `listAgentPhones` del dueño del taller B; un mensaje del teléfono A queda con el `branch_id` de A; `conversationWindow` de A no incluye mensajes de B; `linkAgentPhone` desde B con el `userId` del dueño de A → `user_not_found`.

## Documentación

Ninguna en este pase (ya está en `CLAUDE.md`, `AGENTS.md`, `.claude/rules/agent.md`; `README.md` y `server-api.md` los toca W-05).

## Verificación

1. Codex: `pnpm format && pnpm check && pnpm test && pnpm build` → exit 0.
2. Claude: `pnpm test isolation`, `pnpm format && pnpm gate` → exit 0; `git diff --stat` solo con los archivos listados; `pnpm smoke` muestra que `GET /api/whatsapp/webhook` sin secretos responde 503 y no 500.

## Reporte

Archivo por archivo: qué cambió y por qué; pruebas nuevas (una línea cada una); tamaño en líneas de `auth-phone.ts`, `inbox.ts` y `webhook.ts`; lo que no pudiste resolver.
