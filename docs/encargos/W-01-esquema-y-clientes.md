Agente de WhatsApp, Etapa W: esquema, entorno, cliente de OpenAI y firma de Meta

## Contexto y autorización (Andrés, 04-dic)

Hoy WhatsApp es solo salida: `postTemplate` en `src/server/whatsapp/service.ts` manda plantillas aprobadas (recordatorio de reserva, bici lista) y no existe webhook de entrada ni envío de texto libre. La IA es solo Anthropic, por `fetch` crudo con `fetchImpl` inyectable (`src/server/library/ai-provider.ts`). Andrés decidió el 04-12-2026 abrir un **agente operador de WhatsApp para el personal**: el personal autorizado (etapa 1, solo el dueño) le escribe al número de la Cloud API del sistema y el agente responde con un bucle de herramientas sobre OpenAI, donde cada herramienta llama a una función existente de `src/server/**` con el `SessionUser` real. Lecturas libres; escrituras (órdenes y reservas) solo con confirmación; nada de pagos, ventas, stock ni precios.

La **decisión BG-D62** ya está registrada en `blueprints/bike-garage/blueprint.md` §20.3 (léela: fija el alcance de toda la serie W). Este encargo es el primero de cinco y deja la base: esquema, variables de entorno, permiso, auditoría, cliente de OpenAI, texto saliente y verificación de firma entrante. No hay webhook ni bucle todavía (W-02 y W-03).

**Autorización escrita para una prueba existente:** BG-D62 autoriza cambiar el conteo de acciones de `tests/unit/permissions.test.ts` de 41 a 42, porque `permissions.ts` gana la acción `agent.use`. Es la **única** edición permitida a una prueba existente en toda la serie W.

## Lee antes

`AGENTS.md`; `.claude/rules/database.md`; `.claude/rules/server-api.md`; `.claude/rules/agent.md` (nueva, resume el diseño y la seguridad de la serie); `src/server/db/schema-goals.ts` (patrón del archivo de esquema más reciente); `scripts/db-check.ts`; `src/lib/env.ts` (`absentIfEmpty`, `parseSource`, `EnvError`, `aiSchema`/`getAiEnv`, `getWhatsAppEnv`); `src/server/library/ai-provider.ts` (`AiProviderError`, `createAnthropicProvider`: patrón de cliente con `fetchImpl`, timeout y errores sin cuerpo); `src/server/taller/invoice-extract.ts` (constructores `object()`/`nullable()` de JSON Schema a mano); `src/server/whatsapp/service.ts` (`postTemplate`); `src/server/auth/permissions.ts`; `src/server/taller/audit.ts`; `tests/unit/permissions.test.ts`; `tests/integration/whatsapp.test.ts`; `tests/helpers/pglite.ts`.

## No negociables que tocan este encargo

- No negociables 2, 4 y 5: no editar `drizzle/` a mano (solo `pnpm db:generate`), no migrar fuera de la base dev (y tu sandbox no migra), no commitear secretos ni `.env`.
- No negociable 8: `branch_id uuid not null` con FK a `branches` en las tres tablas.
- No negociable 20: todo lo que W-02+ consulte de estas tablas filtra por `branch_id`; aquí dejas los índices que lo permiten.
- Regla de código 14: ningún dato de un taller en `src/`; en textos y pruebas usa `PLATFORM.name` o los talleres sembrados por los helpers.
- Regla de código 5: la respuesta de OpenAI y los eventos de Meta pasan por zod antes de usarse.
- Archivos < 400 líneas, funciones < 50; `now` por parámetro, nunca `new Date()` en `src/server/**`; sin `enum`; `import type`; extensiones `.ts` explícitas.

## Rama y reparto

