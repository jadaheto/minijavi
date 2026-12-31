import { AlertsService } from '../ops/alerts.service';
import type { TelegramService } from '../ops/telegram.service';

/**
 * Por dónde le llegan a Javier los avisos de una misión. En la fase 1 hay un solo canal (Telegram); otro canal (correo,
 * la placa, WhatsApp) es otra clase con esta misma forma, agregada a `MissionsService.channels`.
 *
 * Fase 2: un canal puede además PREGUNTAR (`ask`): manda una solicitud con sus dos botones y, cuando ya se decidió por
 * cualquier vía, `settle` deja el mensaje sin botones y con el resultado.
 */
export interface MissionNotice { title: string; kind: string; label: string; text: string }
export interface MissionAsk { id: number; nonce: string; text: string }
export interface MissionChannel {
  readonly name: string;
  /** Envía el aviso. Devuelve '' si salió, o por qué no. */
  send(n: MissionNotice): Promise<string>;
  /** Envía una solicitud con botones de sí y no. Devuelve el número del mensaje (para quitarle los botones después) o null. */
  ask?(a: MissionAsk): Promise<number | null>;
  settle?(messageId: number, text: string): Promise<void>;
}

/** El dato de cada botón: `msa:<solicitud>:<clave>` = sí, `msr:…` = no. La clave es al azar y de un solo uso. */
export const YES = 'msa:', NO = 'msr:';

/** Telegram: el bot y el chat de siempre (TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID). Los botones necesitan que el bot escuche. */
export class TelegramChannel implements MissionChannel {
  readonly name = 'Telegram';
  constructor(private readonly alerts: AlertsService, private readonly tg?: TelegramService) {}
  async send(n: MissionNotice): Promise<string> { return (await this.alerts.send(`🎯 Misión «${n.title}» · ${n.label}\n${n.text}`)) || ''; }
  async ask(a: MissionAsk): Promise<number | null> {
    if (!this.tg) { await this.alerts.send(a.text); return null; }
    const id = await this.tg.send(a.text, [{ text: '✅ Sí, hazlo', data: `${YES}${a.id}:${a.nonce}` }, { text: '✖️ No', data: `${NO}${a.id}:${a.nonce}` }]);
    if (id === null) await this.alerts.send(a.text); // sin botones (bot sin escucha): al menos llega el texto
    return id;
  }
  async settle(messageId: number, text: string): Promise<void> { await this.tg?.edit(messageId, text); }
}
