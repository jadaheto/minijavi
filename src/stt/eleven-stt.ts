import WebSocket from 'ws';
import type { SttHandlers, SttStream } from './deepgram.service';

/**
 * Escucha de TERCER respaldo con ElevenLabs (aprobada por Javier el 2026-12-30, para cuando Deepgram y OpenAI no tienen
 * saldo). Documentación leída ese día (elevenlabs.io/docs, referencia de speech-to-text en tiempo real) y comprobada con
 * llamadas reales con su clave:
 *  - `wss://api.elevenlabs.io/v1/speech-to-text/realtime`, cabecera `xi-api-key`. Query: `model_id`, `audio_format=pcm_16000`,
 *    `language_code`, `commit_strategy=vad`, `vad_silence_threshold_secs` (0,192 a 3).
 *  - Audio: `{message_type:'input_audio_chunk', audio_base_64, commit:false, sample_rate:16000}`; recomiendan tramos de
 *    0,1 a 1 s. Sin mensajes del cliente durante 15 s el servidor cierra: en silencio se manda un tramo corto de ceros.
 *  - Llegan `session_started`, `partial_transcript {text}` (mientras la persona habla) y `committed_transcript {text}`
 *    (el servidor decidió que terminó). Errores con `message_type`: `auth_error`, `quota_exceeded`, `unaccepted_terms`…
 * Medido: abre en ~0,3 s; texto definitivo ~0,65 s después de callar con 0,4 s de silencio; con `scribe_v3_live` el primer
 * parcial llega a los ~0,65 s de empezar a hablar. No da confianza por tramo.
 * NO se envían palabras clave (`keyterms`): en la prueba hacían que el primer parcial fuera «Javi.» aunque nadie lo
 * dijera, y eso dispararía el modo carro en falso.
 */
export interface ElevenSttOptions { key: string; model: string; silenceMs: number; language?: string; onSeconds?: (s: number) => void; log?: (m: string) => void; ws?: typeof WebSocket }

/** Errores que no son de una frase sino de la cuenta o de la clave: no tiene sentido seguir intentando. */
const ACCOUNT: Record<string, [number, string]> = {
  quota_exceeded: [402, 'la cuenta de ElevenLabs no tiene créditos'],
  auth_error: [401, 'ElevenLabs rechazó la clave'],
  unaccepted_terms: [403, 'la cuenta de ElevenLabs no ha aceptado los términos de la escucha'],
};

export function elevenUrl(o: Pick<ElevenSttOptions, 'model' | 'silenceMs' | 'language'>): string {
  const lang = (o.language || '').slice(0, 2).toLowerCase();
  const q = new URLSearchParams({ model_id: o.model, audio_format: 'pcm_16000', commit_strategy: 'vad', vad_silence_threshold_secs: String(Math.min(3, Math.max(0.2, o.silenceMs / 1000))) });
  if (/^[a-z]{2}$/.test(lang)) q.set('language_code', lang);
  return `wss://api.elevenlabs.io/v1/speech-to-text/realtime?${q}`;
}

/** Abre la escucha con ElevenLabs con la MISMA interfaz que la de Deepgram. Si la conexión se cae sola, se vuelve a abrir (hasta 5 veces). */
export function openElevenStt(h: SttHandlers, o: ElevenSttOptions): SttStream {
  const WS = o.ws ?? WebSocket, CHUNK = 3200; // 100 ms de PCM16 a 16 kHz
  let ws: WebSocket, ready = false, closed = false, reopens = 0, early = 0, lastOpen = 0, lastSent = 0;
  let hold: Buffer = Buffer.alloc(0), pending: Buffer[] = [];
  const end = (reason: string, status?: number) => { if (closed) return; closed = true; clearInterval(keep); try { ws.terminate(); } catch { /* ya cerrado */ } h.onClose(reason, status); };
  const flush = (pcm: Buffer, count = true) => { ws.send(JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: pcm.toString('base64'), commit: false, sample_rate: 16000 })); lastSent = Date.now(); if (count) o.onSeconds?.(pcm.length / 32000); };
  const connect = () => {
    ready = false; lastOpen = Date.now();
    ws = new WS(elevenUrl(o), { headers: { 'xi-api-key': o.key } });
    ws.on('message', (raw) => {
      let m: any; try { m = JSON.parse(raw.toString()); } catch { return; }
      const t = String(m.message_type ?? '');
      if (t === 'session_started') { ready = true; lastSent = Date.now(); for (const b of pending.splice(0)) flush(b); }
      else if (t === 'partial_transcript') { const text = String(m.text ?? '').trim(); if (text) h.onTranscript(text, false, false); }
      else if (t === 'committed_transcript' || t === 'committed_transcript_with_timestamps') { const text = String(m.text ?? '').trim(); if (text) h.onTranscript(text, true, true); } // el servidor ya decidió que la persona terminó: tramo definitivo y fin de frase a la vez
      else if (ACCOUNT[t]) end(ACCOUNT[t][1], ACCOUNT[t][0]);
      else if (t === 'invalid_request' || t === 'input_error') { const msg = String(m.error ?? t).slice(0, 200); o.log?.(`ElevenLabs (escucha): ${msg}`); if (!ready) end(`configuración rechazada: ${msg}`, 400); }
      else if (/error|exceeded|limited|overflow|exhausted|throttled/.test(t)) o.log?.(`ElevenLabs (escucha): ${t} ${String(m.error ?? '').slice(0, 160)}`);
    });
    ws.on('unexpected-response', (req, res) => { try { res.resume(); req.destroy(); } catch { /* ya cerrado */ } end(`HTTP ${res.statusCode}`, Number(res.statusCode) || 0); });
    ws.on('error', (e) => o.log?.(`ElevenLabs (escucha): ${e.message.slice(0, 160)}`));
    ws.on('close', (code) => {
      if (closed) return;
      // Las sesiones tienen duración máxima: se reabre sin molestar a la conversación.
      if (ready && reopens < 5 && Date.now() - lastOpen > 20_000) { reopens++; o.log?.(`ElevenLabs (escucha) se cerró (${code}); se reabre (${reopens} de 5)`); connect(); return; }
      // No alcanzó a abrir (un fallo de red pasajero): dos intentos más antes de rendirse; el audio sigue guardándose.
      if (!ready && early < 2) { early++; setTimeout(() => { if (!closed) connect(); }, 500); return; }
      end(`codigo ${code}`);
    });
  };
  // Con la compuerta del micrófono cerrada no llega audio: un tramo corto de silencio cada 5 s mantiene la sesión abierta.
  const keep = setInterval(() => { try { if (ready && ws.readyState === WS.OPEN && Date.now() - lastSent > 5000) flush(Buffer.alloc(CHUNK), false); } catch { /* da igual */ } }, 2500);
  keep.unref?.();
  connect();
  return {
    send: (audio) => {
      if (closed) return;
      hold = hold.length ? Buffer.concat([hold, audio]) : audio;
      while (hold.length >= CHUNK) { // tramos de 100 ms, como recomienda su documentación
        const part = hold.subarray(0, CHUNK); hold = hold.subarray(CHUNK);
        if (ready && ws.readyState === WS.OPEN) flush(part);
        else if (pending.length < 100) pending.push(Buffer.from(part)); // mientras conecta: no se pierde el comienzo (hasta 10 s)
      }
    },
    close: () => { closed = true; clearInterval(keep); pending = []; try { ws.close(); } catch { /* ya cerrado */ } },
  };
}
