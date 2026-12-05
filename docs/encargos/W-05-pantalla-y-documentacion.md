Agente de WhatsApp, Etapa W: pantalla `/taller/asistente`, menú, reglas y README

## Contexto y autorización (Andrés, 04-dic)

W-01 a W-04 dejaron el agente operativo, pero el dueño todavía enlaza teléfonos solo por prueba o script. Este pase cierra la serie: la pantalla **Asistente de WhatsApp** en `/taller/asistente` (solo `shop.manage`, escritorio) para ver si el canal está configurado, enlazar y quitar teléfonos y revisar los últimos mensajes; la entrada en el menú del personal; y la documentación que Codex sí puede tocar (`README.md`, `.claude/rules/{database,server-api,taller-domain}.md`). Decisión que rige: **BG-D59** (`blueprints/bike-garage/blueprint.md` §20.3).

## Lee antes

`AGENTS.md`; `.claude/rules/agent.md`; `.claude/rules/taller-ui.md`; `.claude/rules/ui-design.md`; `.claude/rules/server-api.md`; `.claude/rules/e2e.md`; `src/pages/taller/usuarios.astro` y `src/pages/taller/mi-taller.astro` (patrón de página con POST: `requireAdmin → can → isAllowedOrigin → zod → src/server/** → 303 ?hecho=…`, avisos `hecho`, errores 422 bajo el campo); `src/layouts/TallerLayout.astro` (menú del personal; dónde está "Mi taller"); `src/server/agent/auth-phone.ts` (`linkAgentPhone`, `unlinkAgentPhone`, `listAgentPhones`), `src/server/agent/inbox.ts`; `src/lib/env.ts` (`getAgentEnv`, `getWhatsAppInboundEnv`, `getWhatsAppSendEnv`); `src/lib/log.ts` (`redactDetails`); `e2e/fixtures.ts`, `e2e/global-setup.ts` y un spec corto existente (por ejemplo `e2e/mi-taller.spec.ts` si existe, o `e2e/login.spec.ts`).

## No negociables que tocan este encargo

- Regla de código 11: `requireAdmin` → `can(role, "shop.manage")` → `isAllowedOrigin` → zod → `src/server/agent/auth-phone.ts`. Un botón oculto no es un permiso: administración recibe 403 también en el POST.
- No negociable 4: la pantalla nunca muestra valores de secretos (solo "configurado: sí/no"), ni el teléfono completo (usa `phoneMasked`), y los cuerpos de los mensajes pasan por `redactDetails` antes de pintarse.
- No negociable 20: `listAgentPhones` y la lista de mensajes solo de `actor.branchId` (ya lo hacen las funciones de W-02; la página no agrega consultas propias).
- No negociable 22 no aplica (no es `/plataforma`), pero el mismo espíritu: la pantalla muestra lo del taller del actor y nada más.
- Regla de código 14: ningún dato de taller en `src/`; el nombre de la plataforma por `PLATFORM.name`.
- No negociables 2, 4 y 5: sin esquema, sin `drizzle/`, sin secretos.
- `taller-ui.md`: ninguna isla nueva, ningún hex nuevo, objetivos ≥ 48px, estados con forma + texto, tablas densas con `tabular-nums`, solo tokens.
- Archivos < 400 líneas (la página incluida), funciones < 50.

## Rama y reparto

Rama `feat/agente-whatsapp`, sobre el commit de W-04 (árbol limpio). Pruebas primero, en rojo. Sin esquema. **No** corras `db:migrate`, `db:check`, `test:tablet`, `smoke` ni `gate` (el spec e2e lo escribes y lo corre Claude). Cierre: `pnpm format && pnpm check && pnpm test && pnpm build` en verde; sin commits ni push (Claude corre `pnpm gate`, toma capturas y commitea: `feat: manage the WhatsApp agent from /taller/asistente (W-05)`).

## Reglas de negocio decididas

