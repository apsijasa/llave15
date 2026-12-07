# W-01 — Agente de WhatsApp para el personal (BG-D62)

Publicar en Replit propaga tres tablas nuevas y vacías: `agent_phones`, `agent_messages` y `agent_pending_actions` (`src/server/db/schema-agent.ts`, `drizzle/0052_*.sql`), con sus índices únicos (teléfono global, `wamid`, una confirmación pendiente por teléfono), sus CHECK y sus claves foráneas. No cambia ningún CHECK existente, no hay datos que migrar ni script que correr.

El canal queda **dormido** hasta que el dueño complete la lista de Meta: sin `WHATSAPP_APP_SECRET` el webhook responde 503 `not_configured`; con `AGENT_PROVIDER` vacío o `none`, ningún mensaje llama al modelo.

## Pasos en Replit (Shell), antes de Republish

```bash
corepack pnpm@12.4.2 install --frozen-lockfile
pnpm db:migrate
pnpm db:check
rm -rf node_modules
```

Después, Republish (`docs/BITACORA.md`, "Publicar con cambios de esquema").

## Secretos, por etapa

| Cuándo | Secreto | Valor |
|---|---|---|
| Después de W-01 | `WHATSAPP_APP_SECRET` | App Secret de la app de Meta (≥ 16) |
| Después de W-01 | `WHATSAPP_VERIFY_TOKEN` | cadena aleatoria ≥ 32, la misma que se pega en la configuración del webhook |
| Después de W-03 | `AGENT_PROVIDER` | `openai` (hasta entonces vacío o `none`) |
| Después de W-03 | `OPENAI_API_KEY` | clave de OpenAI con acceso a la Responses API |
| Después de W-03 | `AGENT_MODEL` | id vigente del modelo (propuesta: `gpt-5-mini`; confirmar en la página de modelos de OpenAI) |
| Después de W-03 | `WHATSAPP_ENABLED`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | `true`, token permanente de usuario del sistema (`whatsapp_business_messaging`, `whatsapp_business_management`) y el id del número dedicado de la Cloud API (el de los recordatorios o uno nuevo; el número de prueba de Meta solo para la primera prueba) |

El número de WhatsApp Business del dueño sigue en la app del celular: el agente escucha en el número de la Cloud API y el dueño le escribe desde su celular de siempre.

## Lista de Meta (dueño)

1. Webhook `https://llave15.cl/api/whatsapp/webhook`, token de verificación = `WHATSAPP_VERIFY_TOKEN`, "Verificar y guardar"; suscribir el campo `messages`.
2. En `/taller/asistente`, enlazar el celular del dueño (formato `+569…`).
3. Make.com: escenario cada 5–15 min → `POST https://llave15.cl/api/tareas/agente` con `Authorization: Bearer <TASKS_SECRET>`.
4. Humo: "hola" desde el celular enlazado → respuesta en WhatsApp y una fila `answered` con tokens en `/taller/asistente`.

## Abortar

`AGENT_PROVIDER=none` deja de llamar al modelo (el webhook sigue ingresando y responde el texto de "no configurado"); quitar la suscripción del webhook en Meta detiene la entrada. Las tablas quedan: nunca se borran filas.

La sesión coordinadora migra la base de desarrollo, verifica el esquema, corre la compuerta y revisa `/taller/asistente` en navegador antes de publicar.
