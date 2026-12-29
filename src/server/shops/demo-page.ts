import { getAppEnv } from "../../lib/env.ts";
import type { SiteLang } from "../../lib/platform-site.ts";
import { clientIp } from "../api/client-ip.ts";
import { isAllowedOrigin } from "../api/handlers.ts";
import { forbiddenResponse } from "../auth/permissions.ts";
import { getDb } from "../db/client.ts";
import { type DemoSubmitResult, submitDemoRequest } from "./demo-submit.ts";

export type DemoPageState = {
  errorCode: Extract<DemoSubmitResult, { ok: false }>["code"] | null;
  fieldErrors: string[];
  submitted: Record<string, string>;
  status: number;
};

export type DemoPageInput = {
  request: Request;
  /** `Astro.clientAddress` lanza sin adaptador: se pide como función. */
  clientAddress: () => string;
  lang: SiteLang;
  /** Ruta de la propia página, para la redirección 303 tras guardar. */
  path: string;
};

function addressOrNull(read: () => string): string | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** GET y POST de `/demo` y `/en/demo`: devuelve la respuesta, o el estado que pinta la página. */
export async function handleDemoPage(input: DemoPageInput): Promise<Response | DemoPageState> {
  const state: DemoPageState = { errorCode: null, fieldErrors: [], submitted: {}, status: 200 };
  if (input.request.method !== "POST") return state;
  if (!isAllowedOrigin(input.request)) return forbiddenResponse();
  const form = await input.request.formData();
  state.submitted = Object.fromEntries([...form].map(([key, value]) => [key, String(value)]));
  const result = await submitDemoRequest(getDb(), state.submitted, {
    ip: clientIp(input.request, addressOrNull(input.clientAddress)),
    now: new Date(),
    notify: { appUrl: getAppEnv().APP_URL, lang: input.lang },
  });
  if (result.ok) {
    return new Response(null, {
      status: 303,
      headers: { location: `${input.path}?enviado=1`, "cache-control": "no-store" },
    });
  }
  state.errorCode = result.code;
  if (result.code === "validation_error") state.fieldErrors = result.fields;
  state.status =
    result.code === "validation_error" ? 422 : result.code === "rate_limited" ? 429 : 403;
  return state;
}
