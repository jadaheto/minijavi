import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { AlertsService } from '../ops/alerts.service';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { DeepSeekService } from '../llm/deepseek.service';
import { ToolsService } from '../tools/tools.service';
import { UsageService } from '../usage/usage.service';
import { OwnerMemoryService } from '../memory/owner-memory.service';
import { RoutinesService } from '../routines/routines.service';
import { VisionService } from '../vision/vision.service';
import { OwnerTalksService } from '../talks/owner-talks.service';
import { AdkTasksService } from '../adk/adk-tasks.service';
import { WorkshopService } from '../workshop/workshop.service';
import { KnowledgeDocsService } from '../knowledge/knowledge-docs.service';
import { CapableModelService } from '../llm/capable.service';
import { ConnectionsService } from '../connections/connections.service';
import { ImagesService } from '../images/images.service';
import { MapsService } from '../maps/maps.service';
import { IdeasService } from '../ideas/ideas.service';
import { MusicService } from '../music/music.service';
import { AttachmentsService } from '../attachments/attachments.service';
import { TelegramService, TgButton, TgMessage, TgPress } from '../ops/telegram.service';
import { TG_MENU, TelegramChatService } from '../telegram/telegram-chat.service';
import { WhatsAppService } from './whatsapp.service';

const LAST_KEY = 'wa_dueno_ultimo', REMIND_KEY = 'wa_dueno_recordado';
const localHour = (tz: string, now: number) => { try { return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: tz || 'America/Bogota' }).format(new Date(now))) % 24; } catch { return new Date(now).getHours(); } };
/** Sesión del chat de WhatsApp del dueño (como TG_SESSION: un número que ninguna sesión de voz usa). */
export const WA_OWNER_SESSION = -101;
const WORDS = new Set([...TG_MENU.map((c) => c.command), 'ayuda', 'help', 'nuevo']);

/**
 * WhatsApp en modo dueño (pedido por Javier el 2026-12-21): lo que Javier escribe DESDE SU NÚMERO (`WHATSAPP_DUENO`) al
 * número del avatar se atiende como su chat de Telegram: mismas herramientas, mismas confirmaciones y mismas defensas.
 *
 * Esta clase es el «transporte»: tiene los mismos métodos que el chat usa de TelegramService, pero habla por la API de
 * WhatsApp y solo con ese número. Quién escribe lo certifica Meta: aquí solo entra lo que llegó con la firma de Meta
 * (un reenvío de otro sistema con X-Forward-Secret no cuenta) y cuyo remitente es exactamente ese número.
 *
 * Límite de WhatsApp: solo se puede responder dentro de las 24 horas siguientes al último mensaje de Javier. Si la
 * ventana está cerrada, el envío falla y se anota; los avisos por iniciativa propia siguen yendo por Telegram.
 */
