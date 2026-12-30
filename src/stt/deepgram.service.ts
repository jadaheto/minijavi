import { Injectable, Logger } from '@nestjs/common';
import WebSocket from 'ws';
import { ConfigService } from '../config/config.service';
import { UsageService } from '../usage/usage.service';
import { openOpenAiStt } from './openai-stt';
import { openElevenStt } from './eleven-stt';

export interface SttHandlers {
  /** Texto reconocido. isFinal: el tramo ya no cambia. speechFinal: Deepgram detecto fin de frase. */
  onTranscript(text: string, isFinal: boolean, speechFinal: boolean, lang?: string, conf?: number): void;
  /** Respaldo del fin de frase: no hubo palabras nuevas durante utterance_end_ms. */
  onUtteranceEnd(): void;
  /** `status`: Deepgram RECHAZÓ abrir la escucha con ese código HTTP (402 = sin saldo, 401/403 = clave): no es un corte de red. */
  onClose(reason: string, status?: number): void;
}
export interface SttStream { send(audio: Buffer): void; close(): void; }

/**
 * Deepgram en streaming (verificado con la documentacion el 2026-11-13):
 *  wss://api.deepgram.com/v1/listen, cabecera "Authorization: Token <clave>", audio linear16 a 16 kHz mono.
 *  Mensajes: Results (is_final, speech_final, channel.alternatives[0].transcript) y UtteranceEnd.
 *  Sin audio ni KeepAlive durante 10 s la conexion se cierra: se envia {"type":"KeepAlive"} cada 4 s.
 */
@Injectable()
export class DeepgramService {
  private readonly log = new Logger(DeepgramService.name);
  constructor(private readonly cfg: ConfigService, private readonly usage: UsageService) {}

