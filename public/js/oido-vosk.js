// Prueba del oído en el carro: ¿puede esta página reconocer «Javi…» por sí sola con Vosk (reconocimiento de voz en
// WebAssembly, dentro del navegador)? Solo carga la librería y el modelo desde este mismo sitio; lo que oye no sale del
// navegador ni se guarda. Todo el texto entra con textContent.
import { orden } from './nombre.js';
const $ = (id) => document.getElementById(id);
const res = { modo: '-', carga: 0, frases: 0, javi: 0, lento: 0, oyendo: 0, err: '' };
let model = null, rec = null, ctx = null, node = null, stream = null, t0 = 0, tick = 0, lastAudio = 0;

function draw() {
  const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0;
  $('codigo').textContent = `VK ${typeof Vosk === 'object' ? 1 : 0} ${res.modo} carga=${res.carga}s oyendo=${res.oyendo}s frases=${res.frases} javi=${res.javi} lento=${res.lento}${mem ? ` mem=${mem}` : ''}${res.err ? ` !${res.err}` : ''}`;
}
function stop() {
  clearInterval(tick);
  try { node?.disconnect(); } catch { /* ya */ } try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ya */ } try { ctx?.close(); } catch { /* ya */ } try { rec?.remove(); } catch { /* ya */ }
  node = null; stream = null; ctx = null; rec = null;
  $('b-parar').disabled = true; $('b-todo').disabled = false; $('b-corto').disabled = false;
}
async function start(short) {
  if (typeof Vosk !== 'object') { res.err = 'sin-libreria'; $('estado').textContent = 'No cargó la librería de reconocimiento.'; draw(); return; }
  $('b-todo').disabled = true; $('b-corto').disabled = true; res.err = ''; res.modo = short ? 'corto' : 'todo'; res.frases = 0; res.javi = 0; res.lento = 0; res.oyendo = 0; draw();
  try {
    // El micrófono se pide primero, con el toque: algunos navegadores no lo dan después de una espera larga.
    stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    if (!model) {
      $('estado').textContent = 'Descargando y preparando el reconocimiento (40 MB la primera vez)…';
      const a = performance.now(); model = await Vosk.createModel(new URL('vendor/vosk/model.tar.gz', location.href).href, -1); res.carga = Math.round((performance.now() - a) / 1000);
    }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    // «corto»: solo conoce el nombre y unas palabras; lo demás es «desconocido». Gasta menos, si el nombre está en su vocabulario.
    rec = short ? new model.KaldiRecognizer(ctx.sampleRate, JSON.stringify(['javi', 'javier', 'oye javi', '[unk]'])) : new model.KaldiRecognizer(ctx.sampleRate);
    rec.on('partialresult', (m) => { const t = m?.result?.partial; if (t) $('oigo').textContent = `Oigo: ${String(t).slice(-200)}`; });
    rec.on('result', (m) => {
      const t = String(m?.result?.text ?? '').trim(); if (!t || t === '[unk]') return;
      res.frases++; if (performance.now() - lastAudio > 2500) res.lento++; // el texto llegó muy tarde respecto al audio: el equipo no da abasto
      $('oigo').textContent = `Oí: ${t.slice(-200)}`;
      const o = orden(t); if (o !== null) { res.javi++; $('llamado').textContent = `✅ Te oí llamarme (${res.javi}). Orden: «${o || 'solo el nombre'}»`; }
      draw();
    });
    node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => { lastAudio = performance.now(); try { rec?.acceptWaveform(e.inputBuffer); } catch { res.err = 'audio'; } };
    ctx.createMediaStreamSource(stream).connect(node); node.connect(ctx.destination);
    t0 = performance.now(); tick = setInterval(() => { res.oyendo = Math.round((performance.now() - t0) / 1000); draw(); }, 1000);
    $('estado').textContent = `Oyendo (${short ? 'solo el nombre' : 'todo'}). Di «Javi, ¿qué hora es?» varias veces.`; $('b-parar').disabled = false;
  } catch (e) { res.err = String(e?.name || e?.message || 'error').slice(0, 28); $('estado').textContent = `No se pudo: ${res.err}.`; stop(); }
  draw();
}
$('b-todo').addEventListener('click', () => void start(false));
$('b-corto').addEventListener('click', () => void start(true));
$('b-parar').addEventListener('click', () => { stop(); $('estado').textContent = 'Parado.'; draw(); });
$('ua').textContent = navigator.userAgent;
draw();
