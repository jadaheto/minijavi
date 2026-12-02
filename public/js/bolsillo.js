// Vista previa del "Javi de bolsillo": la cara 2D en una pantalla redonda como la de la placa, conversando con el
// servidor real (mismo micrófono, misma voz y mismo lip sync que la página del avatar). Sirve para ver cómo quedará
// antes de tener la placa. No muestra paneles, fondos ni música: la placa no los tendrá.
import { loadFace, createFace, createMind } from './cara2d.js';
import { SpeechPlayer, base64ToBytes } from './audio.js';
import { LipSync } from './lipsync.js';
import { startMic } from './mic.js';
import { connect } from './socket.js';

const $ = (id) => document.getElementById(id);
const TEXT = { idle: 'Toca la pantalla para hablar', listening: 'Escuchando', thinking: 'Pensando', speaking: 'Hablando', away: 'Suspendido: toca para despertarlo' };
const face = createFace($('face'), await loadFace('bolsillo'));
const mini = createFace($('mini'), await loadFace('bolsillo/mini')); // la cara pequeña que acompaña a las tarjetas
const mind = createMind(), lips = new LipSync();
let socket = null, mic = null, audioCtx = null, player = null, live = false, speechId = -1, wasPlaying = false, suspended = false, closeReason = '';
let demo = null; // demostración sin servidor: { t, said }
// Modo placa: con un pase, el servidor manda el audio en binario y la boca ya calculada ([milisegundo, recorte]).
let gadget = false, keys = [], keyAt = 0;

// Tarjetas (Tesla, clima, dólar…): una cifra grande y hasta tres renglones. Varias tarjetas pasan solas; se quitan
// unos segundos después de que el avatar termina de hablar, o con un toque.
let tiles = null; // { list, index, next, seconds, until }
let coverReady = false; // ya llegó una carátula (trama binaria de tipo 2: 150 x 150 en RGB565)
/** Pinta la carátula tal como la recibe la placa. */
function drawCover(bytes) {
  const w = bytes[2] | (bytes[3] << 8), h = bytes[4] | (bytes[5] << 8); if (w !== 150 || h !== 150 || bytes.length < 6 + w * h * 2) return;
  const ctx = $('tile-cover').getContext('2d'), img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const v = bytes[6 + i * 2] | (bytes[7 + i * 2] << 8); img.data[i * 4] = ((v >> 11) & 31) * 255 / 31; img.data[i * 4 + 1] = ((v >> 5) & 63) * 255 / 63; img.data[i * 4 + 2] = (v & 31) * 255 / 31; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0); coverReady = true;
}
const el = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
function drawTile() {
  const t = tiles.list[tiles.index];
  $('tile').dataset.tone = t.tone || 'info';
  $('tile-title').textContent = t.title; $('tile-unit').textContent = t.unit || '';
  // Música: en vez de una cifra va la carátula, entera y sin nada encima (solo direcciones de los servidores de imágenes de Spotify).
  const cover = typeof t.image === 'string' && /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\//.test(t.image) ? t.image : '';
  if (cover) { const img = new Image(); img.src = cover; img.alt = ''; $('tile-big').replaceChildren(img); $('tile-unit').textContent = t.big; } else $('tile-big').textContent = t.big;
  $('tile').classList.toggle('has-cover', !!cover);
  // Tarjeta de música con la carátula que mandó el servidor (ya reducida, como le llega a la placa).
  const music = t.kind === 'music' && !!t.cover && coverReady;
  $('tile').classList.toggle('music', music); $('music-help').hidden = !music;
  $('tile').classList.toggle('list', t.kind === 'list'); $('tile').classList.remove('holding');
  if (music) $('tile-title').textContent = (t.playing === false ? 'En pausa · ' : '') + t.title;
  $('tile-lines').replaceChildren(...(t.lines || []).map((l) => el('span', l)));
  const ring = $('tile-arc').parentElement; ring.classList.toggle('none', t.ring === undefined && !t.hold); // en una solicitud el anillo va vacío: se llena al dejar el dedo
  $('tile-arc').style.strokeDashoffset = '1395'; // el anillo se llena desde cero cada vez
  if (t.ring !== undefined) requestAnimationFrame(() => requestAnimationFrame(() => { $('tile-arc').style.strokeDashoffset = String(1395 * (1 - t.ring / 100)); }));
  $('tile-dots').replaceChildren(...(tiles.list.length > 1 ? tiles.list.map((_, i) => el(i === tiles.index ? 'b' : 'i', '●')) : []));
}
const stepOf = (t) => (t?.kind === 'list' ? 7000 : 4500); // una lista se lee más despacio
function showTiles(list, seconds) {
  if (!Array.isArray(list) || !list.length) return;
  hideClock(); idleAt = performance.now();
  tiles = { list, index: 0, next: performance.now() + stepOf(list[0]), seconds: seconds || 12, until: 0 };
  $('tile').hidden = false; $('screen').classList.add('has-tile'); drawTile();
}
function hideTiles() { idleAt = performance.now(); tiles = null; $('tile').hidden = true; $('screen').classList.remove('has-tile'); }
function tickTiles(now) {
  if (!tiles) return;
  if (holding) return; // con el dedo puesto, la tarjeta no cambia ni se va
  if (tiles.list.length > 1 && now >= tiles.next) { tiles.index = (tiles.index + 1) % tiles.list.length; tiles.next = now + stepOf(tiles.list[tiles.index]); drawTile(); }
  if (mind.state === 'speaking') tiles.until = 0; // mientras habla, se queda
  else { tiles.until ||= now + Math.max(tiles.seconds * 1000, tiles.list.slice(tiles.index).reduce((a, t) => a + stepOf(t), 0)); if (now >= tiles.until) { if (!live && !demo && tiles.list.some((t) => t.kind === 'notice' && t.id)) unseen = true; hideTiles(); } } // se fue sola: la cara queda atenta // un aviso que nadie tocó NO queda como visto: sigue pendiente en el panel y en Telegram
}

