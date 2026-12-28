import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTransport, isReservedRecipient } from "../../src/server/email/transport.ts";

const send = vi.hoisted(() => vi.fn(async (_payload: unknown) => ({ error: null })));

vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

const env = {
  EMAIL_TRANSPORT: "resend" as const,
  RESEND_API_KEY: "re_x",
  EMAIL_FROM: "avisos@llave15.cl",
  EMAIL_REPLY_TO: "avisos@llave15.cl",
  SHOP_NOTIFY_EMAIL: "avisos@llave15.cl",
};
const message = { subject: "Prueba", html: "<p>hola</p>", text: "hola" };

describe("direcciones de ejemplo", () => {
  beforeEach(() => send.mockClear());

  it("no se envían y no cuentan como fallo", async () => {
    await createTransport(env).send({ ...message, to: "contacto@example.com" });
    expect(send).not.toHaveBeenCalled();
  });

  it("las direcciones reales sí se envían", async () => {
    await createTransport(env).send({ ...message, to: "info@vectorbikes.cl" });
    expect(send).toHaveBeenCalledOnce();
  });

  it("reconoce solo los dominios reservados", () => {
    for (const to of ["a@example.com", "a@EXAMPLE.org", "a@correo.example.net", "a@taller.test"]) {
      expect(isReservedRecipient(to)).toBe(true);
    }
    for (const to of ["a@gmail.com", "a@myexample.com", "a@example.com.cl", "test@llave15.cl"]) {
      expect(isReservedRecipient(to)).toBe(false);
    }
  });
});
