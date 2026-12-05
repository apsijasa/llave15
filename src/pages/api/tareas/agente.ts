import type { APIRoute } from "astro";
import { handleAgentTask } from "../../../server/api/task-handlers-agent.ts";
import { getDb } from "../../../server/db/client.ts";

export const prerender = false;

export const POST: APIRoute = ({ request }) => handleAgentTask(request, getDb(), new Date());
