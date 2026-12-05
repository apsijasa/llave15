import type { APIRoute } from "astro";
import { getDb } from "../../../server/db/client.ts";
import {
  defaultWebhookDeps,
  handleWebhookEvent,
  handleWebhookVerify,
} from "../../../server/whatsapp/webhook.ts";

export const prerender = false;

export const GET: APIRoute = ({ request }) => handleWebhookVerify(request, defaultWebhookDeps());

export const POST: APIRoute = ({ request }) =>
  handleWebhookEvent(request, getDb(), new Date(), defaultWebhookDeps());
