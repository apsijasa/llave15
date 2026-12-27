import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { bookings, branches, createdAt, instant, updatedAt, users } from "./schema.ts";

/**
 * Agente operador de WhatsApp para el personal (BG-D62, serie W). Archivo dieciocho de la cadena;
 * importa solo de `schema.ts`. El teléfono es único en toda la plataforma porque el webhook de Meta
 * llega sin contexto de taller.
 */
export const agentPhones = pgTable(
  "agent_phones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    phoneE164: text("phone_e164").notNull(),
    label: text("label").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    lastSeenAt: instant("last_seen_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_agent_phones_phone").on(t.phoneE164),
    index("idx_agent_phones_branch").on(t.branchId),
    check("agent_phones_phone_check", sql`phone_e164 ~ '^\\+[1-9][0-9]{7,14}$'`),
  ],
);

/** Ventana de conversación y ledger de entradas y salidas; `wamid` único evita los reintentos de Meta. */
export const agentMessages = pgTable(
  "agent_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    phoneId: uuid("phone_id")
      .notNull()
      .references(() => agentPhones.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    direction: text("direction").notNull(),
    wamid: text("wamid"),
    body: text("body").notNull(),
    status: text("status").notNull().default("received"),
    metaTimestamp: instant("meta_timestamp"),
    claimedAt: instant("claimed_at"),
    answeredAt: instant("answered_at"),
    replyToId: uuid("reply_to_id").references((): AnyPgColumn => agentMessages.id, {
      onDelete: "restrict",
    }),
    model: text("model"),
    promptVersion: text("prompt_version"),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    steps: jsonb("steps").$type<unknown[]>().notNull().default([]),
    errorCode: text("error_code"),
    purgedAt: instant("purged_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_agent_messages_wamid").on(t.wamid).where(sql`wamid is not null`),
    index("idx_agent_messages_phone_created").on(t.phoneId, t.createdAt),
    index("idx_agent_messages_branch_created").on(t.branchId, t.createdAt),
    index("idx_agent_messages_status_claimed").on(t.status, t.claimedAt),
    check("agent_messages_direction_check", sql`direction in ('in', 'out')`),
    check(
      "agent_messages_status_check",
      sql`status in ('received', 'processing', 'answered', 'failed', 'ignored', 'sent')`,
    ),
    check("agent_messages_tokens_check", sql`tokens_in >= 0 and tokens_out >= 0`),
  ],
);

/** Escritura propuesta por el modelo que espera el "SÍ" del personal; una pendiente por teléfono. */
export const agentPendingActions = pgTable(
  "agent_pending_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    phoneId: uuid("phone_id")
      .notNull()
      .references(() => agentPhones.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => agentMessages.id, { onDelete: "restrict" }),
    tool: text("tool").notNull(),
    args: jsonb("args").$type<unknown>().notNull(),
    summary: text("summary").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: instant("expires_at").notNull(),
    resolvedAt: instant("resolved_at"),
    resultCode: text("result_code"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_agent_pending_actions_open").on(t.phoneId).where(sql`status = 'pending'`),
    index("idx_agent_pending_actions_branch").on(t.branchId),
    check(
      "agent_pending_actions_status_check",
      sql`status in ('pending', 'confirmed', 'cancelled', 'expired', 'failed')`,
    ),
  ],
);

export const agentTables = [agentPhones, agentMessages, agentPendingActions] as const;

/**
 * Claves de idempotencia del agente de reservas (`POST /api/agente/reservas`). Guarda solo el hash
 * de la `Idempotency-Key`; repetirla devuelve la reserva ya creada sin otro correo.
 */
export const agentBookingKeys = pgTable(
  "agent_booking_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    keyHash: text("key_hash").notNull(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("uq_agent_booking_keys_hash").on(t.branchId, t.keyHash)],
);
