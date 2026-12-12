import { Injectable, Logger } from '@nestjs/common';
import WebSocket from 'ws';
import { ConfigService } from '../config/config.service';
import { UsageService } from '../usage/usage.service';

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

  /** Por qué Deepgram rechazó abrir la escucha, dicho para una persona. */
  static why(status: number) { return status === 402 ? 'la cuenta no tiene saldo (HTTP 402)' : status === 401 || status === 403 ? `la clave fue rechazada (HTTP ${status})` : `rechazó la conexión (HTTP ${status})`; }

  /**
   * Comprueba que la escucha EN VIVO abre de verdad (abre la conexión y la cierra sin enviar audio). `GET /v1/projects`
   * responde 200 aunque la cuenta no tenga saldo; esto sí lo detecta. Lanza con el motivo si no abre.
   */
  check(ms = 8000): Promise<void> {
    return new Promise((resolve, reject) => {
      const q = new URLSearchParams({ model: this.cfg.deepgramModel, language: this.cfg.deepgramLanguage, encoding: 'linear16', sample_rate: '16000', channels: '1' });
      const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${q}`, { headers: { Authorization: `Token ${this.cfg.deepgramApiKey}` } });
      let done = false; const end = (err?: Error) => { if (done) return; done = true; clearTimeout(t); try { ws.terminate(); } catch { /* ya cerrado */ } if (err) reject(err); else resolve(); };
      const t = setTimeout(() => end(new Error('no respondió a tiempo')), ms);
      ws.on('open', () => { try { ws.send(JSON.stringify({ type: 'CloseStream' })); } catch { /* da igual */ } end(); });
      ws.on('unexpected-response', (req, res) => { try { res.resume(); req.destroy(); } catch { /* ya cerrado */ } end(new Error(DeepgramService.why(Number(res.statusCode) || 0))); });
      ws.on('error', (e) => end(new Error(e.message.slice(0, 120))));
    });
  }

  /**
   * `language` fija el idioma de esta escucha (el modo carro usa solo español); sin el, el configurado (español desde el 2026-12-03; `multi` detecta el idioma pero con ruido escribe en otros alfabetos).
   * `keyterms`: palabras que el modelo debe reconocer mejor (Keyterm Prompting de nova-3, documentacion leida el
   * 2026-11-20: parametro `keyterm` repetido por cada termino, tambien en streaming).
   */
  open(h: SttHandlers, language?: string, keyterms: string[] = []): SttStream {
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
      if (!closed) { closed = true; h.onClose(`HTTP ${res.statusCode}`, Number(res.statusCode) || 0); }
    });
    ws.on('error', (e) => this.log.error(`Deepgram: ${e.message}`));
    ws.on('close', (code) => { clearInterval(keep); if (!closed) { closed = true; h.onClose(`codigo ${code}`); } });
    return {
      send: (audio) => {
        if (ws.readyState === WebSocket.OPEN) { ws.send(audio); this.usage.add('deepgram_s', audio.length / 32000); } // PCM 16 bits a 16 kHz
        else if (ws.readyState === WebSocket.CONNECTING && pending.length < 100) pending.push(audio);
      },
      close: () => {
        closed = true; clearInterval(keep);
        try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'CloseStream' })); ws.close(); } catch { /* ya cerrado */ }
      },
    };
  }
}