Rama `feat/agente-whatsapp`, sobre el último commit de `main` (árbol limpio). Pruebas primero, en rojo. Corre `pnpm db:generate` una vez después de escribir el esquema y anota en el reporte el archivo generado (debe ser `drizzle/0052_*.sql`, solo tres `CREATE TABLE`, sus índices, sus CHECK y sus FK; ningún `ALTER` sobre tablas existentes). **No** corras `pnpm db:migrate`, `db:check`, `test:tablet`, `smoke` ni `gate` (sin red). Cierre: `pnpm format && pnpm check && pnpm test && pnpm build` en verde; sin commits ni push (Claude migra la base dev, corre `pnpm gate` y commitea: `feat: add the WhatsApp agent schema, env and OpenAI client (W-01)`).

## Reglas de negocio decididas

| Tema | Regla |
|---|---|
| Quién habla | Un teléfono se enlaza a un usuario en `agent_phones`; `phone_e164` es único en **toda la plataforma** (el webhook llega sin contexto de taller). Etapa 1: solo `owner` tiene `agent.use`. |
| Estado | Todo vive en Postgres (Autoscale no tiene memoria entre instancias): `agent_messages` es la ventana de conversación y el ledger de entradas y salidas; `agent_pending_actions`, las confirmaciones. |
| Idempotencia | `agent_messages.wamid` único (índice parcial `where wamid is not null`): un reintento de Meta no crea otra fila. |
| Una pendiente por teléfono | Índice único parcial sobre `phone_id where status = 'pending'`. |
| Retención | Nunca se borra una fila; la barredora (W-03) vacía `body` y fija `purged_at` a los `AGENT_RETENTION_DAYS`. |
| Proveedor | `AGENT_PROVIDER` `none`/`openai` (default `none`), `OPENAI_API_KEY`, `AGENT_MODEL`; **separados** de `AI_PROVIDER`/Anthropic (la biblioteca no cambia). Cliente propio con `fetch` + zod; sin SDK ni dependencias nuevas. |
| API | OpenAI Responses API: `POST https://api.openai.com/v1/responses`, `store:false`, `parallel_tool_calls:false`, herramientas `strict:true`. |
| Errores del proveedor | `AiProviderError(code)` de `src/server/library/ai-provider.ts` (reutilizada): `http_429`, `http_5xx`, `http_4xx`, `network`, `timeout`, `bad_json`, `bad_shape`; el mensaje nunca lleva la clave ni el cuerpo de la respuesta. |
| Texto saliente | Mensaje de texto libre a un número; cuerpo ≤ 4000 caracteres; `splitForWhatsApp` corta por párrafo y, si no hay, por frase. |
| Firma entrante | `X-Hub-Signature-256` = `sha256=` + HMAC-SHA256 hex con `WHATSAPP_APP_SECRET` sobre el **cuerpo crudo**; comparación con `timingSafeEqual`; sin cabecera, con prefijo distinto o con longitud distinta → inválida. |
| Reto de verificación | `GET` con `hub.mode=subscribe` y `hub.verify_token` igual a `WHATSAPP_VERIFY_TOKEN` → 200 `text/plain` con el valor de `hub.challenge`; si no, 403. |

## Esquema

**`src/server/db/schema-agent.ts` (nuevo, archivo dieciocho de la cadena; importa solo de `./schema.ts`: `branches`, `users`, `instant`, `createdAt`, `updatedAt` o los que use `schema-goals.ts`).**

`agent_phones`:
- `id uuid` pk `defaultRandom()`; `branch_id uuid not null` FK `branches` restrict; `user_id uuid not null` FK `users` restrict; `phone_e164 text not null`; `label text not null default ''`; `is_active boolean not null default true`; `created_by uuid not null` FK `users` restrict; `last_seen_at timestamptz` (nulo); `created_at`, `updated_at`.
- `uniqueIndex("uq_agent_phones_phone").on(phoneE164)`; `index("idx_agent_phones_branch").on(branchId)`; CHECK `agent_phones_phone_check`: `phone_e164 ~ '^\+[1-9][0-9]{7,14}$'`.

