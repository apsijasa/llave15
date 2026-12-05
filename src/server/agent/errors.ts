/** Textos para el personal por código de error del dominio o del proveedor; nunca el código crudo. */

const TEXTS: Record<string, string> = {
  forbidden: "Tu rol no tiene permiso para eso.",
  not_found: "No encontré eso en el taller. Revisa el número o el código.",
  validation_error: "Me faltan datos o vienen mal. Dime de nuevo con el detalle completo.",
  invalid_transition: "La orden no puede pasar a ese estado desde el estado en que está.",
  slot_unavailable: "Esa hora ya no está libre. Pídeme las horas libres del día.",
  phone_limit: "Ese teléfono ya tiene una reserva próxima. Cancélala antes de reservar otra.",
  duplicate: "Ya existe un cliente con ese teléfono. Dime si quieres usar el existente.",
  booking_taken: "Esa reserva ya tiene una orden iniciada.",
  quota: "Se alcanzó la cuota del día para este canal. Sigue desde la tablet.",
  rate_limited: "Muchos mensajes seguidos. Espera unos minutos y vuelve a escribir.",
  http_429: "El asistente está saturado en este momento. Inténtalo en un minuto.",
  http_5xx: "El asistente no respondió. Inténtalo de nuevo en un momento.",
  http_4xx: "El asistente rechazó la consulta. Si se repite, avisa a soporte.",
  network: "No pude conectarme con el asistente. Inténtalo de nuevo.",
  timeout: "El asistente tardó demasiado. Inténtalo de nuevo con una pregunta más corta.",
  bad_json: "El asistente devolvió una respuesta ilegible. Inténtalo de nuevo.",
  bad_shape: "El asistente devolvió una respuesta ilegible. Inténtalo de nuevo.",
  not_configured: "El asistente no está configurado todavía. Sigue desde la tablet.",
  budget: "Me quedé sin tiempo para terminar eso. Pregunta algo más acotado.",
  window_closed: "Pasó más de un día desde tu mensaje y ya no puedo responderlo por WhatsApp.",
  length: "La respuesta era muy larga y la corté. Pídeme el resto si lo necesitas.",
  send_failed: "No pude enviar la respuesta por WhatsApp.",
  tool_not_found: "Eso no lo puedo hacer por este canal.",
  unknown_sender: "Este número no está enlazado a un usuario del taller.",
  user_not_found: "No encontré a esa persona en el taller.",
  user_without_permission: "Esa persona no tiene permiso para usar el asistente.",
  phone_taken: "Ese teléfono ya está enlazado.",
  reception_pending:
    "Esa orden todavía no terminó su recepción: completa la firma y las fotos en la tablet antes de cambiar su estado.",
  balance_pending: "Esa orden tiene saldo pendiente; el pago se registra en la tablet.",
  ambiguous: "Hay más de una coincidencia; dime cuál con el nombre completo.",
  not_reschedulable: "Esa reserva ya no se puede reprogramar.",
  unchanged: "La reserva ya estaba en esa fecha y hora.",
  expired: "La acción pendiente venció. Pídemela de nuevo si todavía la quieres.",
};

export const DEFAULT_ERROR_TEXT =
  "No pude completar eso. Inténtalo de nuevo o hazlo desde la tablet.";

export function userTextForCode(code: string): string {
  return TEXTS[code] ?? DEFAULT_ERROR_TEXT;
}