| Tema | Regla |
|---|---|
| Acceso | `shop.manage` (dueño). Los demás roles: la página responde 403 con el mismo patrón que `mi-taller.astro`; el menú no muestra la entrada. |
| Estado del canal | Tres filas de estado, cada una "Sí"/"No" con la clase de estado existente (`status status--activo` / `status`), nunca el valor: **Proveedor de IA** (`getAgentEnv().provider !== "none"` y hay clave), **WhatsApp (envío)** (`getWhatsAppSendEnv().enabled`), **Webhook** (`getWhatsAppInboundEnv()` no lanza). Si alguna falta, una ayuda de una línea: "Falta configurar en Secrets; ve la ventana `docs/ventanas/w-01-agente.md`." sin nombrar variables. |
| Teléfonos | Tabla `dense`: Usuario, Teléfono (enmascarado), Etiqueta, Último mensaje (`dd-mm-aaaa HH:mm` o "—"), Estado (Activo/Inactivo), acción **Quitar** (formulario POST `accion=quitar`, `id`), solo en activos. Formulario **Enlazar teléfono**: `select` de usuarios activos de la sucursal **con `agent.use`** (hoy solo el dueño; se calcula con `can(role, "agent.use")` sobre `listUsers`), campo `phone` (`inputmode="tel"`, ayuda "Con código de país, por ejemplo +56 9 1234 5678"), campo `label` opcional. Botón "Enlazar" (`.btn` primario, única acción primaria de la zona). |
| Resultados | 303 a `/taller/asistente?hecho=enlazar` ("Teléfono enlazado.") o `?hecho=quitar` ("Teléfono quitado."); errores 422 con el mensaje bajo el campo: `validation_error` → "Escribe un teléfono válido con código de país."; `phone_taken` → "Ese teléfono ya está enlazado."; `user_not_found`/`user_without_permission` → "Ese usuario no puede usar el asistente."; `forbidden` → 403. |
| Últimos mensajes | Los últimos 20 `agent_messages` de la sucursal (nueva función `recentAgentMessages(db, actor, limit = 20)` en `inbox.ts`, solo `shop.manage`), más reciente primero: Fecha y hora, Dirección (↓ Entrada / ↑ Respuesta como texto, no solo flecha), Usuario, Estado (etiqueta con forma + texto), Tokens (`tabular-nums`), Texto (cuerpo por `redactDetails`, recortado a 160 caracteres con "…"; purgado → "(texto borrado por retención)"). Sin paginación. |
| Vacíos | Sin teléfonos: "Aún no hay teléfonos enlazados. Enlaza el tuyo para empezar." Sin mensajes: "Todavía no hay mensajes." |
| Menú | Entrada "Asistente" junto a "Mi taller" en `TallerLayout.astro`, solo con `shop.manage`, con la misma marca de activo que las demás. |

## Qué hacer

**`src/server/agent/inbox.ts`:** agrega `recentAgentMessages(db, actor, limit = 20)` (devuelve `[]` sin `shop.manage`; join con `agent_phones` y `users` para el nombre; `body` **ya pasado** por `redactDetails` y recortado, para que la página no importe `log.ts` para eso). Nada existente cambia.

**`src/server/agent/channel-status.ts` (nuevo, puro sobre `env.ts`):** `agentChannelStatus(): { provider: boolean; sending: boolean; webhook: boolean }` capturando `EnvError` en cada uno.

**`src/pages/taller/asistente.astro` (nuevo, < 400 líneas):**
- `export const prerender = false;` `requireAdmin` → `can(user.role, "shop.manage")` (si no, misma respuesta 403 que `mi-taller.astro`).
- POST: `isAllowedOrigin` (si no, 403) → `formData` → `accion` ∈ `enlazar | quitar` por zod → `linkAgentPhone(db, user, { userId, phone, label }, now)` o `unlinkAgentPhone(db, user, { id }, now)` → 303 `?hecho=…` o 422 con el formulario repintado y el mensaje bajo el campo.
- GET/render: `agentChannelStatus()`, `listAgentPhones`, `listUsers` filtrados por `agent.use`, `recentAgentMessages`.
- `TallerLayout` con título "Asistente de WhatsApp"; estructura: `SectionHeader` (o el encabezado que usen las páginas vecinas) "Canal" con las tres filas; "Teléfonos enlazados" con tabla + formulario; "Últimos mensajes" con la tabla. Estilos en `<style is:global>` bajo `.taller`, solo tokens; nada de `<script>` ni `style=""` en línea.

**`src/layouts/TallerLayout.astro`:** una entrada de menú. Nada más.