`agent_messages`:
- `id uuid` pk; `branch_id uuid not null` FK `branches` restrict; `phone_id uuid not null` FK `agent_phones` restrict; `user_id uuid not null` FK `users` restrict; `direction text not null`; `wamid text` (nulo en las salidas sin confirmación de Meta); `body text not null`; `status text not null default 'received'`; `meta_timestamp timestamptz`; `claimed_at timestamptz`; `answered_at timestamptz`; `reply_to_id uuid` FK `agent_messages` restrict (autorreferencia con `AnyPgColumn`); `model text`; `prompt_version text`; `tokens_in integer not null default 0`; `tokens_out integer not null default 0`; `steps jsonb not null default '[]'`; `error_code text`; `purged_at timestamptz`; `created_at`, `updated_at`.
- CHECK `agent_messages_direction_check`: `direction in ('in','out')`; CHECK `agent_messages_status_check`: `status in ('received','processing','answered','failed','ignored','sent')`; CHECK `agent_messages_tokens_check`: `tokens_in >= 0 and tokens_out >= 0`.
- `uniqueIndex("uq_agent_messages_wamid").on(wamid).where(sql\`wamid is not null\`)`; `index("idx_agent_messages_phone_created").on(phoneId, createdAt)`; `index("idx_agent_messages_branch_created").on(branchId, createdAt)`; `index("idx_agent_messages_status_claimed").on(status, claimedAt)`.

`agent_pending_actions`:
- `id uuid` pk; `branch_id uuid not null` FK `branches` restrict; `phone_id uuid not null` FK `agent_phones` restrict; `user_id uuid not null` FK `users` restrict; `message_id uuid not null` FK `agent_messages` restrict; `tool text not null`; `args jsonb not null`; `summary text not null`; `status text not null default 'pending'`; `expires_at timestamptz not null`; `resolved_at timestamptz`; `result_code text`; `created_at`, `updated_at`.
- CHECK `agent_pending_actions_status_check`: `status in ('pending','confirmed','cancelled','expired','failed')`; `uniqueIndex("uq_agent_pending_actions_open").on(phoneId).where(sql\`status = 'pending'\`)`; `index("idx_agent_pending_actions_branch").on(branchId)`.

`export const agentTables = [agentPhones, agentMessages, agentPendingActions] as const;` y, en `scripts/db-check.ts`, `import { agentTables } from "../src/server/db/schema-agent.ts";` más `...agentTables` después de `...goalTables`. Luego `pnpm db:generate`.

## Qué hacer

**`src/lib/env.ts` (aditivo; nada existente cambia de forma):**
- `getWhatsAppInboundEnv(): { appSecret: string; verifyToken: string }`: `WHATSAPP_APP_SECRET` `z.string().min(16)`, `WHATSAPP_VERIFY_TOKEN` `z.string().min(16)`; lanza `EnvError` si falta una.
- `getWhatsAppSendEnv(): { enabled: boolean; accessToken: string; phoneNumberId: string; graphVersion: string }`: mismas variables que `getWhatsAppEnv` **sin** exigir los nombres de plantillas (el agente no las usa); `enabled` sale de `WHATSAPP_ENABLED`; si está deshabilitado, las demás pueden faltar. Si `getWhatsAppEnv` ya devuelve estas cuatro, reutiliza su esquema interno sin cambiar su firma.
- `export type AgentEnv = { provider: "none" | "openai"; openaiApiKey: string | undefined; model: string }` y `getAgentEnv(): AgentEnv`: `AGENT_PROVIDER` `z.enum(["none","openai"]).default("none")`; `OPENAI_API_KEY` `z.string().min(20).optional()`, requerida con `openai` (`superRefine`, igual que `aiSchema` con `ANTHROPIC_API_KEY`); `AGENT_MODEL` `z.string().regex(/^[a-z0-9.-]+$/).default("gpt-5-mini")`. Mismo `absentIfEmpty`/`parseSource`/`EnvError`.

