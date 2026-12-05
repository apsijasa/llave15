/** Constantes del agente de WhatsApp para el personal (BG-D59). Solo valores; sin lógica. */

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

/** El servidor, no el modelo, decide si el siguiente mensaje confirma o cancela una acción pendiente. */
export const CONFIRM_PATTERN = /^\s*(s[ií]|confirmo|confirmar|dale|ok|okey|listo|ya)\s*[.!]*\s*$/i;
export const CANCEL_PATTERN = /^\s*(no|cancela|cancelar|anula|anular|olv[ií]dalo)\s*[.!]*\s*$/i;