function setState(s) { mind.setState(s); $('screen').dataset.state = s; $('status').textContent = TEXT[s]; }
function stopSpeech() { player?.stop(); lips.reset(); speechId = -1; keys = []; keyAt = 0; }
const rest = () => (suspended ? 'away' : live ? 'listening' : 'idle');

function onMessage(msg) {
  switch (msg.type) {
    case 'ready':
      live = true; gadget = !!msg.gadget; setState('listening');
      if (gadget) $('said').textContent = 'Conectado como la placa, en modo dueño.';
      if (msg.tts === 'browser') $('said').textContent = 'Este servidor no tiene voz propia: la vista previa necesita la voz del servidor.';
      break;
    case 'error': closeReason = msg.reason === 'ocupado' ? 'Estoy ocupado con otra persona. Intenta en un momento.' : msg.reason === 'pase' ? 'El pase no sirve: está mal copiado, venció o fue revocado.' : msg.reason === 'sin_voz' ? 'Este servidor no tiene voz propia: la placa la necesita.' : ''; break;
    case 'mouth': if (msg.id === speechId && Array.isArray(msg.k)) keys.push(...msg.k); break;
    case 'user_partial': if (mind.state !== 'speaking') $('said').textContent = msg.text; break;
    case 'user_final': $('said').textContent = msg.text; setState('thinking'); break;
    case 'speech_start': stopSpeech(); speechId = msg.id; player.begin(msg.sampleRate); break;
    case 'audio':
      if (msg.id !== speechId) break;
      if (msg.align) lips.add(msg.align.chars, msg.align.starts, msg.align.ends);
      if (mind.state !== 'speaking') { setState('speaking'); mind.raiseBrows(); }
      player.push(base64ToBytes(msg.audio));
      break;
    case 'speech_end': if (msg.id === speechId) player.end(); break;
    case 'reaction': mind.react(msg.name); break;
    case 'tile': showTiles(msg.tiles, msg.seconds); break;
    case 'suspend': suspended = !!msg.on; if (mind.state !== 'speaking') setState(rest()); break;
    case 'interrupt': stopSpeech(); setState(rest()); break;
  }
}

/** Audio de la placa: 4 bytes de cabecera (tipo 1, 0, número de la respuesta) y PCM de 16 bits. */
function onBinary(data) {
  const b = new Uint8Array(data);
  if (b.length >= 6 && b[0] === 2) { drawCover(b); return; }
  if (b.length < 6 || b[0] !== 1) return;
  if ((b[2] | (b[3] << 8)) !== (speechId & 0xffff)) return; // de una respuesta que ya se cortó
  if (mind.state !== 'speaking') { setState('speaking'); mind.raiseBrows(); }
  player.push(b.subarray(4));
}