**`.env.example`:** bloque al final, con comentario `# Agente de WhatsApp para el personal (BG-D62, serie W)` y las cinco variables vacías: `WHATSAPP_APP_SECRET=`, `WHATSAPP_VERIFY_TOKEN=`, `AGENT_PROVIDER=`, `OPENAI_API_KEY=`, `AGENT_MODEL=`.

**`src/server/auth/permissions.ts`:** acción `"agent.use": ["owner"]` en `ACTIONS`, con comentario de una línea `// BG-D62: canal de WhatsApp para el personal`. Nada más cambia.

**`src/server/taller/audit.ts`:** tres miembros nuevos en el tipo `AuditAction`: `"agent.phone_linked" | "agent.phone_unlinked" | "agent.action_confirmed"`. Nada más cambia.

**`src/server/agent/rules.ts` (nuevo, solo constantes y expresiones regulares):**
```ts
export const AGENT_MAX_TOOL_ROUNDS = 6;
export const AGENT_TURN_BUDGET_MS = 20_000;
export const AGENT_MODEL_TIMEOUT_MS = 15_000;
export const AGENT_WINDOW_MESSAGES = 12;
export const AGENT_WINDOW_HOURS = 24;
export const AGENT_PENDING_MINUTES = 10;
export const AGENT_PER_PHONE_PER_10MIN = 20;
export const AGENT_DAILY_QUOTA_PER_BRANCH = 300;
export const AGENT_RETENTION_DAYS = 30;
export const AGENT_REPLY_WINDOW_HOURS = 23;
export const AGENT_PROCESSING_STALE_MINUTES = 3;
export const TOOL_RESULT_MAX_CHARS = 6000;
export const WHATSAPP_TEXT_MAX_CHARS = 4000;
export const PROMPT_VERSION = "w-1";
export const CONFIRM_PATTERN = /^\s*(s[ií]|confirmo|confirmar|dale|ok|okey|listo|ya)\s*[.!]*\s*$/i;
export const CANCEL_PATTERN = /^\s*(no|cancela|cancelar|anula|anular|olv[ií]dalo)\s*[.!]*\s*$/i;
```

**`src/server/agent/tool-schema.ts` (nuevo, puro):** mini constructor de JSON Schema a mano, al estilo de `object()`/`nullable()` de `invoice-extract.ts`:
- `export type JsonSchema = Record<string, unknown>;`
- `str(description)`, `int(description, min?, max?)`, `bool(description)`, `enumOf(description, values: readonly string[])`, `nullable(schema)` → `{ anyOf: [schema, { type: "null" }] }`, `arrayOf(items, description)`, `strictObject(properties: Record<string, JsonSchema>, description?)` → `{ type: "object", properties, required: Object.keys(properties), additionalProperties: false, description }` (en modo `strict`, **todas** las propiedades van en `required`; las opcionales se expresan con `nullable`).
- `export type ToolKind = "read" | "write";`
- `export type ToolDef<T> = { name: string; description: string; kind: ToolKind; parameters: JsonSchema; input: z.ZodType<T> }` (el `input` zod valida los argumentos que devuelve el modelo antes de ejecutar nada).
- `toOpenAiTools(defs: readonly ToolDef<unknown>[])` → `Array<{ type: "function"; name; description; parameters; strict: true }>`.

