import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '../config/config.service';

export interface TgButton { text: string; data: string }
/** Un boton pulsado en un mensaje del bot. `answer` le responde a quien lo pulso; `edit` cambia el mensaje y le quita los botones. */
export interface TgPress { data: string; answer(text: string): Promise<void>; edit(text: string): Promise<void> }

/** Un mensaje que Javier le escribió al bot en su chat privado. Solo llega lo ya comprobado (chat configurado, privado, de una persona). */
export interface TgMessage { id: number; at: Date; text: string; voice?: { fileId: string; seconds: number; bytes: number }; photo?: { fileId: string; bytes: number }[]; /** Un archivo adjunto (PDF, imagen enviada como archivo…). */ document?: { fileId: string; name: string; mime: string; bytes: number }; /** Texto del mensaje DEL BOT al que Javier respondió con la función de responder de Telegram (un aviso, una respuesta anterior). */ replyTo?: string; other?: string }

/**
 * Telegram con botones (etapa 2b, pedida por Javier el 2026-11-18). Hasta ahora el avatar solo ENVIABA por Telegram; para
 * que Javier apruebe o rechace con un toque hay que recibir la pulsacion. Decision de Javier: por consulta periodica
 * (getUpdates con espera larga), sin registrar un webhook en el bot.
 * Verificado en core.telegram.org/bots/api el 2026-11-18:
 *  - sendMessage con reply_markup {inline_keyboard: [[{text, callback_data}]]}; callback_data de 1 a 64 bytes.
 *  - getUpdates {offset, timeout, allowed_updates}: se confirma lo recibido pidiendo offset = ultimo update_id + 1; las
 *    novedades se guardan 24 horas; NO funciona si el bot tiene un webhook (getWebhookInfo.url no vacio).
 *  - La pulsacion llega como update.callback_query {id, from, message{message_id, chat{id}}, data}; hay que responder con
 *    answerCallbackQuery o el boton se queda "cargando".
 *  - editMessageText {chat_id, message_id, text, reply_markup} cambia el mensaje (teclado vacio = sin botones).
 * Seguridad: solo cuenta una pulsacion hecha en el chat configurado (TELEGRAM_CHAT_ID). Nunca se borra ni se cambia el
 * webhook del bot: si tiene uno, los botones quedan apagados y se aprueba desde el panel.
 * OJO: solo UN proceso puede consultar un mismo bot. Un servidor local con el mismo token le quitaria las pulsaciones a
 * produccion: en local usar TELEGRAM_BUTTONS=0 (o dejar el token vacio).
 */