@Injectable()
export class WaOwnerTransport implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(WaOwnerTransport.name);
  private inbox?: (m: TgMessage) => Promise<void>;
  private readonly prefixed = new Map<string, (p: TgPress) => Promise<void>>();
  private lastId = '';
  private lastTyping = 0;
  private count = 0;
  /** Lo último que se le envió (id de WhatsApp → texto), para saber a qué mensaje responde Javier. */
  private readonly sent = new Map<string, string>();
  /** Último mensaje de Javier: la ventana de 24 horas se cuenta desde ahí. */
  lastFrom = 0;

  /** Ventana para la que ya se mandó el recordatorio (el valor de `lastFrom` de ese momento). */
  private reminded = 0;
  /** Lo último que se le envió fue el recordatorio: un «ok» corto solo abre la ventana, no va al modelo. */
  private afterReminder = false;
  private timer?: NodeJS.Timeout;

  constructor(private readonly cfg: ConfigService, private readonly wa: WhatsAppService, @Optional() private readonly usage?: UsageService,
    @Optional() private readonly db?: DbService, @Optional() private readonly alerts?: AlertsService) {}

  async onModuleInit() {
    if (!this.enabled) return;
    try { await this.db?.ready; const get = async (k: string) => Number((await this.db!.query<{ value: string }>('SELECT value FROM meta WHERE key = $1', [k]))[0]?.value) || 0; if (this.db) { this.lastFrom = Math.max(this.lastFrom, await get(LAST_KEY)); this.reminded = await get(REMIND_KEY); } } catch { /* base nueva */ }
    if (this.alerts && this.cfg.whatsappOwnerNotices) { this.alerts.mirror = (t) => void this.notice(t); this.alerts.mirrorVoice = (a) => void this.noticeVoice(a); }
    if (this.cfg.whatsappOwnerRemind) { this.timer = setInterval(() => void this.remind().catch(() => undefined), 5 * 60_000); this.timer.unref(); }
  }
  onModuleDestroy() { clearInterval(this.timer); }
  private save(key: string, value: number) { void this.db?.query('INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, String(value)]).catch(() => undefined); }

  /** Un aviso del avatar (los mismos que van a Telegram) también a su WhatsApp, SOLO con la ventana de 24 horas abierta. */
  async notice(text: string): Promise<boolean> {
    if (!this.enabled || !this.cfg.whatsappOwnerNotices || !this.windowOpen || !text.trim()) return false;
    const ok = (await this.send(`🔔 ${text.trim()}`.slice(0, 3900))) !== null; if (ok) this.usage?.add('whatsapp_dueno_avisos');
    return ok;
  }
  /** La nota de voz de un aviso (el resumen de la mañana) también a su WhatsApp, con las mismas condiciones del texto. */
  async noticeVoice(audio: Buffer): Promise<boolean> {
    if (!this.enabled || !this.cfg.whatsappOwnerNotices || !this.windowOpen || !audio?.length) return false;
    const ok = await this.voice(audio); if (ok) this.usage?.add('whatsapp_dueno_avisos_voz');
    return ok;
  }
  /**
   * Recordatorio de que la ventana se va a cerrar, una vez por ventana: cuando faltan 2 horas o menos, o una hora antes
   * del horario silencioso si la ventana se cerraría durante la noche. Nunca en horario silencioso.
   */
  async remind(now = Date.now(), hour = localHour(this.cfg.timezone, now)): Promise<boolean> {
    if (!this.enabled || !this.cfg.whatsappOwnerRemind || !this.lastFrom || this.reminded === this.lastFrom) return false;
    const left = this.lastFrom + 24 * 3600_000 - now; if (left <= 5 * 60_000) return false;
    const [a, b] = this.cfg.noticesQuiet ?? [21, 7], quiet = a === b ? false : a > b ? hour >= a || hour < b : hour >= a && hour < b; if (quiet) return false;
    const beforeNight = a !== b && hour === (a + 23) % 24 && left <= (((b - hour + 24) % 24) + 1) * 3600_000;
    if (left > 2 * 3600_000 && !beforeNight) return false;
    const h = Math.max(1, Math.round(left / 3600_000));
    const sent = await this.send(`⏳ La ventana de WhatsApp conmigo se cierra en ${left < 5400_000 ? 'menos de una hora y media' : `unas ${h} horas`}. Respóndeme algo (un «ok» basta) para mantenerla abierta 24 horas más y seguir recibiendo aquí los avisos.`);
    if (sent === null) return false;
    this.reminded = this.lastFrom; this.save(REMIND_KEY, this.reminded); this.afterReminder = true; this.usage?.add('whatsapp_dueno_recordatorios');
    return true;
  }

  get enabled() { return this.cfg.whatsappOwnerChat && this.wa.canSend; }
  get windowOpen() { return Date.now() - this.lastFrom < 24 * 3600_000 - 60_000; }
  private get to() { return this.cfg.whatsappOwner; }
  private keep(id: string, text: string) { if (!id) return; this.sent.set(id, text.slice(0, 1500)); if (this.sent.size > 80) this.sent.delete(this.sent.keys().next().value as string); }

  onMessage(fn: (m: TgMessage) => Promise<void>) { this.inbox = fn; }
  onPrefix(prefix: string, fn: (p: TgPress) => Promise<void>) { this.prefixed.set(prefix, fn); }
  async setCommands(): Promise<boolean> { return false; } // WhatsApp no tiene menú de comandos

  /** «Escribiendo…»: en WhatsApp va pegado a marcar como leído el último mensaje, y dura hasta 25 s. */
  async action(): Promise<void> {
    if (!this.enabled || !this.lastId || Date.now() - this.lastTyping < 20_000) return;
    this.lastTyping = Date.now(); await this.wa.markRead(this.lastId, true);
  }
  async send(text: string, _buttons: TgButton[] = []): Promise<number | null> {
    if (!this.enabled || !text.trim()) return null;
    try { const id = await this.wa.sendText(this.to, text.trim()); this.keep(id, text); this.lastTyping = 0; this.afterReminder = false; return ++this.count; }
    catch (e) { if (/131047/.test((e as Error).message)) this.lastFrom = 0; // Meta dice que la ventana ya se cerró
      this.log.warn(`no se pudo responder al dueño por WhatsApp${this.windowOpen ? '' : ' (la ventana de 24 horas está cerrada)'}: ${(e as Error).message.slice(0, 160)}`); return null; }
  }
  async say(text: string): Promise<number> {
    let rest = text.trim(), n = 0;
    while (rest && n < 6) {
      let cut = rest.length <= 3800 ? rest.length : Math.max(rest.lastIndexOf('\n', 3800), rest.lastIndexOf('. ', 3800) + 1);
      if (cut < 1000) cut = Math.min(rest.length, 3800);
      if ((await this.send(rest.slice(0, cut).trim())) === null) break;
      n++; rest = rest.slice(cut).trim();
    }
    return n;
  }
  /**
   * Botones. WhatsApp admite hasta 3 botones de respuesta (título de 20) o una lista de hasta 10 filas (título de 24 y
   * descripción de 72); leído en su documentación el 2026-12-21. Si algo no cabe o falla, devuelve null y el chat manda
   * el texto solo (la lista numerada se sigue pudiendo pedir escribiendo).
   */
  async sendRows(text: string, rows: TgButton[][]): Promise<number | null> {
    const built = waInteractive(text, rows); if (!this.enabled || !built) return null;
    try {
      if (built.before) { const id = await this.wa.sendText(this.to, built.before); this.keep(id, built.before); }
      const id = await this.wa.sendInteractive(this.to, built.interactive); this.keep(id, text); this.lastTyping = 0; this.usage?.add('whatsapp_dueno_botones'); return ++this.count;
    } catch (e) { this.log.warn(`botones al dueño por WhatsApp: ${(e as Error).message.slice(0, 160)}`); return null; }
  }
  async voice(audio: Buffer): Promise<boolean> { if (!this.enabled) return false; try { await this.wa.sendAudio(this.to, audio); return true; } catch (e) { this.log.warn(`nota de voz al dueño: ${(e as Error).message.slice(0, 120)}`); return false; } }
  async sendMedia(file: Buffer, mime: string, filename: string, caption: string, _buttons: TgButton[] = []): Promise<number | null> {
    if (!this.enabled) return null;
    try { const id = /^image\/(jpeg|png|webp)$/.test(mime) ? await this.wa.sendImage(this.to, file, mime, caption) : await this.wa.sendDocument(this.to, file, mime, filename, caption); this.keep(id, caption); return ++this.count; }
    catch (e) { this.log.warn(`archivo al dueño por WhatsApp: ${(e as Error).message.slice(0, 160)}`); return null; }
  }
  async download(fileId: string, maxBytes: number): Promise<Buffer> { return (await this.wa.media(fileId, maxBytes)).buf; }

  /**
   * Un mensaje del webhook de Meta que viene del número de Javier. Quien llama ya comprobó la firma de Meta y el remitente.
   * Devuelve false si este canal no lo puede atender (apagado o sin quien escuche).
   */
  take(m: any): boolean {
    if (!this.enabled || !this.inbox || !m?.id) return false;
    const wasReminder = this.afterReminder; this.afterReminder = false;
    this.lastId = String(m.id); this.lastFrom = Date.now(); this.lastTyping = 0; this.save(LAST_KEY, this.lastFrom); this.usage?.add('whatsapp_dueno_mensajes');
    // Respuesta corta justo después del recordatorio: solo era para abrir la ventana. No va al modelo.
    if (wasReminder && m.type === 'text' && String(m.text?.body ?? '').trim().length <= 15) { void this.wa.markRead(this.lastId); void this.send('Listo, la ventana queda abierta 24 horas más. 👍'); return true; }
    const at = Number(m.timestamp) ? new Date(Number(m.timestamp) * 1000) : new Date();
    // Un botón o una fila de lista que el servidor mandó: lo atiende quien registró ese prefijo, sin pasar por el modelo.
    const pressed = String(m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id ?? '');
    if (m.type === 'interactive' && pressed) {
      const hit = [...this.prefixed.entries()].find(([prefix]) => pressed.startsWith(prefix));
      if (hit) { const say = async (t: string) => { if (t.trim()) await this.send(t); }; void hit[1]({ data: pressed.slice(0, 256), answer: say, edit: say }).catch((e) => this.log.error(`botón del dueño por WhatsApp: ${(e as Error).message}`)); return true; }
    }
    let text = String(m.text?.body ?? m.image?.caption ?? m.document?.caption ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '').slice(0, 12_000);
    // Sin menú de «/»: una palabra suelta que es un comando vale como ese comando («ayuda», «nuevo», «agenda», «voz siempre»).
    const word = text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (WORDS.has(word) || /^voz( \S+)?$/.test(word)) text = `/${word}`;
    const msg: TgMessage = { id: ++this.count, at, text, replyTo: m.context?.id ? this.sent.get(String(m.context.id)) : undefined };
    if (m.type === 'audio' && m.audio?.id) msg.voice = { fileId: String(m.audio.id), seconds: 0, bytes: 0 };
    else if (m.type === 'image' && m.image?.id) msg.photo = [{ fileId: String(m.image.id), bytes: 0 }];
    else if (m.type === 'document' && m.document?.id) msg.document = { fileId: String(m.document.id), name: String(m.document.filename ?? 'archivo').slice(0, 120), mime: String(m.document.mime_type ?? ''), bytes: 0 };
    else if (!text.trim()) msg.other = m.type === 'video' ? 'video' : m.type === 'sticker' ? 'sticker' : m.type === 'location' ? 'ubicación' : 'otro';
    void this.inbox(msg).catch((e) => this.log.error(`chat del dueño por WhatsApp: ${(e as Error).message}`));
    return true;
  }
}

const one = (t: string, max: number) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length <= max ? x : `${x.slice(0, max - 1).trimEnd()}…`; };
/**
 * Convierte un mensaje con botones de Telegram (filas de {text, data}) en un mensaje interactivo de WhatsApp.
 * Hasta 3 botones → botones de respuesta; de 4 a 10 → lista (más de 10: se quedan los 10 primeros). Un botón cuyo texto
 * es un número toma como descripción el renglón «n. …» del texto. Si el texto no cabe en el cuerpo, va antes como
 * mensaje normal (`before`) y el interactivo lleva solo la invitación.
 */