**`src/server/agent/openai-client.ts` (nuevo, < 400 líneas):**
- Tipos: `ChatItem = { role: "system" | "user" | "assistant"; content: string } | { type: "function_call"; callId: string; name: string; arguments: string } | { type: "function_call_output"; callId: string; output: string }`; `ToolCall = { callId: string; name: string; arguments: string }`; `ModelStep = { text: string; toolCalls: ToolCall[]; finish: "stop" | "tool_calls" | "length" | "other"; tokensIn: number; tokensOut: number }`; `AgentModel = { name: "none" | "openai"; model: string; step(items: ChatItem[], tools: readonly ToolDef<unknown>[], signal: AbortSignal): Promise<ModelStep> }`.
- `export const OPENAI_URL = "https://api.openai.com/v1/responses";`
- `createOpenAiModel(env: AgentEnv, fetchImpl: typeof fetch = fetch): AgentModel`. Cuerpo de la petición (el sandbox no tiene red: esta es la forma exacta que debes producir):
  ```json
  {
    "model": "<env.model>",
    "instructions": "<contenido del primer item role=system>",
    "input": [
      { "role": "user", "content": "..." },
      { "role": "assistant", "content": "..." },
      { "type": "function_call", "call_id": "call_x", "name": "buscar", "arguments": "{\"q\":\"..\"}" },
      { "type": "function_call_output", "call_id": "call_x", "output": "{...}" }
    ],
    "tools": [{ "type": "function", "name": "buscar", "description": "...", "parameters": { "...": "..." }, "strict": true }],
    "tool_choice": "auto",
    "parallel_tool_calls": false,
    "max_output_tokens": 1200,
    "store": false
  }
  ```
  Cabeceras `authorization: Bearer <openaiApiKey>`, `content-type: application/json`. Los items `role: "system"` **no** van en `input`: se concatenan en `instructions`. Timeout: `AbortSignal.any([signal, AbortSignal.timeout(AGENT_MODEL_TIMEOUT_MS)])`.
- Respuesta, por zod (`.loose()` en todos los objetos):
  ```json
  {
    "id": "resp_…", "status": "completed" | "incomplete" | "failed",
    "incomplete_details": { "reason": "max_output_tokens" } | null,
    "output": [
      { "type": "message", "role": "assistant", "content": [{ "type": "output_text", "text": "..." }] },
      { "type": "function_call", "call_id": "call_x", "name": "buscar", "arguments": "{\"q\":\"..\"}" }
    ],
    "usage": { "input_tokens": 123, "output_tokens": 45 }
  }
  ```
  `text` = concatenación de todos los `output_text`; `toolCalls` = todos los `function_call` en orden; `finish`: `tool_calls` si hay alguno, `length` si `status === "incomplete"` con `reason === "max_output_tokens"`, `stop` si `completed`, `other` en el resto. Items `output` de tipo desconocido (`reasoning`, etc.) se ignoran.
- Errores → `AiProviderError`: `429` → `http_429`; `5xx` → `http_5xx`; otro no-2xx → `http_4xx`; `AbortError`/`TimeoutError` → `timeout`; otro fallo de `fetch` → `network`; JSON inválido → `bad_json`; zod falla → `bad_shape`. El mensaje es solo el código y el estado HTTP; **nunca** la clave, la URL con query ni el cuerpo.
- `export const noneModel: AgentModel` (`name: "none"`, `step` lanza `AiProviderError("not_configured")`); `agentModelFromEnv(env: AgentEnv, fetchImpl: typeof fetch = fetch): AgentModel`.

**`src/server/whatsapp/text.ts` (nuevo):**
- `export type TextSender = (toE164: string, body: string) => Promise<string>;` (devuelve el `wamid` del mensaje enviado).
- `postText(toE164: string, body: string, fetchImpl: typeof fetch = fetch): Promise<string>`: lee `getWhatsAppSendEnv()`; si `enabled` es falso, lanza `Error("whatsapp_disabled")`; POST `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages` con `authorization: Bearer <accessToken>` y cuerpo:
  ```json
  { "messaging_product": "whatsapp", "recipient_type": "individual", "to": "56912345678", "type": "text", "text": { "preview_url": false, "body": "..." } }
  ```
  (`to` = dígitos sin `+`). Respuesta `{ "messages": [{ "id": "wamid.…" }] }` → devuelve ese `id`. Timeout 15 s; en error no-2xx lanza `Error("whatsapp_http_<status>")` sin el cuerpo, igual que `postTemplate`.
