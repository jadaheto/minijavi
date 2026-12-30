import type { ConfigService } from '../config/config.service';
import type { UsageService } from '../usage/usage.service';

/**
 * Transcribe una nota de voz ya grabada (WhatsApp, Telegram), en español. Deepgram primero; si rechaza por saldo o clave
 * (401/402/403), o si se pidió `STT_PROVIDER=openai`, la transcribe OpenAI (`POST /v1/audio/transcriptions`, multipart
 * con `file`, `model` y `language`; comprobado con una llamada real el 2026-12-21). Lanza con un motivo corto si nadie pudo.
 */
export async function transcribeAudio(cfg: ConfigService, usage: UsageService | undefined, audio: Buffer, mime = 'audio/ogg', f: typeof fetch = fetch): Promise<{ text: string; by: 'deepgram' | 'openai' | 'elevenlabs' }> {
  const kind = mime.split(';')[0] || 'audio/ogg', openai = !!cfg.sttOpenAiKey && cfg.sttProvider !== 'deepgram' && cfg.sttProvider !== 'elevenlabs', eleven = !!cfg.sttElevenKey && cfg.sttProvider !== 'deepgram', backup = openai || eleven;
  let why = '';
  if (!(backup && (cfg.sttProvider === 'openai' || cfg.sttProvider === 'elevenlabs'))) {
    const q = new URLSearchParams({ model: cfg.deepgramModel, language: 'es', smart_format: 'true' });
    const res = await f(`https://api.deepgram.com/v1/listen?${q}`, { method: 'POST', headers: { Authorization: `Token ${cfg.deepgramApiKey}`, 'Content-Type': kind }, body: new Uint8Array(audio), signal: AbortSignal.timeout(30_000) });
    const d: any = await res.json().catch(() => ({}));
    if (res.ok) { usage?.add('deepgram_pre_s', Number(d.metadata?.duration) || 0); return { text: String(d.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '').trim(), by: 'deepgram' }; }
    why = `Deepgram respondió ${res.status}`;
    if (!backup || ![401, 402, 403].includes(res.status)) throw new Error(why);
  }
  const ext = /mpeg|mp3/.test(kind) ? 'mp3' : /wav/.test(kind) ? 'wav' : /mp4|m4a|aac/.test(kind) ? 'm4a' : /webm/.test(kind) ? 'webm' : 'ogg';
  if (openai) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: kind }), `nota.${ext}`);
  form.append('model', cfg.sttOpenAiModel); form.append('language', 'es');
  const res = await f('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${cfg.sttOpenAiKey}` }, body: form, signal: AbortSignal.timeout(45_000) });
  const d: any = await res.json().catch(() => ({}));
  if (res.ok) { usage?.add('openai_stt_pre_s', Number(d.usage?.seconds ?? d.duration) || 0); return { text: String(d.text ?? '').trim(), by: 'openai' }; }
  why = `${why ? `${why}; ` : ''}OpenAI respondió ${res.status}${d?.error?.message ? `: ${String(d.error.message).slice(0, 120)}` : ''}`;
  if (!eleven || ![401, 402, 403, 429].includes(res.status)) throw new Error(why); // 429 = sin saldo en OpenAI (insufficient_quota)
  }
  // Tercer respaldo: ElevenLabs por archivo (`POST /v1/speech-to-text`, multipart con `model_id`, `file` y `language_code`; documentación leída el 2026-12-30).
  const form = new FormData();
  form.append('model_id', cfg.sttElevenFileModel); form.append('language_code', 'es');
  form.append('file', new Blob([new Uint8Array(audio)], { type: kind }), `nota.${ext}`);
  const res = await f('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': cfg.sttElevenKey }, body: form, signal: AbortSignal.timeout(45_000) });
  const d: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${why ? `${why}; ` : ''}ElevenLabs respondió ${res.status}${d?.detail?.message ? `: ${String(d.detail.message).slice(0, 120)}` : ''}`);
  usage?.add('eleven_stt_pre_s', Number(d.audio_duration_secs) || 0);
  return { text: String(d.text ?? '').trim(), by: 'elevenlabs' };
}
