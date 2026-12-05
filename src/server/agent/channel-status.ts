import { EnvError, getAgentEnv, getWhatsAppInboundEnv, getWhatsAppSendEnv } from "../../lib/env.ts";

type EnvSource = Record<string, string | undefined>;

/** Si el canal está configurado, sin exponer ningún valor: tres sí/no para `/taller/asistente`. */
export type ChannelStatus = { provider: boolean; sending: boolean; webhook: boolean };

function safely(read: () => boolean): boolean {
  try {
    return read();
  } catch (error) {
    if (error instanceof EnvError) return false;
    throw error;
  }
}

export function agentChannelStatus(source: EnvSource = process.env): ChannelStatus {
  return {
    provider: safely(() => {
      const env = getAgentEnv(source);
      return env.provider !== "none" && Boolean(env.openaiApiKey);
    }),
    sending: safely(() => getWhatsAppSendEnv(source).enabled),
    webhook: safely(() => {
      getWhatsAppInboundEnv(source);
      return true;
    }),
  };
}