- `splitForWhatsApp(body: string, max = WHATSAPP_TEXT_MAX_CHARS): string[]`: corta por párrafo (`\n\n`), luego por salto de línea, luego por frase; nunca a mitad de palabra si puede evitarlo; un cuerpo vacío devuelve `[]`.

**`src/server/whatsapp/inbound.ts` (nuevo, puro, sin base):**
- `verifySignature(rawBody: string, header: string | null, appSecret: string): boolean` con `createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")` y `timingSafeEqual` sobre buffers de la misma longitud (si difieren en largo, `false`, sin lanzar).
- `challengeResponse(url: URL, verifyToken: string): Response` (200 `text/plain` con `hub.challenge`, o 403 con cuerpo vacío). Añade `cache-control: no-store`.
- `inboundSchema` (zod, `.loose()` en cada objeto): forma exacta del evento de Meta:
  ```json
  {
    "object": "whatsapp_business_account",
    "entry": [{
      "id": "…",
      "changes": [{
        "field": "messages",
        "value": {
          "messaging_product": "whatsapp",
          "metadata": { "display_phone_number": "…", "phone_number_id": "…" },
          "contacts": [{ "profile": { "name": "…" }, "wa_id": "56912345678" }],
          "messages": [{ "from": "56912345678", "id": "wamid.…", "timestamp": "1764800000", "type": "text", "text": { "body": "hola" } }],
          "statuses": [{ "id": "wamid.…", "status": "delivered", "timestamp": "…", "recipient_id": "…" }]
        }
      }]
    }]
  }
  ```
  `contacts`, `messages` y `statuses` son opcionales; `text` solo existe con `type === "text"`; `type` es `z.string()` (no un enum: llegan `image`, `audio`, `reaction`, etc.).
- `export type InboundText = { wamid: string; fromE164: string; body: string; metaTimestamp: Date; phoneNumberId: string }`.
- `extractInbound(payload: z.infer<typeof inboundSchema>, phoneNumberId: string | undefined): { texts: InboundText[]; nonText: number; ignored: number }`: recorre `entry[].changes[].value`; si `phoneNumberId` viene y no coincide con `metadata.phone_number_id`, esos mensajes cuentan en `ignored`; `type !== "text"` cuenta en `nonText`; `from` (dígitos) → `+` + dígitos, validado con `normalizePhone` de `src/server/api/handlers.ts` (si lo rechaza, `ignored`); `timestamp` en segundos → `Date`; `statuses` se ignoran sin contar.

## No cambiar

- `aiSchema`, `getAiEnv`, `getWhatsAppEnv` ni ninguna función existente de `src/lib/env.ts` (solo se agregan).
- `src/server/library/ai-provider.ts`, `invoice-extract.ts`, `src/server/whatsapp/service.ts`, `cron.ts`, `admin-auth.ts`, `task-handlers.ts`.
- Los otros diecisiete archivos de esquema; `drizzle/` a mano; `drizzle.config.ts`.
- `package.json`, `pnpm-lock.yaml`: **ninguna dependencia nueva**.
- Ninguna prueba existente, salvo la línea autorizada: en `tests/unit/permissions.test.ts`, el `toHaveLength(41)` de las acciones pasa a `42`. Si otra prueba falla, detente y reporta con el diff.

## Pruebas (nuevas, primero en rojo)

