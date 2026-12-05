import { describe, expect, it } from "vitest";
import { agentChannelStatus } from "../../src/server/agent/channel-status.ts";

describe("estado del canal del agente", () => {
  it("con el entorno vacío todo está apagado", () => {
    expect(agentChannelStatus({})).toEqual({ provider: false, sending: false, webhook: false });
  });

  it("cada pieza se enciende por separado, sin exponer valores", () => {
    expect(
      agentChannelStatus({
        AGENT_PROVIDER: "openai",
        OPENAI_API_KEY: "sk-prueba-0123456789abcdefghij",
      }),
    ).toMatchObject({ provider: true, sending: false, webhook: false });
    expect(
      agentChannelStatus({
        WHATSAPP_ENABLED: "true",
        WHATSAPP_ACCESS_TOKEN: "token-de-prueba",
        WHATSAPP_PHONE_NUMBER_ID: "111222333",
      }),
    ).toMatchObject({ provider: false, sending: true, webhook: false });
    expect(
      agentChannelStatus({
        WHATSAPP_APP_SECRET: "app-secret-de-prueba-0123456789",
        WHATSAPP_VERIFY_TOKEN: "token-de-verificacion-xyz",
      }),
    ).toMatchObject({ provider: false, sending: false, webhook: true });
  });

  it("un proveedor mal configurado cuenta como apagado", () => {
    expect(agentChannelStatus({ AGENT_PROVIDER: "openai" }).provider).toBe(false);
  });
});
