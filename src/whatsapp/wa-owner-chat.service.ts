import { Injectable, Logger, Optional } from '@nestjs/common';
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
export class WaOwnerTransport {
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

  constructor(private readonly cfg: ConfigService, private readonly wa: WhatsAppService, @Optional() private readonly usage?: UsageService) {}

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
    try { const id = await this.wa.sendText(this.to, text.trim()); this.keep(id, text); this.lastTyping = 0; return ++this.count; }
    catch (e) { this.log.warn(`no se pudo responder al dueño por WhatsApp${this.windowOpen ? '' : ' (la ventana de 24 horas está cerrada)'}: ${(e as Error).message.slice(0, 160)}`); return null; }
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
  /** Sin botones todavía: devuelve null y el chat manda el texto solo. */
  async sendRows(_text: string, _rows: TgButton[][]): Promise<number | null> { return null; }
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
    this.lastId = String(m.id); this.lastFrom = Date.now(); this.lastTyping = 0; this.usage?.add('whatsapp_dueno_mensajes');
    const at = Number(m.timestamp) ? new Date(Number(m.timestamp) * 1000) : new Date();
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
