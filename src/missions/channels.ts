import { AlertsService } from '../ops/alerts.service';

/**
 * Por dónde le llegan a Javier los avisos de una misión. En la fase 1 hay un solo canal (Telegram); otro canal (correo,
 * la placa, WhatsApp) es otra clase con esta misma forma, agregada a `MissionsService.channels`.
 */
export interface MissionNotice { title: string; kind: string; label: string; text: string }
export interface MissionChannel {
  readonly name: string;
  /** Envía el aviso. Devuelve '' si salió, o por qué no. */
  send(n: MissionNotice): Promise<string>;
}

/** Telegram: el bot y el chat de siempre (TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID). */
export class TelegramChannel implements MissionChannel {
  readonly name = 'Telegram';
  constructor(private readonly alerts: AlertsService) {}
  async send(n: MissionNotice): Promise<string> { return (await this.alerts.send(`🎯 Misión «${n.title}» · ${n.label}\n${n.text}`)) || ''; }
}