@Injectable()
export class TelegramService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(TelegramService.name);
  private handler?: (press: TgPress) => Promise<void>;
  private prefixed = new Map<string, (press: TgPress) => Promise<void>>();
  private inbox?: (msg: TgMessage) => Promise<void>;
  private stop = new AbortController();
  private offset = 0;
  /** Por que no hay botones ('' = funcionando o aun sin arrancar). Lo muestra el panel. */
  problem = '';
  polling = false;

  constructor(private readonly cfg: ConfigService) {}
  get enabled() { return !!(this.cfg.telegramBotToken && this.cfg.telegramChatId); }
  private api(method: string, body: unknown, signal?: AbortSignal) {
    return fetch(`https://api.telegram.org/bot${this.cfg.telegramBotToken}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(10_000) });
  }

  /**
   * Quien atiende los MENSAJES de Javier (el chat de modo dueño). Bot API 10.5 leída el 2026-12-11: getUpdates con
   * allowed_updates ["message", "callback_query"]; Message {message_id, from{is_bot}, chat{id, type "private"|…}, date en
   * segundos, text, voice{file_id, duration, file_size}, photo[]{file_id, file_size}}; sendChatAction "typing" dura 5 s o
   * hasta que llega un mensaje del bot; getFile → file_path, descarga en /file/bot<token>/<file_path>, hasta 20 MB.
   */
  onMessage(fn: (msg: TgMessage) => Promise<void>) { this.inbox = fn; }
  /**
   * El menú de comandos del bot, SOLO en el chat de Javier (Bot API 10.5 leída el 2026-12-12: setMyCommands con
   * `commands` [{command: 1-32 minúsculas, dígitos o _; description: 1-256}] y `scope` {type: 'chat', chat_id}).
   */
  async setCommands(list: { command: string; description: string }[]): Promise<boolean> {
    if (!this.enabled) return false;
    const commands = list.filter((c) => /^[a-z0-9_]{1,32}$/.test(c.command) && c.description.trim()).slice(0, 100).map((c) => ({ command: c.command, description: c.description.trim().slice(0, 256) }));
    try { const res = await this.api('setMyCommands', { commands, scope: { type: 'chat', chat_id: /^-?\d+$/.test(String(this.cfg.telegramChatId)) ? Number(this.cfg.telegramChatId) : String(this.cfg.telegramChatId) } }, AbortSignal.timeout(10_000)); const d: any = await res.json().catch(() => ({})); if (!d?.ok) this.log.warn(`no se pudo poner el menú de comandos (${String(d?.description ?? res.status).slice(0, 120)})`); return !!d?.ok; }
    catch (e) { this.log.warn(`no se pudo poner el menú de comandos (${(e as Error).message.replace(/bot[^/]+/g, 'bot…').slice(0, 120)})`); return false; }
  }
  /** "Escribiendo…" (o "grabando audio…") en el chat de Javier. */
  async action(kind: 'typing' | 'record_voice' = 'typing'): Promise<void> { if (this.enabled) await this.api('sendChatAction', { chat_id: this.cfg.telegramChatId, action: kind }, AbortSignal.timeout(5000)).catch(() => undefined); }
  /** Un texto largo, partido en mensajes de hasta 3.800 caracteres por párrafos. Devuelve cuántos salieron. */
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
  /** Nota de voz (Ogg/Opus) al chat de Javier. */
  async voice(audio: Buffer): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const form = new FormData(); form.append('chat_id', this.cfg.telegramChatId); form.append('voice', new Blob([new Uint8Array(audio)], { type: 'audio/ogg' }), 'respuesta.ogg');
      return (await fetch(`https://api.telegram.org/bot${this.cfg.telegramBotToken}/sendVoice`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) })).ok;
    } catch { return false; }
  }
  /** Baja un archivo que Javier mandó (nota de voz, foto), con tope de tamaño. Los errores no llevan la dirección (trae el token). */
  async download(fileId: string, maxBytes: number): Promise<Buffer> {
    const info: any = await (await this.api('getFile', { file_id: fileId })).json().catch(() => ({}));
    const path = String(info?.result?.file_path ?? ''), size = Number(info?.result?.file_size) || 0;
    if (!info?.ok || !path || /\.\.|^\/|[^\w./-]/.test(path)) throw new Error('Telegram no entregó el archivo');
    if (size > maxBytes) throw new Error('el archivo es demasiado grande');
    let res: Response; try { res = await fetch(`https://api.telegram.org/file/bot${this.cfg.telegramBotToken}/${path}`, { signal: AbortSignal.timeout(30_000) }); } catch (e) { throw new Error(`no se pudo bajar el archivo (${(e as Error).name})`); }
    if (!res.ok) throw new Error(`Telegram respondió ${res.status} al bajar el archivo`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('el archivo es demasiado grande');
    return buf;
  }

  /** Quien atiende las pulsaciones (la bandeja de aprobaciones). */
  onPress(fn: (press: TgPress) => Promise<void>) { this.handler = fn; }
  /** Otro modulo atiende los botones cuyo dato empieza por `prefix` (por ejemplo "avp:"); el resto sigue yendo a la bandeja. */
  onPrefix(prefix: string, fn: (press: TgPress) => Promise<void>) { this.prefixed.set(prefix, fn); }

  /**
   * Foto (JPG, PNG, WebP) o documento a Javier, con pie y botones. Bot API leida el 2026-11-21: sendPhoto (hasta 10 MB) y
   * sendDocument (hasta 50 MB) aceptan `caption` (0 a 1024) y `reply_markup`; en multipart el teclado va como texto JSON
   * (la pagina lo describe como "objeto serializado en JSON"; no dice mas). Devuelve el id del mensaje o null.
   */
  async sendMedia(file: Buffer, mime: string, filename: string, caption: string, buttons: TgButton[] = []): Promise<number | null> {
    if (!this.enabled) return null;
    const photo = /^image\/(jpeg|png|webp)$/.test(mime) && file.length < 10 * 1024 * 1024;
    try {
      const form = new FormData();
      form.append('chat_id', this.cfg.telegramChatId); form.append('caption', caption.slice(0, 1024));
      if (buttons.length) form.append('reply_markup', JSON.stringify({ inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.data.slice(0, 64) }))] }));
      form.append(photo ? 'photo' : 'document', new Blob([new Uint8Array(file)], { type: mime }), filename);
      const res = await fetch(`https://api.telegram.org/bot${this.cfg.telegramBotToken}/${photo ? 'sendPhoto' : 'sendDocument'}`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) });
      const d: any = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) { this.log.warn(`Telegram respondió ${res.status} al enviar un archivo`); return null; }
      return Number(d.result?.message_id) || null;
    } catch (e) { this.log.warn(`no se pudo enviar el archivo por Telegram (${(e as Error).name})`); return null; }
  }
  /** Cambia el pie de una foto o documento ya enviado y le quita los botones (editMessageCaption). */
  async editCaption(messageId: number, caption: string): Promise<void> {
    if (!this.enabled || !messageId) return;
    await this.api('editMessageCaption', { chat_id: this.cfg.telegramChatId, message_id: messageId, caption: caption.slice(0, 1024), reply_markup: { inline_keyboard: [] } }).catch(() => undefined);
  }

  /** Mensaje a Javier, con botones si se dan. Devuelve el id del mensaje, o null si no salio. Los errores no llevan la direccion (trae el token). */
  async send(text: string, buttons: TgButton[] = []): Promise<number | null> {
    if (!this.enabled) return null;
    try {
      const res = await this.api('sendMessage', { chat_id: this.cfg.telegramChatId, text: text.slice(0, 3900), ...(buttons.length ? { reply_markup: { inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.data.slice(0, 64) }))] } } : {}) });
      const d: any = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) { this.log.warn(`Telegram respondió ${res.status} al enviar`); return null; }
      return Number(d.result?.message_id) || null;
    } catch (e) { this.log.warn(`no se pudo enviar por Telegram (${(e as Error).name})`); return null; }
  }
  /** Mensaje con botones en varias filas (hasta 8 por fila, 100 en total: limites del Bot API). Sin vista previa de enlaces. */
  async sendRows(text: string, rows: TgButton[][]): Promise<number | null> {
    if (!this.enabled) return null;
    const keyboard = rows.filter((r) => r.length).slice(0, 12).map((r) => r.slice(0, 8).map((b) => ({ text: b.text.slice(0, 40), callback_data: b.data.slice(0, 64) })));
    try {
      const res = await this.api('sendMessage', { chat_id: this.cfg.telegramChatId, text: text.slice(0, 3900), link_preview_options: { is_disabled: true }, ...(keyboard.length ? { reply_markup: { inline_keyboard: keyboard } } : {}) });
      const d: any = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) { this.log.warn(`Telegram respondió ${res.status} al enviar`); return null; }
      return Number(d.result?.message_id) || null;
    } catch (e) { this.log.warn(`no se pudo enviar por Telegram (${(e as Error).name})`); return null; }
  }
  /** Cambia el texto de un mensaje ya enviado y le quita los botones. */
  async edit(messageId: number, text: string): Promise<void> {
    if (!this.enabled || !messageId) return;
    await this.api('editMessageText', { chat_id: this.cfg.telegramChatId, message_id: messageId, text: text.slice(0, 3900), reply_markup: { inline_keyboard: [] } }).catch(() => undefined);
  }

  onApplicationBootstrap() { if (this.enabled && this.cfg.telegramButtons && (this.handler || this.prefixed.size || this.inbox)) void this.start(); else if (this.enabled && !this.cfg.telegramButtons) this.problem = 'los botones están apagados (TELEGRAM_BUTTONS=0)'; }
  onModuleDestroy() { this.stop.abort(); }

  private async start() {
    try {
      // Solo se mira si hay webhook; si lo hay, no se toca: lo puso Javier u otro sistema.
      const info: any = await (await this.api('getWebhookInfo', {})).json();
      if (info?.result?.url) { this.problem = 'el bot tiene un webhook registrado; los botones no funcionan así (aprueba desde el panel)'; this.log.warn(`botones de Telegram apagados: ${this.problem}`); return; }
    } catch { /* sin red al arrancar: se intenta la consulta igual */ }
    this.polling = true; this.log.log(`Telegram: escuchando pulsaciones${this.inbox ? ' y mensajes de Javier' : ''}`);
    void this.loop();
  }

  private async loop() {
    let wait = 1000;
    while (!this.stop.signal.aborted) {
      try {
        const res = await this.api('getUpdates', { offset: this.offset, timeout: 25, allowed_updates: this.inbox ? ['callback_query', 'message'] : ['callback_query'] }, AbortSignal.any([this.stop.signal, AbortSignal.timeout(35_000)]));
        const d: any = await res.json().catch(() => ({}));
        if (res.status === 409) { this.problem = 'otro proceso está leyendo las pulsaciones de este bot (¿un servidor local con el mismo token?)'; await sleep(30_000, this.stop.signal); continue; }
        if (!res.ok || !d.ok) throw new Error(`Telegram respondió ${res.status}`);
        this.problem = ''; wait = 1000;
        for (const u of d.result ?? []) { this.offset = Math.max(this.offset, Number(u.update_id) + 1); await this.handle(u).catch((e) => this.log.warn(`pulsación sin atender: ${(e as Error).message}`)); }
      } catch (e) {
        if (this.stop.signal.aborted) return;
        if ((e as Error).name !== 'TimeoutError') { this.problem = 'no se pudo consultar a Telegram'; await sleep(wait, this.stop.signal); wait = Math.min(60_000, wait * 2); }
      }
    }
  }

  /** Una novedad de Telegram. Publico para poder probarlo sin red. */
  async handle(update: any): Promise<void> {
    const m = update?.message;
    if (m && this.inbox) {
      // Solo vale un mensaje del chat PRIVADO configurado, escrito por una persona. Todo lo demás se ignora sin responder.
      if (String(m.chat?.id ?? '') !== String(this.cfg.telegramChatId) || m.chat?.type !== 'private' || m.from?.is_bot !== false) { this.log.warn('mensaje de un chat que no es el de Javier: ignorado'); return; }
      const photo = Array.isArray(m.photo) ? m.photo.filter((x: any) => typeof x?.file_id === 'string').map((x: any) => ({ fileId: String(x.file_id), bytes: Number(x.file_size) || 0 })) : undefined;
      await this.inbox({ id: Number(m.message_id) || 0, at: new Date((Number(m.date) || 0) * 1000), text: String(m.text ?? m.caption ?? '').slice(0, 4000),
        ...(m.voice?.file_id ? { voice: { fileId: String(m.voice.file_id), seconds: Number(m.voice.duration) || 0, bytes: Number(m.voice.file_size) || 0 } } : {}), ...(photo?.length ? { photo } : {}),
        ...(m.reply_to_message?.from?.is_bot === true && String(m.reply_to_message.text ?? m.reply_to_message.caption ?? '').trim() ? { replyTo: String(m.reply_to_message.text ?? m.reply_to_message.caption).slice(0, 1500) } : {}),
        ...(typeof m.document?.file_id === 'string' ? { document: { fileId: String(m.document.file_id), name: String(m.document.file_name ?? '').slice(0, 120), mime: String(m.document.mime_type ?? '').slice(0, 80), bytes: Number(m.document.file_size) || 0 } } : {}),
        ...(!m.text && !m.voice && !photo?.length && !m.document ? { other: m.audio ? 'audio' : m.video || m.video_note ? 'video' : m.sticker ? 'sticker' : m.location ? 'ubicación' : 'otro' } : {}) });
      return;
    }
    const q = update?.callback_query;
    if (!q?.id || typeof q.data !== 'string') return;
    const answer = async (text: string) => { await this.api('answerCallbackQuery', { callback_query_id: q.id, text: text.slice(0, 190) }).catch(() => undefined); };
    // Solo vale una pulsacion hecha en el chat de Javier. Cualquier otra se contesta sin efecto.
    if (String(q.message?.chat?.id ?? '') !== String(this.cfg.telegramChatId)) { this.log.warn('pulsación de un chat que no es el configurado: ignorada'); await answer('No autorizado.'); return; }
    const messageId = Number(q.message?.message_id) || 0;
    const media = !!(q.message?.photo || q.message?.document); // una foto o un documento se editan por su pie
    const press: TgPress = { data: q.data, answer, edit: (text) => (media ? this.editCaption(messageId, text) : this.edit(messageId, text)) };
    const own = [...this.prefixed.entries()].find(([p]) => q.data.startsWith(p));
    if (own) { await own[1](press); return; }
    if (!this.handler) { await answer('Sin efecto.'); return; }
    await this.handler(press);
  }
}
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r) => { const t = setTimeout(r, ms); signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
