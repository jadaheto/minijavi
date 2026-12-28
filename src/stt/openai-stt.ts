import WebSocket from 'ws';
import type { SttHandlers, SttStream } from './deepgram.service';

/**
 * Escucha de RESPALDO con OpenAI (aprobada por Javier el 2026-12-21, para cuando Deepgram no tiene saldo).
 * Documentación leída ese día (developers.openai.com, guía de transcripción en tiempo real) y comprobada con llamadas reales:
 *  - `wss://api.openai.com/v1/realtime?intent=transcription`, cabecera `Authorization: Bearer <clave>`.
 *  - `session.update {session: {type: 'transcription', audio: {input: {format: {type: 'audio/pcm', rate: 24000},
 *    transcription: {model, languages, keywords}, turn_detection: {type: 'server_vad', silence_duration_ms}}}}}`.
 *    Solo acepta PCM a 24 kHz: el audio del navegador (16 kHz) se sube aquí. `gpt-transcribe` SÍ acepta la detección de
 *    turnos del servidor; `gpt-live-transcribe` la rechaza (por eso no se usa).
 *  - Audio: `input_audio_buffer.append {audio: base64}`. Eventos: `conversation.item.input_audio_transcription.delta`
 *    (texto que va llegando, DESPUÉS de que la persona calla) y `.completed {transcript}`.
 * Diferencias con Deepgram que quien llama debe saber: no hay texto mientras la persona habla, no hay confianza por
 * tramo, y el texto final llega ~1 s después de callar (medido; Deepgram ~0,5 s).
 */
export interface OpenAiSttOptions { key: string; model: string; silenceMs: number; language?: string; keywords?: string[]; onSeconds?: (s: number) => void; log?: (m: string) => void; ws?: typeof WebSocket }

/** Sube PCM16 mono de 16 a 24 kHz (3 muestras por cada 2) con interpolación lineal; guarda la última muestra entre tramos. */
export class Upsampler {
  private prev = 0; private has = false;
  push(pcm: Buffer): Buffer {
    const n = pcm.length >> 1; if (!n) return Buffer.alloc(0);
    const out = Buffer.allocUnsafe(Math.floor(n / 2) * 6 + (n % 2 ? 4 : 0)); let o = 0;
    const at = (i: number) => (i < 0 ? (this.has ? this.prev : pcm.readInt16LE(0)) : pcm.readInt16LE(i * 2));
    // Por cada par (a, b) salen: a, 1/3·a + 2/3·b ... en la rejilla de 24 kHz: posiciones 0, 2/3 y 4/3 de la de 16 kHz.
    for (let i = 0; i + 1 < n; i += 2) {
      const a = at(i), b = at(i + 1), c = i + 2 < n ? at(i + 2) : b;
      out.writeInt16LE(a, o); out.writeInt16LE(Math.round(a + (b - a) * (2 / 3)), o + 2); out.writeInt16LE(Math.round(b + (c - b) * (1 / 3)), o + 4); o += 6;
    }
    if (n % 2) { const a = at(n - 1); out.writeInt16LE(a, o); out.writeInt16LE(a, o + 2); o += 4; } // tramo impar (raro): la muestra suelta se repite
    this.prev = at(n - 1); this.has = true;
    return o === out.length ? out : out.subarray(0, o);
  }
}

/** Palabras clave que OpenAI acepta: una línea, sin < ni >. Una mala rechazaría toda la configuración. */
export const cleanKeywords = (k: string[] = []) => k.map((x) => String(x).replace(/[<>\r\n]/g, ' ').trim().slice(0, 60)).filter(Boolean).slice(0, 20);

export function sessionUpdate(o: Pick<OpenAiSttOptions, 'model' | 'silenceMs' | 'language' | 'keywords'>) {
  const lang = (o.language || '').slice(0, 2).toLowerCase(), keywords = cleanKeywords(o.keywords);
  return { type: 'session.update', session: { type: 'transcription', audio: { input: {
    format: { type: 'audio/pcm', rate: 24000 },
    transcription: { model: o.model, ...(/^[a-z]{2}$/.test(lang) ? { languages: [lang] } : {}), ...(keywords.length ? { keywords } : {}) },
    turn_detection: { type: 'server_vad', silence_duration_ms: o.silenceMs },
  } } } };
}

/** Abre la escucha con OpenAI con la MISMA interfaz que la de Deepgram. Si la conexión se cae sola, se vuelve a abrir (hasta 5 veces). */
/** ¿El fallo es de la cuenta (sin saldo, clave rechazada) y no de una frase? */
export const accountError = (message: string, code = '') => /no credits|credits remaining|insufficient_quota|exceeded your current quota|billing|invalid_api_key|incorrect api key|account (is )?(deactivated|suspended)/i.test(`${message} ${code}`);

