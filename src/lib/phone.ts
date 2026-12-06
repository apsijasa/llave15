/**
 * Celular chileno a E.164, con las mismas reglas que `normalizePhone` del servidor
 * (`src/server/api/handlers.ts`): 9 dígitos que empiezan con 9, o 11 que empiezan con 569.
 * Vive aquí para que el `<script>` de la recepción valide sin importar el servidor.
 */
export function normalizeMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("569")) return `+${digits}`;
  if (digits.length === 9 && digits.startsWith("9")) return `+56${digits}`;
  return null;
}

/** `+56912345678` → `+56 9 1234 5678`; cualquier otro valor queda igual. */
export function formatMobile(e164: string): string {
  const match = /^\+569(\d{4})(\d{4})$/.exec(e164);
  return match ? `+56 9 ${match[1]} ${match[2]}` : e164;
}