function shutdown(message) {
  idleAt = performance.now();
  live = false; suspended = false; stopSpeech(); hideTiles(); setState('idle');
  if (message) $('status').textContent = message;
}

// ---------- avisos que llegan solos ----------
// Con el pase puesto, la página hace lo mismo que la placa enchufada: deja una petición esperando y el aviso llega al
// instante. Suena un tono corto y sale la tarjeta; tocarla abre la conversación para que el avatar lo cuente.
let lastNotice = 0, polling = '', pendingNotice = null;
let unseen = false; // llegó un aviso y nadie lo tocó: la cara queda atenta (cejas arriba, mira hacia donde salió)
let animo = { caido: false, interesado: false }; // del reloj de reposo: servicio caído, interesado reciente
function chime() {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    for (const [f, at] of [[880, 0], [1320, 0.13]]) { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.18, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.22); o.connect(g).connect(audioCtx.destination); o.start(t + at); o.stop(t + at + 0.25); }
  } catch { /* sin audio todavía (el navegador pide un toque antes): el aviso sale igual */ }
}
function showNotices(list, seconds) {
  if (!list.length || live) return; // en plena conversación no se interrumpe: salen al terminar
  showTiles(list, seconds || 40); tiles.until = performance.now() + (seconds || 40) * 1000; chime();
}
async function pollNotices(pase) {
  if (polling === pase) return; polling = pase;
  while (polling === pase && $('pase').value.trim() === pase) {
    try {
      const r = await fetch(`api/placa/avisos?desde=${lastNotice}&espera=25`, { headers: { Authorization: `Bearer ${pase}` }, cache: 'no-store' });
      if (r.status === 401 || r.status === 429) { $('said').textContent = r.status === 401 ? 'El pase no sirve para los avisos.' : 'Demasiados intentos: espera unos minutos.'; break; }
      const d = await r.json();
      if (d.notices?.length) { lastNotice = Math.max(lastNotice, ...d.notices.map((n) => n.id)); showNotices(d.notices, d.seconds); }
    } catch { await new Promise((ok) => setTimeout(ok, 5000)); } // sin red: se reintenta
  }
  if (polling === pase) polling = '';
}
function markSeen(ids) { const pase = $('pase').value.trim(); if (pase && ids.length) fetch('api/placa/avisos/vistos', { method: 'POST', headers: { Authorization: `Bearer ${pase}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => undefined); }
/** Toque sobre un aviso: arriba, el avatar lo cuenta; sobre la cara, se quita sin más. Devuelve si lo atendió. */
function noticeTouch(ev) {
  const t = tiles && tiles.list[tiles.index]; if (!t || t.kind !== 'notice') return false;
  const ids = tiles.list.filter((x) => x.kind === 'notice' && x.id).map((x) => x.id);
  const box = $('screen').getBoundingClientRect(), y = ev ? ((ev.clientY - box.top) / box.height) * 466 : 0;
  hideTiles(); unseen = false;
  if (y >= 270 || demo) { markSeen(ids); if (demo) $('said').textContent = y >= 270 ? 'Aviso quitado.' : 'Aquí se abriría la conversación y el avatar te lo cuenta.'; return true; }
  pendingNotice = ids; return false; // sigue a begin(): abre la conversación con esos avisos
}

// ---------- aprobar dejando el dedo ----------
// Sobre el aviso de una solicitud pendiente (`hold`), 2 segundos con el dedo puesto la aprueban; soltar antes es un toque
// normal. Los pagos de avatar no traen `hold`: no se aprueban desde aquí.
let holding = null, skipClick = false;
function holdStart() {
  const t = tiles && tiles.list[tiles.index]; if (!t || t.kind !== 'notice' || !t.hold || holding) return;
  $('tile').dataset.tone = 'ok'; $('tile').classList.add('holding');
  holding = setTimeout(() => { holding = null; skipClick = true; approve(t); }, 2000);
}
function holdEnd() { if (!holding) return; clearTimeout(holding); holding = null; $('tile').classList.remove('holding'); if (tiles) drawTile(); }
async function approve(t) {
  const pase = $('pase').value.trim();
  let out = { tile: { kind: 'notice', id: 0, title: 'Aprobada', big: 'Listo', tone: 'ok', lines: ['(demostración: no se', 'aprobó nada de verdad)'] }, seconds: 8 };
  if (!demo && pase && t.id) {
    try { const r = await fetch(`api/placa/avisos/${t.id}/aprobar`, { method: 'POST', headers: { Authorization: `Bearer ${pase}` } }); out = r.ok ? await r.json() : { tile: { kind: 'notice', id: t.id, title: 'No se aprobó', big: 'No', tone: 'warn', lines: [r.status === 404 ? 'Ese aviso no se aprueba aquí' : 'El servidor no respondió bien'] } }; }
    catch { out = { tile: { kind: 'notice', id: t.id, title: 'No se aprobó', big: 'No', tone: 'warn', lines: ['Sin conexión'] } }; }
  }
  const others = tiles ? tiles.list.filter((x) => x !== t) : [];
  showTiles([out.tile, ...others], out.seconds || 12); tiles.until = performance.now() + (out.seconds || 12) * 1000; chime();
}

// ---------- reloj de reposo ----------
// Tras 45 s sin conversación ni tarjetas (y con el pase puesto, o en la demostración) sale el reloj: la hora la da el
// servidor una vez y la página sigue contando, como hará la placa. Un toque lo quita.
let idleAt = performance.now(), clock = null, clockAsked = 0;
const two = (n) => String(n).padStart(2, '0');
function showClock(d) { clock = { base: d.now + d.offset * 60000, at: performance.now(), date: d.date, weather: d.weather, tesla: d.tesla }; $('clock').hidden = false; $('screen').classList.add('has-clock'); drawClock(); }
function hideClock() { if (!clock) return; clock = null; $('clock').hidden = true; $('screen').classList.remove('has-clock'); }
function drawClock() {
  const t = new Date(clock.base + (performance.now() - clock.at)), h = t.getUTCHours();
  $('clock-time').textContent = `${h % 12 || 12}:${two(t.getUTCMinutes())}`;
  $('clock-date').textContent = `${clock.date} · ${h < 12 ? 'a. m.' : 'p. m.'}`;
  $('clock-extra').textContent = [clock.weather ? `${clock.weather.temp}° ${clock.weather.desc}` : '', clock.tesla ? `${clock.tesla.charging ? 'Cargando' : 'Carro'} ${clock.tesla.level} %` : ''].filter(Boolean).join(' · ');
  const m = t.getUTCMinutes(); $('clock').style.setProperty('--sx', String([0, 10, -8, 6, -12][m % 5])); $('clock').style.setProperty('--sy', String([0, -8, 10, -12, 6][m % 5])); // se corre cada minuto: la pantalla AMOLED se marca si algo queda fijo
}
async function tickClock(now) {
  if (clock) { if (live || tiles) hideClock(); else { drawClock(); if (!demo && now - clockAsked > 15 * 60000) askClock(); } return; }
  const pase = $('pase').value.trim();
  if (demo || live || tiles || !pase.startsWith('mjb.') || now - idleAt < 45000 || now - clockAsked < 20000) return;
  askClock();
}
async function askClock(show = true) {
  if (show) clockAsked = performance.now();
  try {
    const r = await fetch('api/placa/reposo', { headers: { Authorization: `Bearer ${$('pase').value.trim()}` }, cache: 'no-store' }); if (!r.ok) return;
    const d = await r.json(); if (d.animo) animo = { caido: !!d.animo.caido, interesado: !!d.animo.interesado };
    if (show && !live && !tiles) showClock(d);
  } catch { /* sin red: sigue la cara */ }
}

// ---------- ánimo de reposo ----------
// Lo mismo que sabe la placa: la hora (aquí, la de este computador), si hay un aviso sin abrir, y lo que dijo el servidor
// con el reloj (servicio caído, interesado reciente). La batería y el Wi-Fi solo se ven en la demostración.
let forced = null; // para pruebas: un contexto puesto a mano
function restContext() {
  const calm = { hour: 12, day: 0, nowifi: false, tired: false, down: false, notice: false, lead: false, visible: !tiles && !clock };
  if (demo) return { ...calm, ...demo.ctx };
  if (forced) return { ...calm, ...forced };
  const n = new Date();
  return { ...calm, hour: n.getHours(), day: Math.floor((n.getTime() - n.getTimezoneOffset() * 60000) / 86400000), notice: unseen, down: animo.caido, lead: animo.interesado };
}

/** Toque sobre la tarjeta de música: la carátula pausa o sigue, « y » cambian de canción. Devuelve si lo atendió. */
function musicTouch(ev) {
  const t = tiles && tiles.list[tiles.index]; if (!t || !$('tile').classList.contains('music') || !ev) return false;
  const box = $('screen').getBoundingClientRect(), x = ((ev.clientX - box.left) / box.width) * 466, y = ((ev.clientY - box.top) / box.height) * 466;
  if (y >= 270) return false; // sobre la cara: quita la tarjeta
  const cmd = x < 150 ? 'anterior' : x > 316 ? 'siguiente' : t.playing === false ? 'continuar' : 'pausar';
  if (demo || !live) demoMusic(cmd); else if (gadget) socket?.send({ type: 'music', cmd });
  if (tiles) tiles.until = 0;
  return true;
}

async function begin(ev) {
  if (skipClick) { skipClick = false; return; } // ese toque fue el dedo sostenido que aprobó
  idleAt = performance.now(); mind.touch();
  if (clock) { hideClock(); if (demo) return; }
  if (tiles && musicTouch(ev)) return;
  if (tiles && noticeTouch(ev)) return;
  if (tiles) { hideTiles(); return; } // con una tarjeta en pantalla, el toque la quita
  if (demo) { demo = null; lips.reset(); }
  unseen = false; // ya la tocó: deja de estar atenta (el aviso sigue pendiente en el panel)
  if (live && gadget && mind.state === 'speaking') { stopSpeech(); socket?.send({ type: 'stop' }); setState(rest()); return; } // como en la placa: un toque lo corta
  if (live) { if (suspended) socket?.send({ type: 'wake' }); return; }
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    await audioCtx.resume();
    player ??= new SpeechPlayer(audioCtx);
    mic ??= await startMic(audioCtx, (buffer) => { if (live) socket?.sendAudio(buffer); });
  } catch (e) { shutdown(e?.name === 'NotAllowedError' ? 'Necesito permiso para usar el micrófono.' : 'No pude activar el micrófono.'); return; }
  $('status').textContent = 'Conectando…'; closeReason = '';
  let visitor = ''; try { visitor = localStorage.getItem('bolsillo-visitor') || crypto.randomUUID(); localStorage.setItem('bolsillo-visitor', visitor); } catch { /* sin almacenamiento: sin memoria de visitante */ }
  socket?.close();
  const pase = $('pase').value.trim();
  socket = connect('', visitor, { onMessage, onBinary, onClose: ({ wasReady }) => shutdown(closeReason || (wasReady ? '' : 'No pude conectar. Intenta de nuevo.')) }, pase ? { gadget: pase, ...(pendingNotice ? { notice: pendingNotice } : {}) } : {});
  pendingNotice = null;
}

// Demostración sin micrófono ni servidor: recorre los estados y "dice" una frase moviendo la boca con el mismo lip sync.
const DEMO = [
  { at: 0, state: 'listening', said: '«Javi, ¿cómo va la batería del carro?»' },
  { at: 2.2, state: 'thinking' },
  { at: 3.6, say: 'Tu carro tiene ochenta por ciento de batería. Te alcanza para ir y volver.', tiles: [{ title: 'Tesla de ejemplo', big: '80', unit: '%', ring: 80, tone: 'ok', lines: ['412 km de autonomía', 'Con seguro', 'Adentro 27° · afuera 31°'] }, { title: 'Clima de ejemplo', big: '31', unit: '°C', tone: 'info', lines: ['Parcialmente nublado', 'Máx 33° · mín 24°', 'Lluvia 20 %'] }] },
  { at: 9.2, state: 'listening', said: 'Las tarjetas se quedan unos segundos y se van solas (o con un toque)' },
  { at: 15, state: 'listening', said: '«Javi, pon salsa»', hide: true },
  { at: 17, state: 'thinking' },
  { at: 18.2, say: 'Listo, suena en tu celular.', music: 0 },
  { at: 20.5, state: 'listening', said: 'Música: toca la carátula para pausar, « y » para cambiar de canción. Se queda 20 segundos.' },
  { at: 42, state: 'idle', said: 'Aviso que llega solo: suena un tono y sale la tarjeta. Tocarla abre la conversación; en «Por aprobar», deja el dedo 2 segundos.', hide: true, notice: [{ kind: 'notice', id: 0, title: 'Interesado nuevo', big: 'Nuevo', tone: 'ok', lines: ['Marta de Ejemplo · Panadería', 'Toca para que te lo cuente'] }, { kind: 'notice', id: 0, hold: true, title: 'Por aprobar', big: 'Aprobar', tone: 'warn', lines: ['Plantilla de bienvenida', '+57 300 000 0000', 'Deja el dedo 2 s: aprobar'] }] },
  { at: 56, state: 'listening', said: '«Javi, ¿qué noticias hay?»', hide: true },
  { at: 58, say: 'Hay ocho noticias. Te dejo los titulares en pantalla.', tiles: [{ kind: 'list', title: 'Noticias de ejemplo', big: '', lines: ['1. Titular de ejemplo sobre inteligencia artificial', '2. Otro titular inventado para la demostración', '3. Un tercero, corto'] }, { kind: 'list', title: 'Noticias de ejemplo', big: '', lines: ['4. Las listas pasan solas, de tres en tres', '5. El avatar dice lo importante en voz'] }] },
  { at: 74, state: 'idle', said: 'Reloj de reposo: sale tras 45 segundos sin usarla; un toque lo quita.', hide: true, clock: { offset: 0, date: 'Martes, 24 de noviembre', weather: { temp: 31, desc: 'Parcialmente nublado' }, tesla: { level: 80, charging: false } } },
  { at: 84, react: 'alegria', said: 'Reacción: alegría', hide: true, noclock: true },
  { at: 87.4, react: 'sorpresa', said: 'Reacción: sorpresa' },
  { at: 90.6, react: 'pena', said: 'Reacción: pena' },
  { at: 93.8, react: 'pensativo', said: 'Reacción: pensativo' },
  { at: 97, state: 'away', said: 'Suspendido' },
  // Ánimo de reposo: la cara cambia con la hora y con lo que pasa, y cada tanto hace algo pequeño.
  { at: 101, state: 'idle', ctx: { hour: 23 }, said: 'De noche (10 p. m. a 6 a. m.): soñoliento. Se le cierran los ojos y se despabila.' },
  { at: 111, skip: 20, said: 'A los 20 s sin tocarla se queda dormido; de vez en cuando se sobresalta.' },
  { at: 127, ctx: { hour: 15, notice: true }, said: 'Aviso que nadie abrió: cejas arriba y mira hacia donde salió la tarjeta.' },
  { at: 133, ctx: { hour: 15 }, act: 'bostezo', said: 'De día, cada 20 a 60 s hace algo al azar: un bostezo…' },
  { at: 136.5, act: 'guino', said: '…un guiño…' },
  { at: 138.5, act: 'tararear', said: '…o tararea (sin sonido).' },
  { at: 142.5, ctx: { hour: 15, nowifi: true }, said: 'Sin Wi-Fi: lo busca a un lado y al otro.' },
  { at: 148, ctx: {}, said: '' },
];
// Música de EJEMPLO para la demostración: canciones inventadas y carátulas dibujadas aquí (no son de ningún disco).
const DEMO_SONGS = [['Tarde en la sabana', 'Los de Ejemplo', '#c2410c', '#fbbf24'], ['Brisa del río', 'Conjunto Demo', '#0e7490', '#a7f3d0'], ['Noche de porro', 'La Banda Prueba', '#6d28d9', '#f9a8d4']];
let demoSong = 0, demoPlaying = true;
function demoMusic(cmd) {
  if (cmd === 'siguiente') demoSong = (demoSong + 1) % DEMO_SONGS.length; else if (cmd === 'anterior') demoSong = (demoSong + DEMO_SONGS.length - 1) % DEMO_SONGS.length;
  else if (cmd === 'pausar') demoPlaying = false; else if (cmd === 'continuar') demoPlaying = true;
  const [title, artist, a, b] = DEMO_SONGS[demoSong], c = $('tile-cover').getContext('2d');
  const g = c.createLinearGradient(0, 0, 150, 150); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, 150, 150);
  c.fillStyle = 'rgba(255,255,255,0.9)'; c.beginPath(); c.arc(75, 70, 34, 0, 7); c.fill(); c.fillStyle = a; c.beginPath(); c.arc(75, 70, 9, 0, 7); c.fill();
  c.fillStyle = '#fff'; c.font = '600 12px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('CARÁTULA DE EJEMPLO', 75, 134);
  coverReady = true;
  showTiles([{ kind: 'music', cover: true, playing: demoPlaying, title: 'Spotify · Celular', big: demoPlaying ? 'Suena' : 'Pausa', tone: 'ok', lines: [title, artist] }], 20);
}

function startDemo() {
  hideClock();
  if (live) { socket?.close(); shutdown(''); }
  hideTiles(); demo = { t: 0, step: 0, speakAt: -1, ctx: {} }; lips.reset(); $('said').textContent = '';
}
function runDemo(dt) {
  demo.t += dt;
  while (demo.step < DEMO.length && DEMO[demo.step].at <= demo.t) {
    const s = DEMO[demo.step++];
    if (s.state) setState(s.state);
    if (s.ctx) demo.ctx = s.ctx;
    if (s.skip) mind.skip(s.skip);
    if (s.act) mind.act(s.act);
    if (s.react) mind.react(s.react);
    if (s.tiles) showTiles(s.tiles, 6);
    if (s.notice) { showTiles(s.notice, 12); chime(); }
    if (s.music !== undefined) { demoSong = s.music; demoPlaying = true; demoMusic(''); }
    if (s.hide) hideTiles();
    if (s.noclock) hideClock();
    if (s.clock) { const n = new Date(); showClock({ ...s.clock, now: Date.UTC(2026, 10, 24, n.getHours(), n.getMinutes(), n.getSeconds()) }); }
    if (s.said !== undefined) $('said').textContent = s.said;
    if (s.say) { // tiempos estimados: 14 caracteres por segundo, como la voz del navegador
      const chars = [...s.say], starts = chars.map((_, i) => i / 14), ends = chars.map((_, i) => (i + 1) / 14);
      lips.reset(); lips.add(chars, starts, ends); demo.speakAt = demo.t; demo.speakEnd = demo.t + chars.length / 14;
      setState('speaking'); mind.raiseBrows(); $('said').textContent = s.say;
    }
  }
  if (demo.speakAt >= 0 && demo.t > demo.speakEnd) { demo.speakAt = -1; lips.reset(); }
  if (demo.step >= DEMO.length) { demo = null; return -1; }
  return demo.speakAt >= 0 ? demo.t - demo.speakAt : -1;
}

$('device').addEventListener('click', begin);
$('device').addEventListener('pointerdown', holdStart);
for (const e of ['pointerup', 'pointerleave', 'pointercancel']) $('device').addEventListener(e, holdEnd);
$('demo').addEventListener('click', startDemo);
// Al pegar el pase empiezan a llegar los avisos, como en la placa.
$('pase').addEventListener('change', () => { const p = $('pase').value.trim(); if (p.startsWith('mjb.')) { pollNotices(p); askClock(false); } else polling = ''; }); // la primera vez también pide el ánimo, como la placa
$('real').addEventListener('click', () => { const on = $('device').classList.toggle('real'); $('real').setAttribute('aria-pressed', String(on)); });

let last = performance.now(), shown = null;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  let t = -1;
  if (demo) t = runDemo(dt);
  else {
    const playing = !!player && player.active;
    if (wasPlaying !== playing) { wasPlaying = playing; socket?.send({ type: 'playback', playing }); } // el servidor sabe cuándo termina de sonar
    if (mind.state === 'speaking' && !playing) { lips.reset(); setState(rest()); }
    t = playing ? player.time() : -1;
  }
  let given;
  if (gadget && !demo) { // la boca la dicta el servidor: se busca el último cambio que ya debió sonar
    const ms = t * 1000; while (keyAt < keys.length && keys[keyAt][0] <= ms) keyAt++;
    given = mind.state === 'speaking' && keyAt > 0 ? keys[keyAt - 1][1] : '-';
  }
  mind.setContext(restContext());
  shown = mind.update(dt, lips.update(mind.state === 'speaking' ? t : -1, dt), given);
  if (tiles) mini.draw(shown.frames, 0, 0); else face.draw(shown.frames, shown.dx, shown.dy);
  tickTiles(now); tickClock(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if (new URLSearchParams(location.search).get('demo') === '1') startDemo();
// Para pruebas: poner un cuadro a mano o leer lo que se está mostrando.
window.__bolsillo = { context: (c) => { forced = c; }, skip: (n) => mind.skip(n), act: (n) => mind.act(n), touch: () => mind.touch(), clock: showClock, get clockOn() { return !!clock; }, holdStart, holdEnd, tiles: showTiles, get tile() { return tiles && tiles.list[tiles.index]; }, get shown() { return shown; }, get state() { return mind.state; }, react: (n) => mind.react(n), state_: setState, demo: startDemo, message: onMessage, draw: (frames) => face.draw(frames, 0, 0) };
