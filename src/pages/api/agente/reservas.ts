import type { APIRoute } from "astro";
import { handleAgentBooking } from "../../../server/api/agent-booking.ts";
import { getDb } from "../../../server/db/client.ts";
import { notifyBookingCreated } from "../../../server/email/notifications.ts";

export const prerender = false;

export const POST: APIRoute = ({ request }) => {
  const db = getDb();
  return handleAgentBooking(request, {
    db,
    now: new Date(),
    onCreated: (booking, token) => notifyBookingCreated(booking, token, {}, [], db),
  });
};