  // ---- Respaldos: OpenAI (2026-12-21) y ElevenLabs (2026-12-30). Orden: Deepgram → OpenAI → ElevenLabs ----
  /** Hasta cuándo se da por caído cada proveedor (rechazó por saldo o clave): mientras tanto las escuchas nuevas van al siguiente. */
  private dgDownUntil = 0; private dgWhy = ''; private oaDownUntil = 0;
  /** La sesión lo pone para avisar a Javier UNA vez cuando entra un respaldo. `to`: quién oye ahora; `who`: quién falló. */
  onFallback?: (why: string, to?: string, who?: string) => void;
  /** Solo para las pruebas: la conexión que usan los respaldos. */
  ws?: typeof WebSocket;
  private get openAiReady() { return !!this.cfg.sttOpenAiKey && this.cfg.sttProvider !== 'deepgram' && this.cfg.sttProvider !== 'elevenlabs'; }
  private get elevenReady() { return !!this.cfg.sttElevenKey && this.cfg.sttProvider !== 'deepgram'; }
  /** Hay respaldo configurado (clave de OpenAI o de ElevenLabs y no se pidió solo Deepgram). */
  get backupReady() { return this.openAiReady || this.elevenReady; }
  /** Respaldos disponibles, en orden. Uno que rechazó hace poco se salta, salvo que sea el único que queda. */
  private backups(): ('openai' | 'elevenlabs')[] {
    const all: ('openai' | 'elevenlabs')[] = [...(this.openAiReady ? ['openai' as const] : []), ...(this.elevenReady ? ['elevenlabs' as const] : [])];
    const up = all.filter((p) => p !== 'openai' || Date.now() >= this.oaDownUntil);
    return up.length ? up : all;
  }
  /** Quién está oyendo ahora. */
  get provider(): 'deepgram' | 'openai' | 'elevenlabs' {
    const b = this.backups(); if (!b.length) return 'deepgram';
    const forced = this.cfg.sttProvider === 'openai' || this.cfg.sttProvider === 'elevenlabs';
    return forced || Date.now() < this.dgDownUntil ? b[0] : 'deepgram';
  }
  static label(p: string) { return p === 'openai' ? `OpenAI` : p === 'elevenlabs' ? 'ElevenLabs' : 'Deepgram'; }
  private markDown(status: number, announce = true) { const first = announce && Date.now() >= this.dgDownUntil; this.dgDownUntil = Date.now() + 15 * 60_000; this.dgWhy = DeepgramService.why(status); if (first && this.backupReady) { const to = this.backups()[0]; this.log.warn(`Deepgram ${this.dgWhy}: la escucha pasa a ${DeepgramService.label(to)} de respaldo`); try { this.onFallback?.(this.dgWhy, DeepgramService.label(to), 'Deepgram'); } catch { /* el aviso no puede tumbar la escucha */ } } }
  private openOne(p: 'openai' | 'elevenlabs', h: SttHandlers, language?: string, keyterms: string[] = []): SttStream {
    const lang = language || (this.cfg.deepgramLanguage === 'multi' ? '' : this.cfg.deepgramLanguage);
    if (p === 'elevenlabs') {
      this.usage.add('eleven_stt_sesiones');
      return openElevenStt(h, { key: this.cfg.sttElevenKey, model: this.cfg.sttElevenModel, silenceMs: this.cfg.sttElevenSilenceMs, language: lang, onSeconds: (s) => this.usage.add('eleven_stt_s', s), log: (m) => this.log.warn(m), ws: this.ws });
    }
    this.usage.add('openai_stt_sesiones');
    return openOpenAiStt(h, { key: this.cfg.sttOpenAiKey, model: this.cfg.sttOpenAiModel, silenceMs: this.cfg.sttOpenAiSilenceMs, language: lang, keywords: keyterms,
      onSeconds: (s) => this.usage.add('openai_stt_s', s), log: (m) => this.log.warn(m), ws: this.ws });
  }
  /**
   * Escucha con los respaldos, en cadena: si el que oye rechaza por saldo o clave (OpenAI lo dice a veces varios segundos
   * después, al fallar la primera frase), la MISMA conversación sigue con el siguiente y se le repiten los últimos
   * segundos de audio para que la frase que la persona acaba de decir no se pierda. Solo si no queda ninguno se avisa a la sesión.
   */
  private openBackup(h: SttHandlers, language?: string, keyterms: string[] = []): SttStream {
    const order = this.backups(), recent: Buffer[] = []; let bytes = 0, i = 0, closed = false, cur: SttStream;
    const start = () => {
      const p = order[i];
      cur = this.openOne(p, { ...h, onClose: (reason, status) => {
        if (closed) return;
        if (status && i + 1 < order.length) { // cualquier RECHAZO (saldo, clave vencida, configuración): no es un corte de red
          const to = order[++i];
          if (p === 'openai') this.oaDownUntil = Date.now() + 15 * 60_000;
          this.log.warn(`${DeepgramService.label(p)} (escucha) ${reason}: la escucha pasa a ${DeepgramService.label(to)} de respaldo`);
          try { this.onFallback?.(reason, DeepgramService.label(to), DeepgramService.label(p)); } catch { /* el aviso no puede tumbar la escucha */ }
          start(); for (const b of recent) cur.send(b);
          return;
        }
        closed = true; h.onClose(reason, status);
      } }, language, keyterms);
    };
    start();
    return {
      send: (audio) => { if (closed) return; recent.push(audio); bytes += audio.length; while (bytes > 192_000 && recent.length > 1) bytes -= recent.shift()!.length; cur.send(audio); }, // guarda ~6 s
      close: () => { closed = true; cur.close(); },
    };
  }

  /** Por qué Deepgram rechazó abrir la escucha, dicho para una persona. */
  static why(status: number) { return status === 402 ? 'la cuenta no tiene saldo (HTTP 402)' : status === 401 || status === 403 ? `la clave fue rechazada (HTTP ${status})` : `rechazó la conexión (HTTP ${status})`; }