export function openOpenAiStt(h: SttHandlers, o: OpenAiSttOptions): SttStream {
  const WS = o.ws ?? WebSocket, up = new Upsampler();
  let ws: WebSocket, ready = false, closed = false, reopens = 0, lastOpen = 0;
  let early = 0;
  let pending: Buffer[] = []; let partial = new Map<string, string>();
  const end = (reason: string, status?: number) => { if (closed) return; closed = true; clearInterval(ping); try { ws.terminate(); } catch { /* ya cerrado */ } h.onClose(reason, status); };
  const flush = (pcm24: Buffer) => { ws.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: pcm24.toString('base64') })); o.onSeconds?.(pcm24.length / 48000); };
  const connect = () => {
    ready = false; lastOpen = Date.now(); partial = new Map();
    ws = new WS('wss://api.openai.com/v1/realtime?intent=transcription', { headers: { Authorization: `Bearer ${o.key}` } });
    ws.on('open', () => ws.send(JSON.stringify(sessionUpdate(o))));
    ws.on('message', (raw) => {
      let m: any; try { m = JSON.parse(raw.toString()); } catch { return; }
      const t = String(m.type ?? '');
      if (t === 'session.updated') { ready = true; for (const b of pending.splice(0)) flush(b); }
      else if (t.endsWith('input_audio_transcription.delta')) {
        const id = String(m.item_id ?? ''), text = (partial.get(id) ?? '') + String(m.delta ?? ''); partial.set(id, text);
        if (text.trim()) h.onTranscript(text.trim(), false, false);
      } else if (t.endsWith('input_audio_transcription.completed')) {
        partial.delete(String(m.item_id ?? ''));
        const text = String(m.transcript ?? '').trim();
        if (text) h.onTranscript(text, true, true); // el servidor ya decidió que la persona terminó: tramo definitivo y fin de frase a la vez
      } else if (t.endsWith('input_audio_transcription.failed')) { partial.delete(String(m.item_id ?? '')); const why = String(m.error?.message ?? ''), code = String(m.error?.code ?? m.error?.type ?? '');
        o.log?.(`OpenAI no pudo transcribir un tramo: ${why.slice(0, 160)}`);
        // Sin saldo o con la clave rechazada, ningún tramo va a salir: no es un fallo de una frase. Se corta para que la sesión lo diga y avise, en vez de quedar sorda en silencio.
        if (accountError(why, code)) end(/credit|quota|billing/i.test(`${why} ${code}`) ? 'la cuenta de OpenAI no tiene saldo' : 'OpenAI rechazó la clave', 402);
      }
      else if (t === 'error') {
        const msg = String(m.error?.message ?? 'error').slice(0, 200); o.log?.(`OpenAI (escucha): ${msg}`);
        if (!ready) end(`configuración rechazada: ${msg}`, 400); // sin sesión no hay escucha: no es un corte pasajero
      }
    });
    ws.on('unexpected-response', (req, res) => { try { res.resume(); req.destroy(); } catch { /* ya cerrado */ } end(`HTTP ${res.statusCode}`, Number(res.statusCode) || 0); });
    ws.on('error', (e) => o.log?.(`OpenAI (escucha): ${e.message.slice(0, 160)}`));
    ws.on('close', (code) => {
      if (closed) return;
      // Las sesiones de OpenAI tienen duración máxima y pueden cerrarse en silencios largos: se reabre sin molestar a la conversación.
      if (ready && reopens < 5 && Date.now() - lastOpen > 20_000) { reopens++; o.log?.(`OpenAI (escucha) se cerró (${code}); se reabre (${reopens} de 5)`); connect(); return; }
      // No alcanzó a abrir (un fallo de red pasajero): dos intentos más antes de rendirse; el audio sigue guardándose.
      if (!ready && early < 2) { early++; setTimeout(() => { if (!closed) connect(); }, 500); return; }
      end(`codigo ${code}`);
    });
  };
  const ping = setInterval(() => { try { if (ws.readyState === WS.OPEN) ws.ping(); } catch { /* da igual */ } }, 20_000);
  ping.unref?.();
  connect();
  return {
    send: (audio) => {
      if (closed) return;
      const pcm24 = up.push(audio);
      if (ready && ws.readyState === WS.OPEN) flush(pcm24);
      else if (pending.length < 150) pending.push(pcm24); // mientras conecta (~1 s): no se pierde el comienzo
    },
    close: () => { closed = true; clearInterval(ping); pending = []; try { ws.close(); } catch { /* ya cerrado */ } },
  };
}