export function waInteractive(text: string, rows: TgButton[][]): { interactive: Record<string, unknown>; before?: string } | undefined {
  const buttons = rows.flat().filter((b) => b?.text && b?.data && b.data.length <= 200), body = text.trim();
  if (!buttons.length || !body) return undefined;
  if (buttons.length <= 3) {
    const fits = body.length <= 1024;
    return { ...(fits ? {} : { before: body.slice(0, 4096) }), interactive: { type: 'button', body: { text: fits ? body : '¿Qué hago con esta?' }, action: { buttons: buttons.map((b) => ({ type: 'reply', reply: { id: b.data, title: one(b.text, 20) } })) } } };
  }
  const lines = body.split('\n'), fits = body.length <= 4000, shown = body.replace(/Toca un número para abrirla\.?/, 'Toca «Elegir» para abrir una.');
  const list = buttons.slice(0, 10).map((b) => {
    const num = /^\d{1,2}$/.test(b.text.trim()) ? b.text.trim() : '', line = num ? lines.find((l) => l.startsWith(`${num}. `)) : undefined;
    return { id: b.data, title: num ? `Noticia ${num}` : one(b.text, 24), ...(line ? { description: one(line.slice(num.length + 2), 72) } : {}) };
  });
  return { ...(fits ? {} : { before: shown.slice(0, 4096) }), interactive: { type: 'list', body: { text: fits ? shown : 'Elige una de la lista.' }, action: { button: 'Elegir', sections: [{ title: 'Opciones', rows: list }] } } };
}