**Documentación:**
- `README.md`: sección nueva "Asistente de WhatsApp para el personal" (qué es, quién puede, cómo se enlaza un teléfono, qué hace y qué no, la lista de Meta remitiendo a `docs/ventanas/w-01-agente.md`, la barredora en Make.com) y las cinco variables en la tabla de entorno si el README la tiene.
- `.claude/rules/database.md`: "diecisiete" → "dieciocho"; `← schema-agent.ts (agent_phones, agent_messages, agent_pending_actions; agente de WhatsApp para el personal, BG-D59)` al final de la cadena; `agentTables` en la lista de arreglos; una viñeta: "`agent_phones.phone_e164` es único en toda la plataforma (el webhook llega sin contexto de taller); `agent_messages.wamid` único parcial; una `agent_pending_actions` `pending` por teléfono. Nunca se borran filas: la barredora vacía `body` y fija `purged_at`."
- `.claude/rules/server-api.md`: viñeta "`/api/whatsapp/webhook` es servidor a servidor: firma HMAC sobre el cuerpo crudo en vez de `isAllowedOrigin`; 200 para todo evento firmado y bien formado; `/api/tareas/agente` usa `taskGuard` como las demás tareas." y la página `/taller/asistente` en la lista de páginas con POST si la hay.
- `.claude/rules/taller-domain.md`: viñeta "El agente de WhatsApp (`src/server/agent/**`) solo llama a funciones de este módulo con el `SessionUser` real; ninguna función del dominio sabe que existe. Las escrituras por ese canal son las siete de BG-D59 y pasan por `agent_pending_actions`."

## No cambiar

- `mi-taller.astro`, `usuarios.astro`, las demás páginas de `/taller`; `src/styles/global.css`, `tokens.css`; ninguna isla; ningún componente existente de `src/components/taller/` (puedes crear `src/components/taller/agent/*.astro` si la página no cabe en 400 líneas).
- `src/server/agent/**` salvo la función nueva en `inbox.ts` y `channel-status.ts`; `src/server/whatsapp/**`; `permissions.ts`; `auth-phone.ts`.
- `CLAUDE.md`, `AGENTS.md`, `blueprints/**`, `.claude/rules/agent.md`, `docs/ventanas/**`, `docs/encargos/**` (los mantiene Claude).
- `e2e/global-setup.ts`, `e2e/fixtures.ts`, `playwright.config.ts`; esquema y `drizzle/`; `.env.example`; `package.json`.
- Ninguna prueba existente. Si una falla, detente y reporta con el diff.

## Pruebas (nuevas, primero en rojo)

- `tests/integration/asistente-page.test.ts` (mismo patrón que las pruebas de página existentes, con `requireAdmin` resuelto por cookie de prueba): dueño GET → 200 con "Asistente de WhatsApp", "Canal", "Teléfonos enlazados", y con todo sin configurar las tres filas dicen "No"; administración GET → 403; mecánico → 403; dueño POST `accion=enlazar` válido → 303 `?hecho=enlazar` y una fila en `agent_phones`; POST con teléfono "123" → 422 con "Escribe un teléfono válido con código de país."; POST repetido → 422 "Ese teléfono ya está enlazado."; POST con `Origin` ajeno → 403 y cero filas; POST `accion=quitar` → 303 `?hecho=quitar` y `is_active=false`; con mensajes sembrados (uno con un teléfono en el cuerpo) la tabla muestra la fila y el cuerpo **no** contiene el número completo; un mensaje purgado muestra "(texto borrado por retención)".
- `tests/integration/agent-channel-status.test.ts`: con el entorno vacío las tres son `false`; con las variables mínimas, `true` cada una por separado.
- `e2e/asistente-whatsapp.spec.ts` (escritorio 1280×800): el dueño entra por el menú "Asistente", ve "Asistente de WhatsApp", enlaza un teléfono `+56 9 1234 5678` con etiqueta "Prueba", ve "Teléfono enlazado." y la fila enmascarada, pulsa "Quitar" y ve "Teléfono quitado."; la página no desborda en horizontal. Un usuario de administración no ve la entrada del menú y recibe 403 al ir directo.

## Verificación

1. Codex: `pnpm format && pnpm check && pnpm test && pnpm build` → exit 0.
2. Claude: `pnpm build && pnpm test:tablet e2e/asistente-whatsapp.spec.ts`, `pnpm format && pnpm gate` → exit 0; capturas 1280×800 de `/taller/asistente` con y sin teléfonos; `git diff --stat` solo con los archivos listados.

## Reporte

Archivo por archivo: qué cambió y por qué; pruebas nuevas (una línea cada una); tamaño en líneas de `asistente.astro` y `TallerLayout.astro`; qué secciones del README y de las reglas tocaste; lo que no pudiste resolver.
