import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type ConnectionState = "idle" | "connecting" | "connected" | "reconnecting";

export type TransportConfig =
  | {
      kind: "serial";
      path: string;
      baudRate: number;
      dataBits: number;
      parity: string;
      stopBits: number;
      flowControl: string;
    }
  | { kind: "tcp"; host: string; port: number };

export type TransportEvent =
  | { session: string; type: "data"; data: number[] }
  | { session: string; type: "closed"; error: string | null };

export const transport = {
  ports: () => invoke<string[]>("serial_ports"),
  connect: (session: string, config: TransportConfig) => invoke<void>("transport_connect", { session, config }),
  send: (session: string, data: number[]) => invoke<void>("transport_send", { session, data }),
  disconnect: (session: string) => invoke<void>("transport_disconnect", { session }),
  listen: (handler: (event: TransportEvent) => void) =>
    listen<TransportEvent>("transport-event", ({ payload }) => handler(payload)),
};

export type BrokerConfig = {
  url: string;
  clientId: string;
  username: string;
  password: string;
  reconnectPeriod: number;
  cleanSession: boolean;
};

export type BrokerAction =
  | { type: "subscribe"; topic: string; qos: number }
  | { type: "unsubscribe"; topic: string }
  | { type: "publish"; topic: string; qos: number; retain: boolean; payload: string };

export type BrokerEvent =
  | { type: "connecting" | "connected" | "unsubscribed" }
  | { type: "reconnecting" | "closed"; error: string | null }
  | { type: "subscribed"; accepted: boolean }
  | { type: "message"; topic: string; data: number[]; qos: number; retain: boolean; duplicate: boolean };

export const broker = {
  connect: (session: string, config: BrokerConfig) => invoke<void>("mqtt_connect", { session, config }),
  disconnect: (session: string) => invoke<void>("mqtt_disconnect", { session }),
  action: (session: string, action: BrokerAction) => invoke<void>("mqtt_action", { session, action }),
  listen: (handler: (session: string, event: BrokerEvent) => void) =>
    listen<{ session: string; event: BrokerEvent }>("mqtt-event", ({ payload }) =>
      handler(payload.session, payload.event),
    ),
};

export function newSession() {
  return Array.from(crypto.getRandomValues(new Uint32Array(2)), (value) => value.toString(16)).join("-");
}