- `tests/unit/agent-env.test.ts`: `getAgentEnv` con todo vacío → `provider: "none"`, `model: "gpt-5-mini"`; `AGENT_PROVIDER=openai` sin clave → `EnvError`; con clave de 20+ → ok; `AGENT_MODEL` con mayúsculas o espacios → `EnvError`; `getWhatsAppInboundEnv` sin `WHATSAPP_APP_SECRET` → `EnvError`; con ambos ≥ 16 → ok. Usa el mismo patrón de `parseSource` con un objeto fuente que ya usen las pruebas de `env`.
- `tests/unit/tool-schema.test.ts`: `strictObject` pone todas las claves en `required` y `additionalProperties:false`; `nullable` produce `anyOf` con `null`; `toOpenAiTools` produce `type:"function"` y `strict:true`.
- `tests/unit/openai-client.test.ts` (`fetchImpl` con `vi.fn`): la petición va a `OPENAI_URL`, con `authorization` Bearer, `store:false`, `parallel_tool_calls:false`, `instructions` con el system y `input` sin items `system`, `tools[0].strict === true`; respuesta con `message` + `function_call` → `text`, `toolCalls[0].callId/name/arguments`, `finish:"tool_calls"`, `tokensIn/out` desde `usage`; `status:"incomplete"` por `max_output_tokens` → `finish:"length"`; 429 → `AiProviderError` con `code:"http_429"`; 500 → `http_5xx`; cuerpo no JSON → `bad_json`; JSON sin `output` → `bad_shape`; el `message` del error **no** contiene la clave de prueba; `noneModel.step` lanza `not_configured`.
- `tests/unit/whatsapp-inbound.test.ts`: `verifySignature` verdadera con la firma calculada en la prueba, falsa con otro secreto, sin cabecera, con prefijo `sha1=` y con un hex más corto; `challengeResponse` 200 con el reto y 403 con token distinto o `hub.mode` distinto; `extractInbound` saca un texto con `+56912345678`, ignora `statuses`, cuenta `nonText` con `type:"image"`, cuenta `ignored` con otro `phone_number_id`, `metaTimestamp` desde segundos.
- `tests/unit/whatsapp-text.test.ts` (`fetchImpl` con `vi.fn`, variables de envío fijas): `postText` manda `messaging_product:"whatsapp"`, `to` sin `+`, `type:"text"`, `preview_url:false` y devuelve `messages[0].id`; con `WHATSAPP_ENABLED` falso lanza `whatsapp_disabled` sin llamar a `fetch`; 500 → error `whatsapp_http_500` sin el cuerpo; `splitForWhatsApp` respeta `max`, corta por párrafo y devuelve `[]` con cadena vacía.
- `tests/integration/agent-schema.test.ts` (PGlite, `createTestDb()`): inserta un `agent_phones` válido; un segundo con el mismo `phone_e164` en otra sucursal falla por `uq_agent_phones_phone`; `phone_e164` sin `+` falla por el CHECK; dos `agent_messages` con el mismo `wamid` fallan, dos con `wamid` nulo pasan; dos `agent_pending_actions` `pending` del mismo `phone_id` fallan y una `cancelled` + una `pending` pasan; `direction:"x"` falla; recorre `agentTables` con `getTableColumns` y comprueba que las tres tablas existen en la base de prueba.

## Documentación

Nada en este pase fuera de `.env.example`: `CLAUDE.md`, `AGENTS.md`, el blueprint, `.claude/rules/agent.md` y la ventana `docs/ventanas/w-01-agente.md` ya están escritos; `.claude/rules/database.md` y `README.md` los actualiza W-05.

## Verificación

1. Codex: `pnpm format && pnpm check && pnpm test && pnpm build` → exit 0.
2. Claude: `pnpm db:migrate && pnpm db:check` (base dev; `db:check` debe listar las tres tablas), `pnpm test isolation`, `pnpm format && pnpm gate` → exit 0; `git diff --stat` solo con los archivos listados más `drizzle/0052_*.sql` y `drizzle/meta/`.

## Reporte

Archivo por archivo: qué cambió y por qué; archivo generado en `drizzle/` y sus `CREATE TABLE`; pruebas nuevas (una línea cada una) y la línea cambiada en `permissions.test.ts`; tamaño en líneas de `schema-agent.ts`, `openai-client.ts` e `inbound.ts`; lo que no pudiste resolver.
