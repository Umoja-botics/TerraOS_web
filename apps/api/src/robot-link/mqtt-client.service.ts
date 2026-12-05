/**
 * Connexion de l'API au broker MQTT (un seul client pour toute la flotte).
 *
 * ENV :
 *   MQTT_URL        mqtt://host:1883 | mqtts://host:8883  (vide → MQTT désactivé)
 *   MQTT_USERNAME   / MQTT_PASSWORD  identifiants de l'API sur le broker
 *   MQTT_CA_FILE    CA PEM pour un broker TLS auto-signé (optionnel)
 *   MQTT_CLIENT_ID  défaut terra-api
 *
 * Sécurité : aucune commande n'est mise en file hors connexion. MQTT.js
 * rejouerait sinon à la reconnexion des commandes périmées (START, relâchement
 * d'e-stop…). Broker déconnecté → la commande échoue immédiatement.
 */
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { connect, type IClientOptions, type MqttClient } from 'mqtt';
import type { LinkResult } from './robot-command';
import { topic, type MqttMessage } from './mqtt-topics';

export type MqttMessageHandler = (topic: string, payload: Buffer, retained: boolean) => void;

/** Abonnements télémétrie de toute la flotte (contrat Terra). */
export const TELEMETRY_SUBSCRIPTIONS = ['terra/+/telemetry/#', 'terra/+/presence/#'];

@Injectable()
export class MqttClientService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttClientService.name);
  private client: MqttClient | null = null;
  private readonly handlers: MqttMessageHandler[] = [];

  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return this.client !== null;
  }

  get connected(): boolean {
    return this.client?.connected ?? false;
  }

  onModuleInit(): void {
    const url = this.config.get<string>('MQTT_URL')?.trim();
    if (!url) {
      this.logger.log('MQTT_URL non défini : lien MQTT désactivé (robots en bridge HTTP uniquement)');
      return;
    }
    const caFile = this.config.get<string>('MQTT_CA_FILE')?.trim();
    const options: IClientOptions = {
      clientId: this.config.get<string>('MQTT_CLIENT_ID') || 'terra-api',
      username: this.config.get<string>('MQTT_USERNAME') || undefined,
      password: this.config.get<string>('MQTT_PASSWORD') || undefined,
      reconnectPeriod: 2000,
      connectTimeout: 10_000,
      clean: true,
      queueQoSZero: false,
      ...(caFile ? { ca: readFileSync(caFile) } : {}),
    };
    this.client = connect(url, options);
    this.client.on('connect', () => {
      this.logger.log(`MQTT connecté (${redact(url)})`);
      this.client?.subscribe(TELEMETRY_SUBSCRIPTIONS, { qos: 0 }, (err) => {
        if (err) this.logger.error(`Souscription télémétrie échouée : ${err.message}`);
      });
    });
    this.client.on('reconnect', () => this.logger.warn('MQTT reconnexion…'));
    this.client.on('error', (err) => this.logger.warn(`MQTT erreur : ${err.message}`));
    this.client.on('message', (t, payload, packet) => {
      for (const handler of this.handlers) {
        try { handler(t, payload, packet.retain); } catch (err) {
          this.logger.warn(`Traitement MQTT ${t} : ${String(err)}`);
        }
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.endAsync().catch(() => undefined);
  }

  onMessage(handler: MqttMessageHandler): void {
    this.handlers.push(handler);
  }

  async publish(fleet: string, messages: MqttMessage[]): Promise<LinkResult> {
    if (!this.client) return { ok: false, error: 'mqtt_disabled' };
    if (!this.client.connected) return { ok: false, error: 'mqtt_disconnected' };
    try {
      for (const m of messages) {
        await withTimeout(
          this.client.publishAsync(topic(fleet, m.suffix), JSON.stringify(m.payload), { qos: m.qos }),
          PUBLISH_TIMEOUT_MS,
        );
      }
      return { ok: true };
    } catch (err) {
      this.logger.warn(`Publication MQTT échouée (${fleet}) : ${String(err)}`);
      return { ok: false, error: 'mqtt_publish_failed' };
    }
  }
}

/** PUBACK attendu au plus ce délai : un appel HTTP/WS ne reste jamais bloqué. */
const PUBLISH_TIMEOUT_MS = 3000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`pas d'accusé broker sous ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function redact(url: string): string {
  return url.replace(/\/\/[^@/]*@/, '//***@');
}
