import { describe, expect, it } from "vitest";
import {
  EnvError,
  getAgentEnv,
  getWhatsAppInboundEnv,
  getWhatsAppSendEnv,
} from "../../src/lib/env.ts";

const KEY = "sk-prueba-0123456789abcdefghij";

describe("entorno del agente de WhatsApp", () => {
  it("por defecto queda dormido con el modelo propuesto", () => {
    expect(getAgentEnv({})).toEqual({
      provider: "none",
      openaiApiKey: undefined,
      model: "gpt-5-mini",
    });
    expect(getAgentEnv({ AGENT_PROVIDER: "", AGENT_MODEL: "" })).toMatchObject({
      provider: "none",
      model: "gpt-5-mini",
    });
  });

  it("con openai exige la clave y la nombra", () => {
    expect(() => getAgentEnv({ AGENT_PROVIDER: "openai" })).toThrow(EnvError);
    expect(() => getAgentEnv({ AGENT_PROVIDER: "openai", OPENAI_API_KEY: "" })).toThrow(
      /OPENAI_API_KEY/,
    );
    expect(() => getAgentEnv({ AGENT_PROVIDER: "openai", OPENAI_API_KEY: "corta" })).toThrow(
      /OPENAI_API_KEY/,
    );
    expect(getAgentEnv({ AGENT_PROVIDER: "openai", OPENAI_API_KEY: KEY })).toEqual({
      provider: "openai",
      openaiApiKey: KEY,
      model: "gpt-5-mini",
    });
  });

  it("acepta un modelo explícito y rechaza ids con mayúsculas, espacios o proveedores desconocidos", () => {
    expect(getAgentEnv({ AGENT_MODEL: "gpt-5.1-mini" })).toMatchObject({ model: "gpt-5.1-mini" });
    expect(() => getAgentEnv({ AGENT_MODEL: "GPT-5" })).toThrow(/AGENT_MODEL/);
    expect(() => getAgentEnv({ AGENT_MODEL: "gpt 5" })).toThrow(/AGENT_MODEL/);
    expect(() => getAgentEnv({ AGENT_PROVIDER: "anthropic" })).toThrow(/AGENT_PROVIDER/);
  });

  it("el webhook exige App Secret y token de verificación de al menos 16 caracteres", () => {
    expect(() => getWhatsAppInboundEnv({})).toThrow(EnvError);
    expect(() => getWhatsAppInboundEnv({ WHATSAPP_VERIFY_TOKEN: "x".repeat(16) })).toThrow(
      /WHATSAPP_APP_SECRET/,
    );
    expect(() =>
      getWhatsAppInboundEnv({
        WHATSAPP_APP_SECRET: "corto",
        WHATSAPP_VERIFY_TOKEN: "x".repeat(16),
      }),
    ).toThrow(/WHATSAPP_APP_SECRET/);
    expect(
      getWhatsAppInboundEnv({
        WHATSAPP_APP_SECRET: "a".repeat(16),
        WHATSAPP_VERIFY_TOKEN: "b".repeat(20),
      }),
    ).toEqual({ appSecret: "a".repeat(16), verifyToken: "b".repeat(20) });
  });

  it("el envío deshabilitado no exige nada y habilitado exige token y número, sin plantillas", () => {
    expect(getWhatsAppSendEnv({})).toEqual({
      enabled: false,
      accessToken: undefined,
      phoneNumberId: undefined,
      graphVersion: "v23.0",
    });
    expect(() => getWhatsAppSendEnv({ WHATSAPP_ENABLED: "true" })).toThrow(/WHATSAPP_ACCESS_TOKEN/);
    expect(
      getWhatsAppSendEnv({
        WHATSAPP_ENABLED: "true",
        WHATSAPP_ACCESS_TOKEN: "token-de-prueba",
        WHATSAPP_PHONE_NUMBER_ID: "123456789",
        WHATSAPP_GRAPH_VERSION: "v24.0",
      }),
    ).toEqual({
      enabled: true,
      accessToken: "token-de-prueba",
      phoneNumberId: "123456789",
      graphVersion: "v24.0",
    });
    expect(() =>
      getWhatsAppSendEnv({
        WHATSAPP_ENABLED: "true",
        WHATSAPP_ACCESS_TOKEN: "t",
        WHATSAPP_PHONE_NUMBER_ID: "abc",
      }),
    ).toThrow(/WHATSAPP_PHONE_NUMBER_ID/);
  });
  it("WHATSAPP_AGENT_* separa el número del agente y cae a WHATSAPP_* si falta", () => {
    const shared = {
      WHATSAPP_ENABLED: "true",
      WHATSAPP_ACCESS_TOKEN: "token-clientes",
      WHATSAPP_PHONE_NUMBER_ID: "111",
      WHATSAPP_APP_SECRET: "a".repeat(16),
      WHATSAPP_VERIFY_TOKEN: "b".repeat(16),
    };
    expect(getWhatsAppSendEnv(shared).phoneNumberId).toBe("111");
    const own = {
      ...shared,
      WHATSAPP_AGENT_ACCESS_TOKEN: "token-llave15",
      WHATSAPP_AGENT_PHONE_NUMBER_ID: "222",
      WHATSAPP_AGENT_APP_SECRET: "c".repeat(16),
      WHATSAPP_AGENT_VERIFY_TOKEN: "",
    };
    expect(getWhatsAppSendEnv(own)).toMatchObject({
      accessToken: "token-llave15",
      phoneNumberId: "222",
    });
    expect(getWhatsAppInboundEnv(own)).toEqual({
      appSecret: "c".repeat(16),
      verifyToken: "b".repeat(16),
    });
    expect(getWhatsAppSendEnv({ ...own, WHATSAPP_AGENT_ENABLED: "false" }).enabled).toBe(false);
  });
});