/** El chat del dueño por WhatsApp: el MISMO motor del de Telegram, con otro transporte, otro hilo y otra etiqueta. */
@Injectable()
export class WaOwnerChatService extends TelegramChatService {
  constructor(cfg: ConfigService, db: DbService, private readonly link: WaOwnerTransport, llm: DeepSeekService, tools: ToolsService, usage: UsageService,
    @Optional() memory?: OwnerMemoryService, @Optional() routines?: RoutinesService, @Optional() vision?: VisionService, @Optional() talks?: OwnerTalksService,
    @Optional() adk?: AdkTasksService, @Optional() workshop?: WorkshopService, @Optional() know?: KnowledgeDocsService, @Optional() capable?: CapableModelService,
    @Optional() connections?: ConnectionsService, @Optional() images?: ImagesService, @Optional() maps?: MapsService, @Optional() ideas?: IdeasService,
    @Optional() music?: MusicService, @Optional() files?: AttachmentsService) {
    super(cfg, db, link as unknown as TelegramService, llm, tools, usage, memory, routines, vision, talks, adk, workshop, know, capable, connections, images, maps, ideas, music, files);
  }
  get enabled(): boolean { return this.cfg.whatsappOwnerChat; }
  protected get chan() { return { id: 'whatsapp' as const, table: 'wa_owner_messages', session: WA_OWNER_SESSION, voiceKey: 'wa_dueno_voz', label: 'WhatsApp' }; }
}