  /** Los respaldos configurados, en orden (para la vigilancia). */
  backupOrder(): ('openai' | 'elevenlabs')[] { return [...(this.openAiReady ? ['openai' as const] : []), ...(this.elevenReady ? ['elevenlabs' as const] : [])]; }
  /** Se pidió oír solo con un respaldo (`STT_PROVIDER=openai | elevenlabs`): Deepgram ni se intenta. */
  get forced() { return this.cfg.sttProvider === 'openai' || this.cfg.sttProvider === 'elevenlabs'; }
  /**
   * Comprueba de verdad un respaldo: abre su escucha como en una conversación, le manda medio segundo de silencio y espera
   * `ms`. Si en ese rato rechaza (clave, saldo, configuración) o no logra abrir, lanza con el motivo; si no, se da por
   * bueno. No cuenta en el consumo. OJO: un proveedor que solo avise «sin créditos» al transcribir voz de verdad pasaría
   * esta prueba (no se pudo comprobar con una cuenta agotada).
   */
  checkBackup(p: 'openai' | 'elevenlabs', ms = 4000): Promise<void> {
    return new Promise((resolve, reject) => {
      let done = false, stream: SttStream | undefined;
      const end = (err?: Error) => { if (done) return; done = true; clearTimeout(t); try { stream?.close(); } catch { /* ya cerrado */ } if (err) reject(err); else resolve(); };
      const h: SttHandlers = { onTranscript: () => undefined, onUtteranceEnd: () => undefined, onClose: (reason, status) => { if (p === 'openai' && status) this.oaDownUntil = Date.now() + 15 * 60_000; end(Object.assign(new Error(String(reason).slice(0, 160)), { status })); } };
      const t = setTimeout(() => { if (p === 'openai') this.oaDownUntil = 0; end(); }, ms);
      try {
        stream = p === 'elevenlabs'
          ? openElevenStt(h, { key: this.cfg.sttElevenKey, model: this.cfg.sttElevenModel, silenceMs: this.cfg.sttElevenSilenceMs, language: 'es', ws: this.ws })
          : openOpenAiStt(h, { key: this.cfg.sttOpenAiKey, model: this.cfg.sttOpenAiModel, silenceMs: this.cfg.sttOpenAiSilenceMs, language: 'es', ws: this.ws });
        for (let i = 0; i < 5; i++) stream.send(Buffer.alloc(3200));
      } catch (e) { end(e as Error); }
    });
  }

