// Prueba del oído en el navegador (carro, página): ¿puede este navegador reconocer «Javi…» por sí solo?
// Solo usa lo que trae el navegador; no habla con el servidor del avatar ni guarda nada. Todo el texto entra con textContent.
const $ = (id) => document.getElementById(id);
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const LANGS = ['es-MX', 'es-US', 'es-ES', 'es-CO'];
const NAMES = new Set(['javi', 'jabi', 'javy', 'yavi', 'xavi', 'havi', 'javier', 'jabier', 'xavier']);
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Lo que viene después del nombre, o null si la frase no lo trae. */
export const orden = (frase) => {
  const w = String(frase ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean), i = w.findIndex((x) => NAMES.has(fold(x)));
  return i < 0 ? null : w.slice(i + 1).join(' ');
};

const res = { sr: !!SR, local: {}, wasm: typeof WebAssembly === 'object', worklet: typeof AudioWorkletNode === 'function', mic: !!navigator.mediaDevices?.getUserMedia, ok: { local: 0, nube: 0 }, err: { local: '', nube: '' }, lang: { local: '', nube: '' } };
const SHORT = { available: 'a', downloading: 'g', downloadable: 'd', unavailable: 'u', 'sin-funcion': 'x', error: 'e' };
const WORD = { available: ['Listo en este equipo', 'si'], downloading: ['Descargándose', 'medio'], downloadable: ['Se puede descargar', 'medio'], unavailable: ['No disponible', 'no'], 'sin-funcion': ['El navegador no lo ofrece', 'no'], error: ['No se pudo consultar', 'no'] };

function row(label, text, cls) { const tr = document.createElement('tr'), a = document.createElement('td'), b = document.createElement('td'); a.textContent = label; b.textContent = text; b.className = cls; tr.append(a, b); return tr; }
function draw() {
  const yn = (v) => [v ? 'Sí' : 'No', v ? 'si' : 'no'];
  const rows = [row('Reconocimiento de voz del navegador', ...yn(res.sr))];
  for (const l of LANGS) { const [t, c] = WORD[res.local[l] ?? 'sin-funcion']; rows.push(row(`Reconocer en este equipo · ${l}`, t, c)); }
  rows.push(row('Micrófono', ...yn(res.mic)), row('WebAssembly (para un detector propio)', ...yn(res.wasm)), row('Audio en segundo plano (AudioWorklet)', ...yn(res.worklet)));
  $('tabla').replaceChildren(...rows);
  const b = (v) => (v ? 1 : 0);
  $('codigo').textContent = `SR${b(res.sr)} ` + LANGS.map((l) => `${l.slice(3).toLowerCase()}=${SHORT[res.local[l] ?? 'sin-funcion']}`).join(' ') + ` M${b(res.mic)} W${b(res.wasm)} A${b(res.worklet)}`
    + ` · equipo ${res.ok.local}${res.lang.local ? `(${res.lang.local.slice(3)})` : ''}${res.err.local ? ` !${res.err.local}` : ''} · servicio ${res.ok.nube}${res.err.nube ? ` !${res.err.nube}` : ''}`;
  $('b-local').disabled = !res.sr; $('b-nube').disabled = !res.sr;
  $('b-instalar').hidden = !LANGS.some((l) => res.local[l] === 'downloadable');
}

async function probe() {
  for (const l of LANGS) {
    if (!SR || typeof SR.available !== 'function') { res.local[l] = 'sin-funcion'; continue; }
    try { res.local[l] = await SR.available({ langs: [l], processLocally: true }); } catch { res.local[l] = 'error'; }
  }
  draw();
}

let rec = null, mode = '';
function stop() { const r = rec; rec = null; mode = ''; try { r?.stop(); } catch { /* ya estaba parado */ } $('b-local').textContent = 'Probar en este equipo'; $('b-nube').textContent = 'Probar con el servicio del navegador'; }
function start(kind) {
  if (rec) { const same = mode === kind; stop(); if (same) { $('estado').textContent = 'Parado.'; return; } }
  const local = kind === 'local';
  const lang = local ? (LANGS.find((l) => res.local[l] === 'available') ?? LANGS.find((l) => res.local[l] === 'downloadable') ?? 'es-MX') : 'es-MX';
  const r = new SR(); rec = r; mode = kind; res.lang[kind] = lang; res.err[kind] = '';
  r.lang = lang; r.continuous = true; r.interimResults = true;
  if (local) { try { r.processLocally = true; } catch { /* el navegador no conoce esa opción */ } }
  $('estado').textContent = local ? `Oyendo en este equipo (${lang}). Si este navegador no conoce esa opción, puede estar usando su servicio.` : `Oyendo con el servicio del navegador (${lang}): el audio puede salir hacia la empresa del navegador.`;
  (local ? $('b-local') : $('b-nube')).textContent = 'Parar';
  r.onresult = (e) => {
    let text = ''; for (let i = e.resultIndex; i < e.results.length; i++) text += e.results[i][0].transcript + ' ';
    $('oigo').textContent = `Oigo: ${text.trim().slice(-200)}`;
    const last = e.results[e.results.length - 1];
    if (last?.isFinal) { const o = orden(last[0].transcript); if (o !== null) { res.ok[kind]++; $('llamado').textContent = `✅ Te oí llamarme (${res.ok[kind]}). Orden: «${o || 'solo el nombre'}»`; draw(); } }
  };
  r.onerror = (e) => { res.err[kind] = String(e.error || 'error').slice(0, 24); $('estado').textContent = `No se pudo: ${res.err[kind]}.`; draw(); };
  r.onend = () => { if (rec === r) { try { r.start(); } catch { stop(); } } }; // algunos navegadores cortan cada cierto tiempo: se retoma
  try { r.start(); } catch (e) { res.err[kind] = String(e?.name || 'error').slice(0, 24); stop(); $('estado').textContent = `No se pudo empezar: ${res.err[kind]}.`; }
  draw();
}

$('b-local').addEventListener('click', () => start('local'));
$('b-nube').addEventListener('click', () => start('nube'));
$('b-instalar').addEventListener('click', async () => {
  const l = LANGS.find((x) => res.local[x] === 'downloadable'); if (!l) return;
  $('estado').textContent = `Descargando ${l}… puede tardar.`;
  try { const ok = await SR.install({ langs: [l], processLocally: true }); $('estado').textContent = ok ? `${l} quedó en este equipo.` : `No se pudo descargar ${l}.`; } catch (e) { $('estado').textContent = `No se pudo descargar: ${String(e?.name || e).slice(0, 40)}.`; }
  await probe();
});
$('ua').textContent = navigator.userAgent;
draw(); void probe();
