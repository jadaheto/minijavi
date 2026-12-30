// Mide la latencia de voz de punta a punta contra un servidor en marcha: desde que la persona termina de hablar hasta el
// primer audio de la respuesta. Envia frases grabadas (PCM 16 kHz) por el WebSocket como si fueran el microfono.
// Uso: npm run latencia -- [ws://localhost:3000/ws] [pasadas] [--guardar base|ultima] [--interrumpir N]
//   --guardar deja el resultado en data/latencia; --interrumpir N agrega N pruebas de hablarle encima mientras responde
//   (cuánto tarda en notarlo y si después del corte llega más audio).
// Las frases se generan una vez con ElevenLabs y quedan en data/latencia (fuera de git). Lee el .env sin mostrar claves.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), WebSocket = createRequire(import.meta.url)('ws');
try { process.loadEnvFile(join(root, '.env')); } catch { /* sin .env: solo sirve si las frases ya existen */ }
const args = process.argv.slice(2), gi = args.indexOf('--guardar'), saveAs = gi >= 0 ? args.splice(gi, 2)[1] : '';
const ii = args.indexOf('--interrumpir'), cuts = ii >= 0 ? Math.max(0, Math.min(10, Number(args.splice(ii, 2)[1]) || 3)) : 0;
const url = args[0] || `ws://localhost:${process.env.PORT || 3000}/ws`, passes = Number(args[1]) || 2, dir = join(root, 'data', 'latencia');
export const PHRASES = {
  charla1: ['charla', 'Hola, ¿cómo estás hoy?'],
  charla2: ['charla', 'Cuéntame, ¿quién eres tú?'],
  sencilla1: ['sencilla', '¿Qué servicios ofrece Javier para un negocio pequeño?'],
  sencilla2: ['sencilla', '¿Me puedes explicar qué es un agente de voz?'],
  herramienta1: ['herramienta', '¿Qué hora es en este momento?'],
  herramienta2: ['herramienta', '¿Cómo está el clima hoy en Sincelejo?'],
};
mkdirSync(dir, { recursive: true });
for (const [k, [, text]] of Object.entries(PHRASES)) {
  if (existsSync(join(dir, `${k}.pcm`))) continue;
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE_ID}?output_format=pcm_16000`, { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY ?? '', 'Content-Type': 'application/json' }, body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL_ID || 'eleven_v4_turbo', language_code: 'es' }) });
  if (!r.ok) { console.error(`No se pudo generar la frase "${k}" (ElevenLabs respondió ${r.status}).`); process.exit(2); }
  writeFileSync(join(dir, `${k}.pcm`), Buffer.from(await r.arrayBuffer()));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ws = new WebSocket(url);
let queue = Buffer.alloc(0), spoke = 0, onFirst = null, speaking = false, heard = '';
let onCut = null, cutAt = 0, lateAudio = 0, firstAudioAt = 0, states = 0, playEndedAt = 0; // prueba de interrupción
let rate = 24000, audioSecs = 0, playTimer = null, speechId = -1, cutId = -2, endAt = 0; // endAt: cuándo el servidor terminó de entregar la respuesta // el medidor no reproduce: calcula cuánto duraría el audio para avisar «terminó de sonar» a su hora
const pump = setInterval(() => { // 20 ms de audio cada 20 ms, como el microfono; silencio cuando no hay frase
  if (ws.readyState !== 1) return;
  const had = queue.length > 0, c = had ? queue.subarray(0, 640) : Buffer.alloc(640);
  queue = queue.subarray(Math.min(640, queue.length));
  ws.send(c.length < 640 ? Buffer.concat([c, Buffer.alloc(640 - c.length)]) : c);
  if (had && !queue.length) spoke = Date.now(); // se envio la ultima muestra con voz
}, 20);
ws.on('message', (m, bin) => {
  if (bin) return; let d; try { d = JSON.parse(m.toString()); } catch { return; }
  if (d.type === 'user_final') heard = d.text;
  else if (d.type === 'audio' || d.type === 'say') { if (cutAt && d.id === cutId) lateAudio++; firstAudioAt ||= Date.now(); audioSecs += d.type === 'audio' ? (String(d.audio ?? '').length * 0.75) / 2 / rate : String(d.text ?? '').length / 14; if (onFirst) { onFirst(Date.now()); onFirst = null; } }
  else if (d.type === 'state') states++;
  else if (d.type === 'interrupt') { cutAt = Date.now(); cutId = d.id ?? speechId; speaking = false; clearTimeout(playTimer); if (d.id !== undefined) ws.send(JSON.stringify({ type: 'heard', id: d.id, t: firstAudioAt ? Math.max(0, (cutAt - firstAudioAt) / 1000 - 0.1) : 0 })); ws.send(JSON.stringify({ type: 'playback', playing: false })); if (onCut) { onCut(cutAt); onCut = null; } }
  else if (d.type === 'speech_start') { speaking = true; speechId = d.id; rate = d.sampleRate || 24000; audioSecs = 0; firstAudioAt = 0; clearTimeout(playTimer); }
  else if (d.type === 'speech_end') { endAt = Date.now(); // el audio sigue «sonando» lo que dure: hasta entonces el servidor debe creer que el avatar habla
    const left = firstAudioAt ? Math.max(0, firstAudioAt + audioSecs * 1000 - Date.now()) : 0;
    clearTimeout(playTimer); playTimer = setTimeout(() => { speaking = false; playEndedAt = Date.now(); ws.send(JSON.stringify({ type: 'playback', playing: false })); }, left);
  }
  else if (d.type === 'error') { console.error('El servidor avisó:', d.reason); process.exit(2); }
});
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', () => rej(new Error(`no hay servidor en ${url}`))); }).catch((e) => { console.error(e.message); process.exit(2); });
ws.send(JSON.stringify({ type: 'hello' }));
await sleep(1500); const t0 = Date.now(); while (speaking || Date.now() - t0 < 2500) await sleep(200); // deja pasar el saludo
ws.send(JSON.stringify({ type: 'playback', playing: false })); await sleep(1500);
const rows = [];
for (let p = 0; p < passes; p++) for (const [k, [kind]] of Object.entries(PHRASES)) {
  heard = ''; spoke = 0; endAt = 0;
  const first = new Promise((r) => { onFirst = r; setTimeout(() => r(0), 15000); });
  queue = readFileSync(join(dir, `${k}.pcm`));
  const t = await first, ms = t && spoke ? t - spoke : null;
  const w = Date.now(); while (speaking && Date.now() - w < 45000) await sleep(200);
  const total = ms !== null && endAt > spoke ? endAt - spoke : null; // fin de la frase → el servidor terminó de entregar TODA la respuesta
  rows.push({ k, kind, ms, total });
  console.log(`${k.padEnd(13)} ${ms === null ? 'sin respuesta' : String(ms).padStart(5) + ' ms'}  completa ${total === null ? '   n/d' : String(total).padStart(5) + ' ms'}  «${heard.slice(0, 50)}»`);
  await sleep(2500);
}
// Interrupciones: se le habla encima 1,5 s después de que empieza a responder una pregunta de respuesta larga.
const cutRows = []; let skipped = 0;
for (let i = 0; i < cuts; i++) {
  heard = ''; spoke = 0; cutAt = 0; lateAudio = 0; cutId = -2; playEndedAt = 0;
  const first = new Promise((r) => { onFirst = r; setTimeout(() => r(0), 15000); });
  queue = readFileSync(join(dir, 'sencilla1.pcm'));
  if (!(await first)) { console.log('interrupción   sin respuesta que interrumpir'); cutRows.push(null); continue; }
  await sleep(1500);
  const cut = new Promise((r) => { onCut = r; setTimeout(() => r(0), 12000); });
  const began = Date.now(); spoke = 0; queue = readFileSync(join(dir, 'herramienta1.pcm'));
  const at = await cut; await sleep(1200);
  // Si la respuesta fue corta y terminó de sonar antes de que se pudiera reconocer la frase (~2,5 s), no había qué interrumpir: no cuenta.
  if (!at && playEndedAt && playEndedAt - began < 2500) { console.log('interrupción   no cuenta: la respuesta fue corta y terminó antes de poder cortarla'); skipped++; const w1 = Date.now(); while (speaking && Date.now() - w1 < 60000) await sleep(200); await sleep(3000); continue; }
  cutRows.push(at ? { desdeQueEmpezo: at - began, trasTerminarLaFrase: spoke ? at - spoke : null, audioTrasElCorte: lateAudio } : null);
  console.log(`interrupción   ${at ? `notada a los ${at - began} ms de empezar a hablar${spoke && at > spoke ? ` (${at - spoke} ms después de terminar la frase)` : ' (antes de terminar la frase)'}; audio que llegó después del corte: ${lateAudio} tramos` : 'NO se interrumpió'}`);
  // La frase que interrumpió también recibe respuesta, y empieza DESPUÉS del corte: hay que esperar a que arranque y a que
  // termine de sonar. Sin esto la prueba siguiente empezaba con el avatar aún hablando y salía un falso «NO se interrumpió».
  const w0 = Date.now(); while (!speaking && Date.now() - w0 < 8000) await sleep(100);
  const w = Date.now(); while (speaking && Date.now() - w < 60000) await sleep(200);
  await sleep(3000);
}
clearInterval(pump); ws.close();
const stat = (xs) => { const s = xs.filter((x) => x !== null).sort((a, b) => a - b); return s.length ? { n: s.length, mediana: s[Math.floor((s.length - 1) / 2)], p90: s[Math.min(s.length - 1, Math.floor(s.length * 0.9))], min: s[0], max: s[s.length - 1] } : { n: 0 }; };
const out = { cuando: new Date().toISOString(), todas: stat(rows.map((r) => r.ms)) };
for (const kind of ['charla', 'sencilla', 'herramienta']) out[kind] = stat(rows.filter((r) => r.kind === kind).map((r) => r.ms));
out.herramientaCompleta = stat(rows.filter((r) => r.kind === 'herramienta').map((r) => r.total)); // lo que tarda la respuesta ENTERA de una consulta (con la frase de espera, el primer audio no lo refleja)
console.log('\nLATENCIA (fin de la frase → primer audio), ms'); console.table(out);
if (cuts) { const ok = cutRows.filter(Boolean); out.interrupciones = { pedidas: cuts - skipped, noCuentan: skipped, logradas: ok.length, ...stat(ok.map((r) => r.desdeQueEmpezo)), audioTrasElCorte: ok.reduce((a, r) => a + r.audioTrasElCorte, 0) }; console.log('\nINTERRUPCIONES (desde que empieza a hablarle encima → llega el corte), ms'); console.table({ interrupciones: out.interrupciones }); }
if (states) console.log(`Estados que mandó el servidor: ${states} (VOZ_ESTADOS encendida)`);
console.log('RESULTADO ' + JSON.stringify(out));
if (/^[a-z]+$/.test(saveAs) && out.todas.n === rows.length) { writeFileSync(join(dir, `${saveAs}.json`), JSON.stringify(out)); console.log(`Guardado en data/latencia/${saveAs}.json`); }
process.exit(out.todas.n === rows.length ? 0 : 1);
