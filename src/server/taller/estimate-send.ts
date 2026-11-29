import { z } from "zod";
import { getEmailEnv } from "../../lib/env.ts";
import { log } from "../../lib/log.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { estimates } from "../db/schema-estimates.ts";
import { emailBrand, senderFor } from "../email/brand.ts";
import { estimateEmail } from "../email/estimate-templates.ts";
import { sendShopCopy } from "../email/notifications.ts";
import type { NotifyDeps } from "../email/notifications.ts";
import { createTransport } from "../email/transport.ts";
import type { EmailTransport } from "../email/transport.ts";
import { profileForBranch } from "../shops/profile.ts";
import { formatEstimateNumber } from "./estimate-rules.ts";
import {
  auditEstimate,
  estimateCanEdit,
  estimateScope,
  getEstimate,
  lockEstimate,
} from "./estimates.ts";

async function prepareSend(tx: AppDb, actor: SessionUser, id: string, now: Date) {
  const row = await lockEstimate(tx, actor, id);
  if (!row) return { ok: false, code: "not_found" } as const;
  if (!estimateCanEdit(row, now)) return { ok: false, code: "not_editable" } as const;
  const detail = await getEstimate(tx, actor, id, now);
  if (!detail) return { ok: false, code: "not_found" } as const;
  if (detail.lines.length === 0) return { ok: false, code: "no_items" } as const;
  if (!detail.customer.email) return { ok: false, code: "no_email" } as const;
  await tx
    .update(estimates)
    .set({ lastSentAt: now, updatedAt: now })
    .where(estimateScope(actor, id));
  await auditEstimate(
    tx,
    actor,
    id,
    "estimate.sent",
    { totalClp: row.totalClp, items: detail.lines.length },
    now,
  );
  return { ok: true, detail, customerEmail: detail.customer.email } as const;
}
function redactedTransport(transport: EmailTransport): EmailTransport {
  return {
    send: async (message) => {
      try {
        await transport.send(message);
      } catch {
        throw new Error("No se pudo enviar el correo de cotización.");
      }
    },
  };
}
async function deliverEstimate(
  db: AppDb,
  actor: SessionUser,
  detail: NonNullable<Awaited<ReturnType<typeof getEstimate>>>,
  customerEmail: string,
  deps: NotifyDeps,
) {
  const profile = await profileForBranch(db, actor.branchId);
  if (!profile) throw new Error("No se encontró el perfil del taller.");
  const brand = emailBrand(profile);
  const base = deps.env ?? getEmailEnv();
  const env = {
    ...base,
    EMAIL_FROM: senderFor(profile, base.EMAIL_FROM),
    EMAIL_REPLY_TO: brand.replyTo,
    SHOP_NOTIFY_EMAIL: brand.notifyEmail,
  };
  const transport = redactedTransport(deps.transport ?? createTransport(env));
  const number = formatEstimateNumber(detail.estimate.number);
  const email = estimateEmail(brand, {
    ...detail.estimate,
    number,
    customerName: detail.customer.name,
    items: detail.lines,
  });
  await transport.send({ to: customerEmail, ...email });
  await sendShopCopy(transport, env, customerEmail, email, number);
}
export async function sendEstimate(
  db: AppDb,
  actor: SessionUser,
  id: string,
  now: Date,
  deps: NotifyDeps = {},
) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  if (!z.uuid().safeParse(id).success) return { ok: false, code: "validation_error" } as const;
  const prepared = await db.transaction((tx) => prepareSend(tx, actor, id, now));
  if (!prepared.ok) return prepared;
  try {
    await deliverEstimate(db, actor, prepared.detail, prepared.customerEmail, deps);
  } catch {
    log.error("email.failed", { kind: "estimate", estimateId: id });
    return { ok: false, code: "send_failed" } as const;
  }
  return { ok: true, totalClp: prepared.detail.estimate.totalClp } as const;
}