  /**
   * Comprueba que la escucha EN VIVO abre de verdad (abre la conexión y la cierra sin enviar audio). `GET /v1/projects`
   * responde 200 aunque la cuenta no tenga saldo; esto sí lo detecta. Lanza con el motivo si no abre.
   */
  check(ms = 8000, announce = true): Promise<void> { // announce = false: lo llama la vigilancia, que avisa ella con quién oye de verdad
    return new Promise((resolve, reject) => {
      const q = new URLSearchParams({ model: this.cfg.deepgramModel, language: this.cfg.deepgramLanguage, encoding: 'linear16', sample_rate: '16000', channels: '1' });
      const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${q}`, { headers: { Authorization: `Token ${this.cfg.deepgramApiKey}` } });
      let done = false; const end = (err?: Error) => { if (done) return; done = true; clearTimeout(t); try { ws.terminate(); } catch { /* ya cerrado */ } if (err) reject(err); else resolve(); };
      const t = setTimeout(() => end(new Error('no respondió a tiempo')), ms);
      ws.on('open', () => { try { ws.send(JSON.stringify({ type: 'CloseStream' })); } catch { /* da igual */ } this.dgDownUntil = 0; end(); }); // volvió: las escuchas nuevas regresan a Deepgram
      ws.on('unexpected-response', (req, res) => { const st = Number(res.statusCode) || 0; try { res.resume(); req.destroy(); } catch { /* ya cerrado */ } if ([401, 402, 403].includes(st)) this.markDown(st, announce); end(new Error(DeepgramService.why(st))); });
      ws.on('error', (e) => end(new Error(e.message.slice(0, 120))));
    });
  }

  /**
   * `language` fija el idioma de esta escucha (el modo carro usa solo español); sin el, el configurado (español desde el 2026-12-03; `multi` detecta el idioma pero con ruido escribe en otros alfabetos).
   * `keyterms`: palabras que el modelo debe reconocer mejor (Keyterm Prompting de nova-3, documentacion leida el
   * 2026-11-20: parametro `keyterm` repetido por cada termino, tambien en streaming).
   */
  open(h: SttHandlers, language?: string, keyterms: string[] = []): SttStream {
    if (this.provider !== 'deepgram') return this.openBackup(h, language, keyterms);
    let backup: SttStream | undefined; // si Deepgram rechaza al abrir, esta misma escucha sigue con OpenAI sin que la conversación lo note
    const q = new URLSearchParams({
      model: this.cfg.deepgramModel, language: language || this.cfg.deepgramLanguage,
      encoding: 'linear16', sample_rate: '16000', channels: '1',
      interim_results: 'true', endpointing: '300', utterance_end_ms: '1000', smart_format: 'true',
    });
    // Keyterm solo existe en los modelos nova-3: con otro modelo configurado no se envia (Deepgram podria rechazar la conexion).
    if (/^nova-3/.test(this.cfg.deepgramModel)) for (const k of keyterms.slice(0, 20)) q.append('keyterm', k);
    const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${q}`, { headers: { Authorization: `Token ${this.cfg.deepgramApiKey}` } });
    const pending: Buffer[] = [];
    let closed = false;
    const keep = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'KeepAlive' })); }, 4000);
    ws.on('open', () => { for (const b of pending.splice(0)) ws.send(b); });
    ws.on('message', (raw) => {
      let m: any; try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.type === 'Results') h.onTranscript((m.channel?.alternatives?.[0]?.transcript ?? '').trim(), !!m.is_final, !!m.speech_final, m.channel?.alternatives?.[0]?.languages?.[0], typeof m.channel?.alternatives?.[0]?.confidence === 'number' ? m.channel.alternatives[0].confidence : undefined); // languages solo llega con language=multi
      else if (m.type === 'UtteranceEnd') h.onUtteranceEnd();
      else if (m.type === 'Error') this.log.error(`Deepgram: ${m.description ?? m.message ?? 'error'}`);
    });
    // Rechazo al abrir (sin saldo, clave mala): `ws` no cierra solo en este caso, así que se corta aquí y se avisa a la
    // sesión con el código; si no, la conversación quedaba abierta y sorda.
    ws.on('unexpected-response', (req, res) => {
      this.log.error(`Deepgram rechazo la conexion: HTTP ${res.statusCode}`);
      clearInterval(keep); try { res.resume(); req.destroy(); } catch { /* ya cerrado */ }
      const st = Number(res.statusCode) || 0;
      if (!closed && this.backupReady && [401, 402, 403].includes(st)) {
        this.markDown(st);
        backup = this.openBackup(h, language, keyterms);
        for (const b of pending.splice(0)) backup.send(b); // lo que la persona ya dijo mientras Deepgram respondía
        return;
      }
      if (!closed) { closed = true; h.onClose(`HTTP ${res.statusCode}`, st); }
    });
    ws.on('error', (e) => this.log.error(`Deepgram: ${e.message}`));
    ws.on('close', (code) => { clearInterval(keep); if (!closed && !backup) { closed = true; h.onClose(`codigo ${code}`); } });
    return {
      send: (audio) => {
        if (backup) return backup.send(audio);
        if (ws.readyState === WebSocket.OPEN) { ws.send(audio); this.usage.add('deepgram_s', audio.length / 32000); } // PCM 16 bits a 16 kHz
        else if (ws.readyState === WebSocket.CONNECTING && pending.length < 100) pending.push(audio);
      },
      close: () => {
        closed = true; clearInterval(keep); backup?.close();
        try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'CloseStream' })); ws.close(); } catch { /* ya cerrado */ }
      },
    };
  }
}
