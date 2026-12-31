import { createAvatar } from './avatar.js';
import { SpeechPlayer, base64ToBytes } from './audio.js';
import { LipSync, VISEMES } from './lipsync.js';
import { startMic } from './mic.js';
import { connect } from './socket.js';
import { createBackdrop, emojiBurst, floatEmoji } from './fx.js';
import { createMusic, imageColor } from './music.js';
import { createWorkStrip } from './work.js';
import { createTeslaPanel } from './tesla.js';
import { createNewsPanel } from './news.js';
import { createMarketsPanel } from './markets.js';
import { createDataPanel } from './panels.js';
import { createDemoDoc } from './demo-doc.js';
import { BrowserVoice } from './browser-voice.js';
import { createGate } from './mic-gate.js';
import { createCall } from './call.js';
import { createDiag } from './diag.js';
import { createLook } from './look.js';
import { createChat } from './chat.js';
import { createCompact } from './compacto.js';
import { createMac } from './mac.js';
import { createMini } from './mini.js';
import { createWebEar } from './oido-web.js';
import { createCarEar } from './oido-carro.js';
import { createDeskNotices } from './avisos-mac.js';

const $ = (id) => document.getElementById(id);
const STATE_TEXT = { idle: 'En espera', listening: 'Escuchando', thinking: 'Pensando', speaking: 'Hablando', away: 'Suspendido', working: 'Trabajando', paused: 'En pausa', error: 'Algo falló' };
// VOZ_ESTADOS: con la conversación abierta, el estado lo manda el servidor (mensaje `state`) y la página solo lo dibuja.
const SERVER_STATE = { reposo: 'idle', escuchando: 'listening', pensando: 'thinking', trabajando: 'working', hablando: 'speaking', pausado: 'paused', suspendido: 'away', error: 'error' };
let srvStates = false, browsId = -2;
const REQUIRED = [...VISEMES, 'mouthSmile', 'eyeBlink', 'browUp'];
const STANDBY_TEXT = 'Háblame o toca la pantalla para conversar';
const ERRORS = {
  codigo: 'Escribe el código de acceso.', ocupado: 'Estoy ocupado con otra persona. Intenta en un momento.',
  tiempo: 'Llegamos al tiempo máximo. Háblame para empezar otra conversación.', inactividad: '',
  escucha: 'Se perdió la conexión con el servicio de escucha. Háblame para reintentar.',
  sin_escucha: 'En este momento no puedo oírte: el servicio de escucha no está disponible. Ya se avisó para arreglarlo; inténtalo más tarde.',
  demo_tiempo: 'La charla de prueba llegó a su tiempo máximo. Toca para empezar otra.', demo_limite: 'Esta demostración llegó a su límite de uso de hoy. Vuelve mañana.',
  demo_vencida: 'Esta demostración ya venció.', demo_no_existe: 'Esta demostración no existe.', demo_no_lista: 'Esta demostración todavía se está preparando. Intenta en un rato.',
};
// Enlace de la demo de un negocio (/demo/<id>): el servidor marca la pagina con su id; la conversacion es con ese asistente.
const DEMO_PAGE = document.querySelector('meta[name="minijavi-demo"]')?.getAttribute('content') || '';

// Que es este servicio: el minijavi de Javier o el asistente de un negocio (modo negocio: su marca, su avatar, su voz).
const MODO = await fetch(new URL('/api/modo', location.href), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const NEGOCIO = MODO && MODO.modo === 'negocio' ? MODO : null;
const DEMO_AVATAR = DEMO_PAGE ? document.querySelector('meta[name="minijavi-demo-avatar"]')?.getAttribute('content') || '' : ''; // el avatar del catálogo que eligió esta demo
// Avatar personalizado de esta demo: piel, pelo y ojos del cliente sobre el avatar del catálogo ("#piel,#pelo,#ojos").
const DEMO_TINT = (() => { const [piel, pelo, ojos] = (document.querySelector('meta[name="minijavi-demo-tinte"]')?.getAttribute('content') || '').split(','); return DEMO_AVATAR && (piel || pelo || ojos) ? { piel, pelo, ojos } : null; })();
const avatar = await createAvatar($('stage'), NEGOCIO ? String(NEGOCIO.avatar || '') : DEMO_AVATAR, NEGOCIO ? null : DEMO_TINT);
const missing = REQUIRED.filter((n) => !avatar.morphNames.includes(n));
if (missing.length) console.warn('Al modelo le faltan morph targets:', missing);
if (new URLSearchParams(location.search).get('subs') === '0') $('subtitles').classList.add('off'); // subtitulos opcionales: ?subs=0

const lips = new LipSync();
// Voz del navegador: se usa cuando el servidor avisa que no tiene voz propia (sin clave de ElevenLabs).
const browserVoice = new BrowserVoice(
  (chars, starts, ends) => { lips.add(chars, starts, ends); for (let i = 0; i < chars.length; i++) subChars.push({ c: chars[i], t: starts[i] }); },
  (t) => { lips.cut(t); subChars = subChars.filter((x) => x.t < t); subShown = Math.min(subShown, subChars.length); },
);
let serverPlayer = null; // reproductor del audio que manda el servidor (ElevenLabs)
// Musica de fondo (modo dueño): el servidor manda la cola; aqui suena en el mini reproductor y baja cuando alguien habla.
// Panel animado del Tesla (modo dueño): aparece cuando el avatar consulta el carro.
const tesla = createTeslaPanel($('tesla'));
// Noticias de inteligencia artificial: lista numerada o una noticia abierta con su QR. Al tocar una se le avisa al servidor.
const news = createNewsPanel($('news'), (index) => { socket?.send({ type: 'news', index }); if (!news.active && state !== 'speaking') backdrop.show(restScene()); }); // al cerrarlas se va tambien su fondo
// Mercados de prediccion (modo dueño, solo consulta): lista numerada con las probabilidades de cada opcion.
const markets = createMarketsPanel($('markets'), () => { if (!markets.active && state !== 'speaking') backdrop.show(restScene()); }); // al cerrarlos se va su fondo
// Paneles de datos: dolar y Bitcoin, estado de los servicios y consumo.
const dataPanel = createDataPanel($('panel'));
const demoDoc = createDemoDoc($('demo-doc'));
// Vista previa del resumen del dia con datos de EJEMPLO (no consulta nada): abrir con ?demo=resumen.
if (new URLSearchParams(location.search).get('demo') === 'resumen') {
  const cards = [
    { id: 'clima', icon: '🌤', label: 'Ciudad de ejemplo', value: 29, unit: '°C', note: 'parcialmente nublado · máx 33 · lluvia 20 %' },
    { id: 'tesla', icon: '🔋', label: 'Carro de ejemplo', value: 78, unit: '%', meter: 78, note: '312 km' },
    { id: 'interesados', icon: '👤', label: 'Interesados nuevos', value: 2, alert: true, note: 'Persona Uno, Persona Dos', list: ['Persona Uno · bot whatsapp', 'Persona Dos · agente voz'] },
    { id: 'aprobaciones', icon: '✅', label: 'Por aprobar', value: 1, alert: true, note: 'en la bandeja' },
    { id: 'tareas', icon: '📋', label: 'Plane · Proyecto de ejemplo', value: 3, alert: true, note: '1 atrasadas · 2 hoy · 9 abiertas', list: ['Tarea de ejemplo A', 'Tarea de ejemplo B'] },
    { id: 'trm', icon: '💵', label: 'Dólar (TRM)', value: 3415.1, unit: 'COP', decimals: 2, change: -12.4, changeUnit: 'pesos' },
    { id: 'btc', icon: '₿', label: 'Bitcoin', value: 57195, unit: 'USD', change: 1.8, changeUnit: '%' },
  ];
  setTimeout(() => { $('gate').hidden = true; dataPanel.show({ kind: 'brief', title: 'Buenos días, Javier', subtitle: 'Sábado, 21 de noviembre (ejemplo)', scene: 'soleado', cards, headlines: ['Titular de ejemplo de Colombia', 'Titular de ejemplo de inteligencia artificial'], failed: [] }); }, 1500);
}
// Vista previa de la agenda con datos de EJEMPLO (no consulta nada): abrir con ?demo=agenda.
if (new URLSearchParams(location.search).get('demo') === 'agenda') {
  const days = [
    { date: '', label: 'Hoy · martes, 24 de noviembre', events: [{ time: 'Todo el día', title: 'Cumpleaños de ejemplo', allDay: true }, { time: '9:00 a. m.', title: 'Reunión de ejemplo con un cliente', where: 'Videollamada', others: 2 }, { time: '3:30 p. m.', title: 'Revisión del proyecto de ejemplo', where: 'Oficina', others: 1, tentative: true }] },
    { date: '', label: 'Mañana · miércoles, 25 de noviembre', events: [{ time: '11:00 a. m.', title: 'Llamada de ejemplo', others: 1 }] },
  ];
  setTimeout(() => { $('gate').hidden = true; dataPanel.show({ kind: 'agenda', title: 'Agenda · Esta semana (ejemplo)', days, total: 4 }); backdrop.show(restScene()); }, 900);
}
// Vista previa de los mercados con datos de EJEMPLO (no consulta nada): abrir con ?demo=mercados.
if (new URLSearchParams(location.search).get('demo') === 'mercados') {
  const o = (label, pct, d1, trend) => ({ label, pct, d1, trend });
  const items = [
    { n: 1, title: 'Ejemplo: ¿decisión del banco central en diciembre?', ends: '2026-12-10', volume24: 3969460, more: 1, options: [o('Aumento de 25 pb', 89.5, -3, { m: 78.5, w: 88.5, d: 92.5 }), o('Sin cambios', 8.3, 5.3, { m: 18.5, w: 3, d: 3 }), o('Aumento de 50+ pb', 1.8, -3.1, { m: 2.7, w: 7.7, d: 4.9 }), o('Recorte de 25 pb', 0.4, 0.1, { m: 0.7, d: 0.3 })] },
    { n: 2, title: 'Ejemplo: ¿una empresa de IA sale a bolsa antes de junio?', ends: '2027-06-30', volume24: 410000, more: 0, options: [o('Sí', 34, 6.5, { m: 18, w: 22, d: 27.5, h: 33 }), o('No', 66, -6.5, { m: 82, w: 78, d: 72.5, h: 67 })] },
    { n: 3, title: 'Ejemplo: ¿qué precio alcanzará Bitcoin este año?', ends: '2027-01-01', volume24: 1357487, more: 20, options: [o('↓ 55,000', 63.5, -4.2, { m: 41, w: 70, d: 67.7 }), o('↓ 50,000', 39.9, -2, { m: 22, w: 44, d: 41.9 }), o('↑ 70,000', 12, 1.1, { m: 30, w: 9, d: 10.9 })] },
    { n: 4, title: 'Ejemplo: próximas elecciones presidenciales', ends: '2027-04-19', volume24: 870556, more: 40, options: [o('Candidata A', 45.7, 0.3, { m: 44, w: 46.5, d: 45.4 }), o('Candidato B', 17.3, -0.8, { m: 12, w: 18, d: 18.1 }), o('Candidato C', 14.5, 0, { m: 15 })] },
  ];
  let step = 0; const next = () => { const k = step++ % 3; showMarkets(k === 0 ? { action: 'list', title: 'Mercados que más se mueven hoy (ejemplo)', items } : { action: 'open', title: 'Ejemplo', items, index: k }); };
  setTimeout(() => { $('gate').hidden = true; next(); setInterval(next, 9000); }, 1500);
}
// Vista previa del panel con datos de EJEMPLO (no consulta el carro): abrir con ?demo=tesla. Se repite para ver la animacion.
if (new URLSearchParams(location.search).get('demo') === 'tesla') {
  const demo = [
    { focus: 'bateria', name: 'Ejemplo', live: true, level: 64, rangeKm: 322, limit: 80, charging: 'Charging', minutesLeft: 90, kw: 11, locked: true, doors: [false, false, false, false], trunks: [false, false], windows: [false, false, false, false], sentry: true, inside: 27, outside: 31, climateOn: false, odoKm: 16093, version: '2026.32.1' },
    { focus: 'seguridad', name: 'Ejemplo', live: false, ageMin: 190, level: 17, rangeKm: 80, limit: 80, charging: 'Disconnected', locked: false, doors: [true, false, false, true], trunks: [false, true], windows: [true, false, false, false], sentry: false, inside: 34, outside: 31, climateOn: true, odoKm: 16093, version: '2026.32.1' },
    { focus: 'todo', name: 'Ejemplo', live: true, level: 41, rangeKm: 205, limit: 90, charging: 'Stopped', locked: true, doors: [false, false, false, false], trunks: [false, false], windows: [false, false, false, false], sentry: false, inside: 22, outside: 24, climateOn: true, odoKm: 16093, version: '2026.32.1' },
  ];
  let i = 0; const next = () => tesla.show(demo[i++ % demo.length]);
  setTimeout(() => { $('gate').hidden = true; next(); setInterval(next, 9000); }, 1500);
}
// Spotify: el reproductor web pide su token al servidor por el mismo socket (solo lo entrega en sesiones del dueño).
let tokenWaiters = [];
const spotifyToken = () => new Promise((resolve, reject) => {
  if (!socket) return reject(new Error('sin conexión'));
  tokenWaiters.push({ resolve, reject }); socket.send({ type: 'spotify_token' });
  setTimeout(() => reject(new Error('el servidor no entregó el token')), 8000);
});
// Con Spotify la caratula de lo que suena se ve grande y entera al lado del avatar (que se corre para no taparla), y el
// fondo toma su color. Sus reglas no permiten recortarla, difuminarla ni poner nada encima.
// El color se lee de la misma imagen ya cargada (las dos caratulas se piden con CORS: si una se pidiera sin el, el
// navegador reutilizaria esa copia y no dejaria leer el color).
let coverFor = '';
function setCover(track) {
  const bg = $('cover-bg'), art = $('cover-art'), img = art.querySelector('img'), url = track?.image || '';
  art.hidden = !url; document.body.classList.toggle('cover', !!url);
  if (!url) { coverFor = ''; bg.classList.remove('on'); for (const l of bg.querySelectorAll('.cover-blur')) l.classList.remove('on'); return; }
  img.alt = `Carátula de ${track.album || track.title}`; art.href = track.url || 'https://open.spotify.com/'; art.title = 'Abrir en Spotify';
  if (coverFor === url) return;
  coverFor = url;
  const paint = (ok) => {
    if (coverFor !== url) return;
    const c = ok ? imageColor(img) : null; bg.style.backgroundColor = c ? `rgb(${c.join(',')})` : '#191414'; // debajo, su color (y el de Spotify si no se pudo leer)
    // Encima, la caratula desenfocada: se pinta en la capa que esta oculta y se funde con la anterior.
    const [a, b] = bg.querySelectorAll('.cover-blur'), next = a.classList.contains('on') ? b : a, prev = next === a ? b : a;
    if (ok && /^https:\/\/[a-z0-9.-]+\/[\w\-./]+$/i.test(url)) { next.style.backgroundImage = `url("${url}")`; next.classList.add('on'); }
    prev.classList.remove('on');
    bg.classList.add('on');
  };
  img.onload = () => paint(true); img.onerror = () => paint(false);
  img.src = url;
}
const music = createMusic($('music'), (st) => socket?.send({ type: 'music', ...st }), { getToken: spotifyToken, onCover: setCover });
let duckUntil = 0;
function onMusic(msg) {
  if (msg.action === 'play') music.play(msg.queue, msg.index, msg.volume, msg.source);
  else if (msg.action === 'pause') music.pause();
  else if (msg.action === 'resume') music.resume();
  else if (msg.action === 'stop') music.stop();
  else if (msg.action === 'volume') music.setVolume(msg.volume);
}
// Taller de programacion (modo dueño): mientras Claude Code trabaja, el fondo es un editor, las gafas reflejan el
// codigo y arriba se ve en que va. Los fondos que pide una respuesta mandan mientras el avatar habla.
let work = null;
// Fondo de reposo: la actividad de la suspension, el editor del taller o el del panel que este en pantalla. Cada panel
// tiene el suyo (noticias: bandera o red neuronal; mercados y dolar: pantalla de bolsa; Tesla y trayecto: carretera;
// cargadores y Tesla cargando: energia; tablero, servicios y consumo: los suyos). La musica de YouTube lleva ondas; la de
// Spotify, su caratula desenfocada (otra capa). Las imagenes generadas y los bocetos no llevan fondo.
let newsScene = null, sceneHold = 0, hadPanelScene = false;
const DATA_SCENES = { ranking: 'mercado', fusible: 'mercado', trabajo: 'flujo', misiones: 'radar', modulos: 'tablero', finance: 'mercado', status: 'radar', usage: 'flujo', board: 'tablero', route: 'carretera', chargers: 'energia', brief: 'soleado', agenda: 'tablero', mail: 'flujo', files: 'tablero', web: 'neuronal', conexion: 'flujo', salud: 'energia', cripto: 'mercado', papel: 'mercado' };
/** Fondo del panel que esta en pantalla (null si no hay ninguno). Manda sobre el fondo que pida una respuesta. */
const panelScene = () => (news.active ? newsScene || 'neuronal' : markets.active ? 'mercado' : tesla.active ? (tesla.charging ? 'energia' : 'carretera')
  : dataPanel.active ? dataPanel.scene || DATA_SCENES[dataPanel.kind] || null : null);
const restScene = () => (activity ? ACTIVITIES[activity].scene : work ? 'codigo' : panelScene() ?? (music.active && music.source === 'youtube' ? 'ondas' : null));
// Modo suspension: el avatar deja de responder (sigue oyendo solo su nombre) y se entretiene con una actividad que va
// rotando. `dormant`: la suspension ya vencio en el servidor; el microfono no se envia y solo despierta con un toque.
const ACTIVITIES = {
  juego: { scene: 'pong', label: '🏓 Jugando ping-pong' },
  dormir: { scene: 'noche', label: '😴 Durmiendo', emoji: ['💤'], every: 1.5 },
  leer: { scene: 'codigo', label: '📖 Leyendo código' },
  musica: { scene: 'ondas', label: '🎧 Oyendo música', emoji: ['🎵', '🎶'], every: 0.9 },
};
let suspended = false, dormant = false, wakeWord = 'Javi', activity = null, actUntil = 0, actQueue = [], floatAt = 0, startleAt = 0, awayNotice = '';
function setActivity(name) {
  if (name === activity) return;
  activity = name; avatar.setActivity(name);
  $('away').hidden = !name || !live;
  if (name) $('away-text').textContent = `${ACTIVITIES[name].label} · di «${wakeWord}» o toca la pantalla`;
  $('away-notice').textContent = awayNotice;
  if (state !== 'speaking') backdrop.show(restScene());
}
function setSuspended(on, notice) {
  suspended = !!on; awayNotice = on ? (notice || '') : '';
  $('away-notice').textContent = awayNotice;
  if (!on) { setActivity(null); if (state === 'away') setState(live ? 'listening' : 'idle'); }
  else { hideCard(); setSub('sub-user', ''); if (state !== 'speaking' && state !== 'thinking') setState('away'); }
}
const restState = () => (suspended || dormant ? 'away' : live ? 'listening' : 'idle');
/** Va cambiando de actividad cada medio minuto, mas o menos, sin repetir hasta haber pasado por todas. */
function runActivities(now) {
  if (state !== 'away') { if (activity) setActivity(null); actUntil = 0; return; }
  if (now >= actUntil) {
    if (!actQueue.length) actQueue = Object.keys(ACTIVITIES).sort(() => Math.random() - 0.5).filter((a, i) => i || a !== activity);
    setActivity(actQueue.shift()); actUntil = now + 26000 + Math.random() * 16000; startleAt = now + 9000 + Math.random() * 9000;
  }
  const a = ACTIVITIES[activity];
  if (a.emoji && now >= floatAt) { floatAt = now + a.every * 1000; floatEmoji($('fx'), a.emoji); }
  if (activity === 'juego') { const b = backdrop.ball; avatar.look(b.x * 0.9, b.y * 0.7); }
  if (activity === 'dormir' && now >= startleAt) { startleAt = now + 14000 + Math.random() * 12000; avatar.react('sorpresa'); } // se despierta sobresaltado y vuelve a dormirse
  if (activity === 'leer' && now >= startleAt) { startleAt = now + 8000 + Math.random() * 8000; avatar.react(Math.random() < 0.5 ? 'pensativo' : 'alegria'); }
}
const workStrip = createWorkStrip($('work'), { onCancel: () => socket?.send({ type: 'work_cancel' }) });
function setWork(msg) {
  work = msg && msg.active ? msg : null;
  avatar.setWork(!!work, work?.code);
  workStrip.work(msg);
  if (state !== 'speaking') backdrop.show(restScene());
}
const backdrop = createBackdrop($('backdrop'));
backdrop.onScore = (who) => { if (activity === 'juego') avatar.react(who === 'avatar' ? 'celebracion' : 'pena'); };
let audioCtx = null, player = null, socket = null, mic = null;
let state = 'idle', live = false, connecting = false, speechId = -1, subChars = [], subShown = 0, wasPlaying = false, closeReason = '';
// Modo espera: tras el primer toque el microfono queda abierto en el navegador (sin enviar nada). Cuando alguien habla,
// la conversacion arranca sola y lo que dijo mientras se conectaba se envia desde este pequeno buffer.
let armed = false, loud = 0, retryAt = 0;
const prebuffer = [];
// Compuerta del microfono: suspendido, o con musica o un encargo en curso y 20 s sin que nadie hable, el audio solo se
// envia cuando hay voz. El servidor decide si se usa y con que umbral (`ready.gate`).
let gate = null, lastTalk = 0;
// App de Mac: la conversación se cierra sola a los MAC_QUIET_MS sin que Javier le hable
// (para no gastar escucha con el micrófono abierto). Las voces de fondo no reinician la cuenta: solo una frase aceptada.
// Con «llamarlo por su nombre» (el nombre lo oye el Mac por sí solo, sin enviar audio) la conversación dura lo justo: 8 s.
// Lo mismo vale en el navegador con «Llamarme por mi nombre» encendido (el nombre lo reconoce el propio navegador).
// Se resuelve cuando ya se sabe si este es un dispositivo del dueño (la app puede llamar a la página apenas carga).
let ownerDevice = false; // este navegador es un dispositivo registrado del dueño (lo dice el servidor)
const ownerKnown = (() => { let done = () => undefined; const wait = new Promise((r) => { done = r; }); return { wait, done: () => done() }; })();
let carOwner = false; // modo carro en un dispositivo del dueño
let wasCalled = false; // esta conversación se abrió porque lo llamaron por su nombre (oído del carro)
let keepHold = false; // el cierre corto ya ocurrió: los cierres que le siguen (el del socket) tampoco quitan lo que hay en pantalla
let ear = null; // oído del navegador (solo dispositivos del dueño, solo si el navegador reconoce en el equipo)
// Modo carro: el oído que reconoce el nombre dentro de la página (Vosk), para navegadores sin reconocimiento propio.
let carEar = null, carEarTried = false, calledNow = false;
const shortMode = () => !!window.__javiMac || !!ear?.on || !!carEar?.on, quietMs = () => (window.__javiNombre || ear?.on || carEar?.on ? 8000 : 20000);
const tellApp = (m) => { try { window.webkit?.messageHandlers?.javi?.postMessage(m); } catch { /* fuera de la app */ } };
let macQuiet = 0;
const ecoMode = (now) => !!gate && (suspended || ((!!work || music.active || car) && state === 'listening' && now - lastTalk > 20000));

// Identificador al azar de este navegador, para que el avatar reconozca a quien vuelve. En un kiosco compartido se
// desactiva con ?kiosco=1 (todas las personas usarian el mismo navegador).
const KIOSK = new URLSearchParams(location.search).get('kiosco') === '1';
// Modo carro (?carro=1, pensado para el navegador del Tesla): el avatar solo atiende las frases que traen su nombre,
// como un asistente de voz; lo demas que se oiga en el carro se descarta en el servidor. Se recuerda en este navegador.
const carParam = new URLSearchParams(location.search).get('carro');
try { if (carParam === '1') localStorage.setItem('carro', '1'); else if (carParam === '0') localStorage.removeItem('carro'); } catch { /* sin almacenamiento */ }
const CAR = carParam === '1' || (carParam !== '0' && (() => { try { return localStorage.getItem('carro') === '1'; } catch { return false; } })());
let car = false;
// Medidor de la escucha (?diag=1): para ajustar los umbrales con el telefono real.
const diag = new URLSearchParams(location.search).get('diag') === '1' ? createDiag($('diag')) : null;
function visitorId() {
  if (KIOSK) return undefined;
  try {
    let id = localStorage.getItem('minijavi_visitor');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('minijavi_visitor', id); }
    return id;
  } catch { return undefined; }
}
let cardTimer = null;
function showCard(card) {
  if (gallery) hideGallery(); // comparten el mismo lugar de la pantalla
  // La tarjeta (casi siempre un QR recien creado) no puede quedar debajo de un panel: se cierra lo que haya a la derecha.
  if (news.active) { news.hide(); socket?.send({ type: 'news', index: 0 }); }
  if (markets.active) markets.hide();
  if (tesla.active) tesla.hide();
  if (dataPanel.active) dataPanel.hide();
  $('card-title').textContent = card.title || '';
  $('card-lines').replaceChildren(...(card.lines || []).map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
  $('card-qr').hidden = !card.qr; if (card.qr) $('card-qr').src = card.qr;
  $('card-caption').textContent = card.caption || '';
  $('card').hidden = false;
  clearTimeout(cardTimer); cardTimer = setTimeout(hideCard, card.qr ? 30000 : 14000); // el QR se queda mas tiempo para alcanzar a escanearlo
}
function hideCard() { clearTimeout(cardTimer); $('card').hidden = true; }

// Galeria: fotos (Pexels) o bocetos en vivo (paginas del taller), numerados al lado del avatar. La seleccionada se pone
// ademas de fondo. Los bocetos van en iframes aislados (sandbox): son paginas escritas por Claude Code.
let gallery = null;
function frameOf(url) { const f = document.createElement('iframe'); f.src = url; f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('scrolling', 'no'); f.tabIndex = -1; f.loading = 'lazy'; f.title = ''; return f; }
function selectGallery(index, tell) {
  if (!gallery) return;
  gallery.index = Math.max(0, Math.min(gallery.items.length - 1, index));
  const item = gallery.items[gallery.index];
  [...$('gallery-items').children].forEach((el, i) => { el.classList.toggle('on', i === gallery.index); if (i === gallery.index) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  const bg = $('photo-bg');
  if (item.frame) bg.replaceChildren(frameOf(item.frame)); else { const img = new Image(); img.src = item.full || item.thumb; img.alt = ''; bg.replaceChildren(img); }
  bg.classList.add('on');
  const credit = $('gallery-credit'); credit.replaceChildren();
  if (gallery.kind === 'fotos') { // condiciones de Unsplash: credito al fotografo y a Unsplash, con enlace
    const a = document.createElement('a'); a.href = item.link || 'https://unsplash.com'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = item.credit || 'Fotos de Unsplash';
    credit.append(a);
  } else credit.textContent = gallery.kind === 'generadas' ? `${item.credit || ''} · ${item.label || ''}` : item.label || '';
  if (tell) socket?.send({ type: 'gallery', index: gallery.index });
}
function showGallery(msg) {
  if (msg.action === 'hide' || !msg.items?.length) { hideGallery(); return; }
  if (msg.action === 'select' && gallery && gallery.items.length === msg.items.length) { selectGallery(msg.index, false); return; }
  gallery = { kind: msg.kind, items: msg.items, index: msg.index || 0 };
  hideCard(); $('gallery-title').textContent = msg.title || '';
  document.body.classList.add('showing'); // el avatar se achica a la esquina y la imagen se ve en grande
  $('gallery-items').replaceChildren(...msg.items.map((item, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'gallery-item'; b.setAttribute('aria-label', `${i + 1}: ${item.label || ''}`);
    if (item.frame) b.append(frameOf(item.frame)); else { const img = new Image(); img.src = item.thumb; img.alt = item.label || ''; img.loading = 'lazy'; b.append(img); }
    const num = document.createElement('span'); num.textContent = String(i + 1); b.append(num);
    b.addEventListener('click', () => selectGallery(i, true));
    return b;
  }));
  $('gallery').hidden = false;
  // Las miniaturas de bocetos son la pagina completa (1280 px de ancho) reducida al ancho de la miniatura.
  requestAnimationFrame(() => { for (const el of $('gallery-items').children) { const f = el.querySelector('iframe'); if (f) f.style.transform = `scale(${el.clientWidth / 1280})`; } });
  selectGallery(gallery.index, false);
}
function hideGallery() { gallery = null; document.body.classList.remove('showing'); $('gallery').hidden = true; $('gallery-items').replaceChildren(); $('photo-bg').classList.remove('on'); setTimeout(() => { if (!gallery) $('photo-bg').replaceChildren(); }, 900); }

function setState(s, fromServer = false) {
  if (srvStates && live && !fromServer) return; // con la máquina del servidor, nadie más cambia el estado
  if (s === state) return;
  state = s; avatar.setState(s);
  $('status').dataset.state = s; $('status-text').textContent = car && live && s === 'listening' ? `Di «${wakeWord}…»` : STATE_TEXT[s];
}
// Subtitulos: aparecen y, unos segundos despues del ultimo cambio, se desvanecen (pedido por Javier: no deben quedarse en pantalla).
const SUB_MS = { 'sub-user': 3500, 'sub-avatar': 4500 }, subTimers = {};
function setSub(id, text) {
  const el = $(id);
  clearTimeout(subTimers[id]); el.classList.remove('fade'); el.textContent = text;
  if (text) subTimers[id] = setTimeout(() => { el.classList.add('fade'); subTimers[id] = setTimeout(() => { el.textContent = ''; el.classList.remove('fade'); }, 700); }, SUB_MS[id]);
}

/** Mercados en pantalla, con su fondo de pantalla de bolsa mientras se ven (lo demas que comparta ese lugar se quita). */
function showMarkets(msg) { hideCard(); if (gallery) hideGallery(); tesla.hide(); news.hide(); dataPanel.hide(); markets.show(msg); if (state !== 'speaking' || markets.active) backdrop.show(restScene()); }

function stopSpeech() { player?.stop(); lips.reset(); speechId = -1; subChars = []; }

/** Le manda al servidor la ubicacion de este navegador, o que no la entrega (sin soporte, sin permiso o sin señal). */
function sendLocation() {
  if (!navigator.geolocation) { socket?.send({ type: 'location', error: 'sin soporte' }); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => socket?.send({ type: 'location', lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
    (e) => socket?.send({ type: 'location', error: e.code === 1 ? 'sin permiso' : 'no disponible' }),
    { enableHighAccuracy: true, timeout: 6500, maximumAge: 60000 });
}

function onMessage(msg) {
  diag?.on(msg);
  switch (msg.type) {
    case 'ready':
      if (msg.owner && !CAR) chat.show(true);
      else if (msg.chat && !CAR) { chat.plain(); chat.show(true); } // chat escrito para visitantes
      if (pendingText || pendingFiles.length) { const t = pendingText, f = pendingFiles; pendingText = ''; pendingFiles = []; setTimeout(() => socket?.send({ type: 'text', text: t, files: f }), 0); }
      live = true; connecting = false; $('gate').hidden = true; $('mic').hidden = !mic; setState('listening'); // sin micrófono (la persona eligió escribir) no se dice «micrófono activo» call.show(!CAR); call.setLook(!!msg.look);
      gate = msg.gate > 0 ? createGate({ rms: msg.gate }) : null; lastTalk = performance.now(); macQuiet = lastTalk;
      keepHold = false; ear?.pause(); carEar?.pause(); tellApp({ tipo: 'conversacion', viva: true }); // mientras hay conversación, la app deja de oír el nombre (no se oye a sí mismo)
      if (msg.wake) wakeWord = msg.wake[0].toUpperCase() + msg.wake.slice(1);
      car = !!msg.car; if (car) setState('listening'); // modo carro: el letrero dice como llamarlo
      srvStates = !!msg.states; // desde aquí el estado lo manda el servidor
      if (car && msg.owner && !msg.byName) sendLocation(); // en el carro el permiso se pide al abrir, no a mitad de una pregunta; si el navegador no la da, el servidor usa la del Tesla
      ownerLive = !!msg.owner;
      $('owner').hidden = !msg.owner; // aviso visible de que esta sesion tiene las herramientas privadas
      if (msg.page) showBrand(msg.page);
      else if (NEGOCIO) showBrand({ business: NEGOCIO.nombre, color: NEGOCIO.color, questions: NEGOCIO.preguntas, own: true });
      if (msg.tts === 'browser') { browserVoice.configure(msg.voice, msg.rate); player = browserVoice; } else player = serverPlayer;
      for (const b of prebuffer.splice(0)) socket.sendAudio(b);
      break;
    case 'error':
      closeReason = ERRORS[msg.reason] ?? 'Ocurrió un problema. Háblame para reintentar.';
      if (chat.shown && msg.reason !== 'suspension') chat.note(closeReason);
      if (msg.reason === 'codigo') { $('code').hidden = false; armed = false; }
      if (msg.reason === 'ocupado') retryAt = performance.now() + 15000;
      if (msg.reason === 'sin_escucha') retryAt = performance.now() + 60000; // no se reabre con cada ruido: el mensaje se queda a la vista
      if (msg.reason === 'suspension') { closeReason = ''; dormant = true; }
      if (String(msg.reason).startsWith('demo_')) armed = false; // en el enlace de una demo no se vuelve a abrir solo con la voz: hace falta un toque // sigue suspendido, ya sin oir: solo despierta con un toque
      break;
    case 'user_partial':
      if (state !== 'speaking') { setSub('sub-user', msg.text); }
      lastTalk = performance.now();
      duckUntil = performance.now() + 2500; // la persona esta hablando: la musica baja un momento
      break;
    case 'reply': // lo que dijo el avatar, entero (solo llega en modo dueño): va al chat escrito
      chat.avatar(msg.text); break;
    case 'chat_note': // aviso del servidor para el chat escrito (por ejemplo, el tope de mensajes de un visitante)
      chat.note(String(msg.text ?? '').slice(0, 300)); break;
    case 'deaf': // la escucha no está disponible: la conversación sigue abierta para escribir
      $('mic').hidden = true; chat.show(true); chat.note('En este momento no puedo oírte (el servicio de escucha no está disponible). Escríbeme aquí y te respondo.'); break;
    case 'user_final':
      macQuiet = performance.now();
      chat.user(msg.text); setSub('sub-user', msg.text.length > 160 ? `${msg.text.slice(0, 160).trimEnd()}…` : msg.text); setSub('sub-avatar', ''); hideCard(); setState('thinking'); break;
    case 'speech_start':
      stopSpeech(); speechId = msg.id; subShown = 0; player.begin(msg.sampleRate); backdrop.show(restScene()); break;
    case 'audio':
      if (msg.id !== speechId) break;
      if (msg.align) { lips.add(msg.align.chars, msg.align.starts, msg.align.ends); for (let i = 0; i < msg.align.chars.length; i++) subChars.push({ c: msg.align.chars[i], t: msg.align.starts[i] }); }
      if (srvStates) { if (browsId !== speechId) { browsId = speechId; avatar.raiseBrows(); } }
      else if (state !== 'speaking') { setState('speaking'); avatar.raiseBrows(); }
      player.push(base64ToBytes(msg.audio));
      break;
    case 'say': // frase para decir con la voz del navegador
      if (msg.id !== speechId) break;
      if (srvStates) { if (browsId !== speechId) { browsId = speechId; avatar.raiseBrows(); } }
      else if (state !== 'speaking') { setState('speaking'); avatar.raiseBrows(); }
      browserVoice.speak(msg.text, msg.lang);
      break;
    case 'speech_end':
      if (msg.id === speechId) player.end();
      break;
    case 'reaction': // gesto del avatar + emojis
      avatar.react(msg.name); emojiBurst($('fx'), msg.name); break;
    case 'scene':
      if (!activity && !work && panelScene()) break; // hay un panel en pantalla: su fondo manda
      sceneHold = performance.now() + 6000; backdrop.show(msg.name); break; // fondo pedido por la respuesta: manda mientras se dice
    case 'card':
      showCard(msg); break;
    case 'demo': // demostracion en vivo: el avatar esta haciendo de asistente de otro negocio
      $('demo').hidden = !msg.on; $('demo').textContent = msg.on ? `Demostración: asistente de ${msg.title}` : ''; demoDoc.demo(msg); break;
    case 'demo_doc': // lectura del documento del negocio (subido aqui o desde el celular)
      demoDoc.update(msg); break;
    case 'know_upload': // modo dueño: boton y QR para subir un documento del que el avatar va a aprender
      hideCard(); demoDoc.knowledge(msg);
      // Un documento que Javier soltó sobre el avatar flotante: se sube solo con la clave que acaba de llegar.
      if (dropDoc && !msg.kind && Date.now() - dropDoc.at < 90_000) {
        const f = dropDoc.file; dropDoc = null; mini.notice(`Leyendo ${f.name}…`, 30);
        fetch(new URL(`api/conocimiento/documento?t=${encodeURIComponent(msg.token)}&autoriza=1`, location.href), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f })
          .then(async (r) => { if (!r.ok) mini.notice((await r.json().catch(() => ({}))).message || `No pude recibir ${f.name}.`); }).catch(() => mini.notice(`No pude subir ${f.name}. Revisa la conexión.`));
      }
      break;
    case 'know_doc':
      demoDoc.update(msg); break;
    case 'gallery': // fotos o bocetos al lado del avatar
      showGallery(msg); break;
    case 'music': // musica de fondo
      onMusic(msg); break;
    case 'tesla': // estado del carro
      hideCard(); if (gallery) hideGallery(); news.hide(); markets.hide(); dataPanel.hide(); tesla.show(msg); break;
    case 'news': // noticias de inteligencia artificial
      hideCard(); if (gallery) hideGallery(); tesla.hide(); markets.hide(); dataPanel.hide(); news.show(msg);
      newsScene = news.active && typeof msg.scene === 'string' ? msg.scene : null; if (state !== 'speaking' || newsScene) backdrop.show(restScene()); break;
    case 'markets': // mercados de prediccion
      showMarkets(msg); break;
    case 'mini': // el avatar flota sin ventana: el panel que acaba de llegar, resumido en una tarjeta al lado de la cabeza
      mini.show(msg.tiles, msg.seconds);
      break;
    case 'mac': // el servidor pide hacer algo en este Mac: lo decide y lo hace la app; aquí solo se pasa el recado
      if (msg.accion === 'pantalla') mini.notice(msg.zona ? 'Marca con el ratón la parte que quieres que vea…' : 'Mirando tu pantalla…', msg.zona ? 20 : 8); // que se note cada vez que se toma una captura
      if (mac) mac.run(msg).then((r) => socket?.send({ type: 'mac_result', id: msg.id, ok: r?.ok === true, text: String(r?.text ?? '').slice(0, 9000), ...(msg.accion === 'pantalla' && typeof r?.image === 'string' ? { image: r.image } : {}) }));
      else socket?.send({ type: 'mac_result', id: msg.id, ok: false, text: 'esta página no está dentro de la app de Mac' });
      break;
    case 'look': // el avatar va a mirar porque la persona se lo pidio: una foto de la camara, o el aviso de que esta apagada
      look.take(); break;
    case 'locate': // el servidor necesita la ubicacion (trayecto o cargadores): el navegador pide permiso una vez
      sendLocation(); break;
    case 'panel': // dolar y Bitcoin, servicios, consumo
      if (msg.kind === 'trabajo') void loadFocus(); // empezó o terminó una sesión: el reloj de arriba se pone al día
      hideCard(); if (gallery) hideGallery(); tesla.hide(); news.hide(); markets.hide(); dataPanel.show(msg); break;
    case 'spotify_token': { // respuesta al token pedido por el reproductor de Spotify
      const w = tokenWaiters; tokenWaiters = [];
      for (const x of w) msg.token ? x.resolve(msg.token) : x.reject(new Error(msg.error || 'sin token'));
      break; }
    case 'work': // progreso del taller de programacion
      setWork(msg); break;
    case 'paint': // se esta generando una imagen: el avatar pintando en la franja
      workStrip.paint(msg); break;
    case 'suspend': // entra o sale del modo suspension
      setSuspended(msg.on, msg.notice); break;
    case 'state': // VOZ_ESTADOS: el servidor es el único que cambia el estado; llega con su hora y su motivo
      if (srvStates && SERVER_STATE[msg.state]) { setState(SERVER_STATE[msg.state], true); $('status').title = typeof msg.why === 'string' ? msg.why : ''; }
      break;
    case 'interrupt': { // el usuario hablo encima: se corta el audio y la boca vuelve a reposo
      // VOZ_INTERRUPCION: el servidor quiere saber hasta qué segundo sonó (para guardar solo lo oído) y cuánto tardó el corte.
      const t = msg.id !== undefined && msg.id === speechId && player === serverPlayer ? player.time() : undefined; // la voz del navegador no tiene reloj: el servidor estima
      stopSpeech(); if (msg.id !== undefined) socket?.send({ type: 'heard', id: msg.id, ...(typeof t === 'number' && t >= 0 ? { t: Math.round(t * 100) / 100 } : {}) }); setSub('sub-avatar', ''); backdrop.show(restScene()); setState(restState()); break;
    }
  }
}

/** Fin de la conversacion: vuelve al modo espera (o a la tarjeta inicial si aun no hay microfono). */
function shutdown(message, keepPanels = false) {
  // App de Mac sin «escuchar siempre mi nombre»: al cerrarse la conversación no queda oyendo ni se reabre sola con la voz.
  // Se suelta el micrófono (se apaga el punto naranja de macOS); para volver hay que llamarlo con la tecla o tocarlo.
  // En el carro el micrófono sigue abierto, pero solo hacia el oído de la página: no hay conversación ni sale audio.
  if (carEar?.on && !dormant) armed = false;
  else if (shortMode() && !dormant) { armed = false; try { mic?.stop(); } catch { /* ya estaba suelto */ } mic = null; }
  ear?.resume(); carEar?.resume(); // el navegador vuelve a oír el nombre
  tellApp({ tipo: 'conversacion', viva: false }); // la app vuelve a oír el nombre por su cuenta
  live = false; srvStates = false; ownerLive = false; connecting = false; prebuffer.length = 0; loud = 0; call.show(false);
  retryAt = Math.max(retryAt, performance.now() + 2500);
  suspended = false; awayNotice = ''; $('away').hidden = true;
  // Cierre corto tras un llamado por nombre: lo que quedó en pantalla (noticias, un panel) se queda para leerlo.
  setWork(null); workStrip.hide(); music.stop(); stopSpeech();
  const keep = keepPanels || keepHold;
  if (!keep) { tesla.hide(); news.hide(); markets.hide(); dataPanel.hide(); hideCard(); hideGallery(); }
  setState(dormant ? 'away' : 'idle'); if (!dormant) { setActivity(null); if (!keep) backdrop.show(null); }
  setSub('sub-user', ''); setSub('sub-avatar', '');
  $('mic').hidden = true; $('owner').hidden = true; $('demo').hidden = true; $('gate').hidden = false;
  const called = !dormant && (!!ear?.on || !!carEar?.on || !!window.__javiNombre); // esperando que lo llamen por su nombre
  $('gate').classList.toggle('standby', armed || called);
  $('gate-text').textContent = dormant ? 'Estoy suspendido. Toca la pantalla para despertarme.' : called && !armed ? 'Di «Javi…» y lo que necesitas' : armed ? (message || STANDBY_TEXT) : DEMO_PAGE || NEGOCIO ? 'Toca para hablar con el asistente. El navegador te pedirá permiso para usar el micrófono.' : GATE_TEXT;
  $('gate-error').textContent = armed ? '' : (message || '');
  if (armed && message && !dormant) setTimeout(() => { if (!live && !connecting && !dormant) $('gate-text').textContent = STANDBY_TEXT; }, 6000);
}

// Chat escrito (modo dueño): escribirle al avatar en vez de hablarle. Enviar es un gesto del usuario, así que habilita
// el audio de la respuesta sin pedir el micrófono; si no hay conversación abierta, la abre y manda el texto al quedar lista.
let pendingText = '', pendingFiles = [], voiceMuted = false;
const chat = createChat($('chat'), {
  onSend: async (text, files = []) => {
    try { audioCtx ??= new (window.AudioContext || window.webkitAudioContext)(); await Promise.race([audioCtx.resume(), new Promise((r) => setTimeout(r, 400))]); serverPlayer ??= new SpeechPlayer(audioCtx); player ??= serverPlayer; serverPlayer.setMuted(voiceMuted); } catch { /* sin audio igual se lee la respuesta */ }
    if (live) { socket.send({ type: 'text', text, files }); return; }
    pendingText = text; pendingFiles = files; dormant = false;
    if (!connecting) startSession();
  },
  onMute: (m) => { voiceMuted = m; serverPlayer?.setMuted(m); },
});
// La caja solo aparece en un dispositivo registrado del dueño (la cookie no se puede leer desde aquí: se pregunta al servidor).
// Accesos directos de la app instalada (manifest → shortcuts): ?abrir=chat deja el cursor en la caja; ?abrir=resumen pide el
// resumen del día. Solo valen en un dispositivo del dueño; para cualquier otro la página abre como siempre.
const OPEN = new URLSearchParams(location.search).get('abrir');
function openShortcut() {
  if (OPEN === 'chat') chat.focus();
  else if (OPEN === 'resumen') chat.submit('Dame el resumen del día.');
  if (OPEN) try { history.replaceState(null, '', location.pathname); } catch { /* da igual */ } // recargar no lo repite
}
// App instalada: modo compacto con la ventana pequeña, y avisos del Mac (notificación e insignia del Dock) para el dueño.
const QS = new URLSearchParams(location.search);
createCompact({ force: QS.get('compacto') === '1', floating: QS.get('flotante') === '1' });
// Dentro de la app de Mac: acciones en el computador (la app decide cuáles; ver mac.js).
const mac = createMac();
// Avatar flotante: tarjeta al lado de la cabeza y avisos. La app llama `__javiAviso` cuando llega un aviso del dueño:
// se muestra en una burbuja y, si hay conversación abierta en modo dueño, el avatar lo cuenta ('dicho').
const mini = createMini();
let ownerLive = false;
if (QS.get('miniprueba') === '1' || window.__errs) window.__miniPrueba = () => mini.show([{ title: 'Tesla · Ejemplo', big: '72', unit: '%', ring: 72, tone: 'ok', lines: ['Autonomía 310 km', 'Con seguro · todo cerrado', 'Dato de hace 12 min'] }], 20); // solo dibuja un ejemplo, para probar la tarjeta
// Soltar archivos sobre el avatar flotante (solo dueño). Texto y código → adjuntos del chat (leer, buscar, pasar al
// taller). PDF, imagen o Word → el lector de documentos de conocimiento (lo lee, cuenta de qué trata y pregunta si lo guarda).
const DROP_TEXT = /\.(md|markdown|txt|js|mjs|cjs|ts|jsx|tsx|css|scss|json|html?|csv|tsv|ya?ml|xml|svg|py|sql|toml|ini)$/i, DROP_DOC = /\.(pdf|jpe?g|png|webp|docx)$/i;
let dropDoc = null;
const floating = () => document.documentElement.classList.contains('flotante');
async function dropped(list) {
  const files = [...list].slice(0, 6); if (!files.length) return;
  if (!chat.shown) { mini.notice('Para recibir archivos, registra este Mac en Ir → Panel del dueño.'); return; }
  const texts = files.filter((f) => DROP_TEXT.test(f.name) || (f.type || '').startsWith('text/')), docs = files.filter((f) => !texts.includes(f) && DROP_DOC.test(f.name));
  if (texts.length) {
    mini.notice(`Recibiendo ${texts.length === 1 ? texts[0].name : `${texts.length} archivos`}…`, 10);
    const out = await chat.attach(texts);
    if (out.errors.length) mini.notice(out.errors[0]);
    if (out.names.length) chat.submit(`Te acabo de soltar ${out.names.length === 1 ? 'este archivo' : 'estos archivos'} sobre el avatar: ${out.names.join(', ')}. Dime en una frase qué ${out.names.length === 1 ? 'es' : 'son'} y pregúntame qué hago: leerlo, resumirlo, buscar algo adentro o pasarlo al taller.`);
    return;
  }
  if (docs.length) {
    dropDoc = { file: docs[0], at: Date.now() }; mini.notice(`Recibiendo ${docs[0].name}…`, 30);
    chat.submit(`Te acabo de soltar el documento «${docs[0].name.replace(/[«»]/g, '').slice(0, 80)}» sobre el avatar. Recíbelo ya con subir_documento (el archivo se sube solo: no me pidas subirlo ni menciones el botón o el código QR); cuando lo hayas leído dime de qué trata y pregúntame si lo guardo en tu conocimiento (público o privado) o lo descarto.`);
    return;
  }
  mini.notice('Ese tipo de archivo no lo puedo recibir: texto, código, PDF, imagen o Word.');
}
addEventListener('dragover', (e) => { if (!floating() || !e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; document.documentElement.classList.add('soltar'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.documentElement.classList.remove('soltar'); });
addEventListener('drop', (e) => { if (!floating()) return; e.preventDefault(); document.documentElement.classList.remove('soltar'); if (e.dataTransfer?.files?.length) void dropped(e.dataTransfer.files); });
if (QS.get('miniprueba') === '1' || window.__errs) window.__soltarPrueba = (name, body, type = 'text/plain') => dropped([new File([body], name, { type })]); // para probar sin arrastrar

window.__javiAviso = (a) => {
  const id = Number(a?.id), title = String(a?.titulo ?? '').trim(); if (!title) return '';
  mini.notice(title, 12, true); avatar.react('sorpresa');
  if (live && ownerLive && Number.isInteger(id) && id > 0) { socket?.send({ type: 'notice_tell', ids: [id] }); return 'dicho'; }
  return 'mostrado';
};
const INSTALLED = matchMedia('(display-mode: standalone)').matches || QS.get('avisos') === '1';
function deskNotices() {
  if (!INSTALLED) return;
  const desk = createDeskNotices(); if (!desk.supported) return;
  desk.start();
  if (desk.askable) chat.action('Activar avisos', async (btn) => { const p = await desk.request(); btn.remove(); chat.note(p === 'granted' ? 'Listo: con la ventana atrás, los avisos te llegan como notificación del Mac.' : 'Los avisos quedaron sin permiso. Se cambia en Ajustes del Sistema → Notificaciones.'); });
}
// «Llamarme por mi nombre» en el navegador (solo dispositivos del dueño; en la app de Mac lo hace la propia app): el
// navegador reconoce «Javi…» dentro del equipo, sin gastar escucha, y la orden entra como texto. Se recuerda en este
// navegador; tras recargar hace falta un toque en la página (el navegador lo exige para el micrófono y el sonido).
// Reloj de la sesión de trabajo (solo dispositivos del dueño): una píldora que sigue a la vista aunque la conversación se
// cierre. El reloj lo lleva el servidor; la página lo pregunta al cargar, cada minuto y cuando llega su panel.
let focusEnd = 0, focusTitle = '';
function paintFocus() {
  const box = $('focus'); if (!focusEnd) { box.hidden = true; return; }
  const s = Math.round((focusEnd - Date.now()) / 1000), name = focusTitle.length > 34 ? `${focusTitle.slice(0, 33)}…` : focusTitle;
  box.hidden = false; box.classList.toggle('done', s <= 0);
  box.textContent = s > 0 ? `⏱ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · ${name}` : `⏱ Tiempo cumplido · ${name}`;
}
async function loadFocus() {
  try {
    const r = await fetch(new URL('owner/trabajo', location.href), { cache: 'no-store', credentials: 'same-origin' }); if (!r.ok) return;
    const a = (await r.json())?.active, end = a ? Date.parse(a.endsAt) : 0;
    focusEnd = Number.isFinite(end) ? end : 0; focusTitle = a ? String(a.title || 'Trabajo') : ''; paintFocus();
  } catch { /* sin red: se reintenta */ }
}
function watchFocus() { void loadFocus(); setInterval(paintFocus, 1000); setInterval(() => void loadFocus(), 60_000); }

// App de Mac: terminó una reunión de la que tomó nota. La app trae la transcripción (hecha dentro del Mac) y la página la
// entrega al servidor con la sesión del dueño, para que redacte el acta. La página no guarda el texto.
window.__javiReunion = async (p) => {
  try {
    const r = await fetch(new URL('owner/reunion', location.href), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ titulo: String(p?.titulo ?? ''), minutos: Number(p?.minutos) || 1, texto: String(p?.texto ?? '') }) });
    if (r.ok) { mini.notice('Redactando el acta de la reunión…', 12); return 'ok'; }
    return r.status === 400 ? 'corta' : `error ${r.status}`;
  } catch { return 'sin red'; }
};

async function webEar() {
  if (window.__javiMac || !window.isSecureContext) return;
  const e = createWebEar({ onCall: (orden) => { void window.__javiLlamado(orden); }, onChange: (on, why) => { paint(); if (!on && why) chat.note(why === 'not-allowed' ? 'Sin permiso de micrófono no puedo oír mi nombre.' : 'Este navegador dejó de reconocer en el equipo: el llamado por nombre quedó apagado.'); } });
  if (!(await e.check())) return; // este navegador no reconoce español en el equipo: no se ofrece (nunca se usa su servicio en línea)
  const saved = () => { try { return localStorage.getItem('oido') === '1'; } catch { return false; } };
  const save = (v) => { try { if (v) localStorage.setItem('oido', '1'); else localStorage.removeItem('oido'); } catch { /* sin almacenamiento */ } };
  let btn;
  function paint() {
    if (btn) { btn.textContent = e.on ? 'Por nombre: sí' : 'Llamarme por mi nombre'; btn.setAttribute('aria-pressed', String(e.on)); }
    if (live || connecting || dormant || armed) return; // el letrero de espera solo cambia con la conversación cerrada
    $('gate').classList.toggle('standby', e.on);
    $('gate-text').textContent = e.on ? 'Di «Javi…» y lo que necesitas' : GATE_TEXT;
  }
  ear = e;
  btn = chat.action('Llamarme por mi nombre', () => { if (e.on) { e.stop(); save(false); } else { e.start(); save(true); if (live) e.pause(); chat.note('Listo: di «Javi…» y lo que necesitas. El nombre lo reconoce este navegador, sin gastar escucha.'); } });
  if (saved()) addEventListener('pointerdown', () => { if (!e.on) { e.start(); if (live) e.pause(); } }, { once: true, capture: true });
}
if (!CAR && !DEMO_PAGE && !NEGOCIO) fetch(new URL('owner/devices', location.href), { cache: 'no-store', credentials: 'same-origin' }).then((r) => { if (r.ok) { ownerDevice = true; chat.show(true); openShortcut(); deskNotices(); void webEar(); watchFocus(); } }).catch(() => undefined).finally(() => ownerKnown.done());
// En modo carro no hay chat a la vista, pero sí hace falta saber si es un dispositivo del dueño: solo entonces la orden que
// oyó el oído del carro entra como texto.
else if (CAR) fetch(new URL('owner/devices', location.href), { cache: 'no-store', credentials: 'same-origin' }).then((r) => { carOwner = r.ok; }).catch(() => undefined).finally(() => ownerKnown.done());
else ownerKnown.done();

function startSession() {
  if (live || connecting) return;
  connecting = true; closeReason = '';
  socket?.close();
  socket = connect($('code').value, visitorId(), { onMessage, onClose: ({ wasReady }) => shutdown(closeReason || (wasReady ? '' : 'No pude conectar. Intenta de nuevo.')) }, { ...(DEMO_PAGE ? { demoPage: DEMO_PAGE } : CAR ? { car: true, ...(wasCalled ? { called: true } : {}) } : {}), ...(diag ? { diag: true } : {}), ...(mac?.caps ? { mac: mac.caps } : {}), ...(window.__javiMac ? { mini: true } : {}) });
  void mac?.refresh(); // para la próxima conversación, por si cambiaron los atajos permitidos
}

/** Franja de marca del enlace de una demo: nombre del negocio, aviso de que es una demo con IA, preguntas sugeridas y contacto. */
function showBrand(page) {
  const box = $('brand'); if (!box) return;
  box.replaceChildren();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  if (/^#[0-9a-f]{6}$/i.test(page.color || '')) document.documentElement.style.setProperty('--brand', page.color);
  const head = el('div', 'brand-head'); head.append(el('strong', '', page.business || 'Asistente'), el('small', '', page.own ? 'Asistente con inteligencia artificial' : `Asistente con IA · demostración hecha por Javier · charlas de hasta ${page.minutes || 5} min`));
  box.append(head);
  if (Array.isArray(page.questions) && page.questions.length) {
    const tips = el('div', 'brand-tips'); tips.append(el('span', 'brand-try', 'Prueba preguntar:'));
    for (const q of page.questions.slice(0, 3)) tips.append(el('span', 'brand-q', `«${q}»`));
    box.append(tips);
  }
  if (/^https:\/\//.test(page.contact || '')) { const a = el('a', 'brand-cta', '¿Quieres uno así? Habla con Javier'); a.href = page.contact; a.target = '_blank'; a.rel = 'noopener'; box.append(a); }
  box.hidden = false;
}
/**
 * Bienvenida para quien llega por primera vez al avatar de Javier (2026-12-30): quién es, qué puede hacer, que es una IA,
 * por dónde escribirle a Javier si no quiere hablar, y la política de privacidad. No en modo negocio, demos, carro ni en
 * la app de Mac (ahí la entrada es otra). Se oculta sola cuando la puerta pasa a «en espera».
 */
const WELCOME = !NEGOCIO && !DEMO_PAGE && !CAR && !window.__javiMac && !document.documentElement.classList.contains('flotante');
const GATE_TEXT = WELCOME ? 'Toca el botón y háblame: el navegador te pedirá permiso para usar el micrófono.' : 'Toca para empezar a conversar. El navegador te pedirá permiso para usar el micrófono.';
if (WELCOME) {
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  document.body.classList.add('welcome');
  $('gate').querySelector('h1').textContent = 'Hola, soy Javi';
  $('gate-lead').textContent = 'La versión con inteligencia artificial de Javier Hermosilla. Te cuento cómo un asistente como yo puede atender a tus clientes por WhatsApp o por voz, y te lo muestro con tu propio negocio.';
  $('gate-lead').hidden = false; $('gate-text').textContent = GATE_TEXT; $('btn-start').textContent = 'Hablar con Javi';
  const more = $('gate-more'), ideas = mk('ul', 'gate-ideas');
  more.append(mk('p', 'gate-sub', 'Puedes preguntarme:'));
  for (const q of ['¿Qué puedes hacer por mi negocio?', 'Muéstrame cómo atenderías a mis clientes', '¿Qué hace Javier?']) ideas.append(mk('li', '', `«${q}»`));
  more.append(ideas);
  // Sin micrófono: la persona puede escribirle al avatar aquí mismo (la conversación se abre al enviar el primer mensaje).
  if (MODO?.chat) { const b = mk('button', 'gate-write', 'Prefiero escribir'); b.type = 'button'; b.addEventListener('click', () => { $('gate').hidden = true; if (!ownerDevice) chat.plain(); chat.show(true); chat.focus(); chat.note('Escríbeme aquí y te respondo. Si quieres oírme, sube el volumen.'); }); more.prepend(b); }
  if (/^https:\/\//.test(MODO?.contacto || '')) { const a = mk('a', 'gate-wa', 'Prefiero escribirle a Javier'); a.href = MODO.contacto; a.target = '_blank'; a.rel = 'noopener'; more.append(a); }
  const legal = mk('p', 'gate-legal', 'Soy una inteligencia artificial y puedo equivocarme. ');
  if (/^https:\/\//.test(MODO?.privacidad || '')) { legal.append('Al conversar aceptas la '); const a = mk('a', '', 'política de privacidad'); a.href = MODO.privacidad; a.target = '_blank'; a.rel = 'noopener'; legal.append(a, '.'); }
  more.append(legal); more.hidden = false;
}
if (NEGOCIO && !DEMO_PAGE) { // el servicio entero es el asistente de un negocio
  document.body.classList.add('demo-page');
  document.title = `Asistente de ${NEGOCIO.nombre}`;
  if (/^#[0-9a-f]{6}$/i.test(NEGOCIO.color || '')) document.documentElement.style.setProperty('--brand', NEGOCIO.color);
  $('gate').querySelector('h1').textContent = NEGOCIO.nombre;
  $('btn-start').textContent = 'Hablar con el asistente';
  $('gate-text').textContent = 'Toca para hablar con el asistente. El navegador te pedirá permiso para usar el micrófono.';
}
if (DEMO_PAGE) {
  document.body.classList.add('demo-page');
  $('gate').querySelector('h1').textContent = document.title;
  $('btn-start').textContent = 'Hablar con el asistente';
  $('gate-text').textContent = 'Toca para hablar con el asistente. El navegador te pedirá permiso para usar el micrófono.';
  const pic = document.querySelector('meta[name="minijavi-demo-image"]')?.getAttribute('content') || '';
  if (/^\/imagenes\/[A-Za-z0-9._-]+$/.test(pic)) { const img = document.createElement('img'); img.className = 'gate-hero'; img.src = pic; img.alt = ''; $('gate-form').prepend(img); }
  // Sin imagen (los generadores fallaron) pero con portada hecha por Claude Code: se muestra aislada, sin permisos.
  const cover = document.querySelector('meta[name="minijavi-demo-portada"]')?.getAttribute('content') || '';
  // Catálogo de avatares: quien abre la demo elige la cara de su asistente; se guarda solo en esta demo.
  const ids = (document.querySelector('meta[name="minijavi-demo-avatars"]')?.getAttribute('content') || '').split(',').filter((x) => /^[a-z]{3,12}$/.test(x));
  if (ids.length) {
    const box = document.createElement('div'); box.className = 'avatar-pick';
    const label = document.createElement('p'); label.textContent = 'Elige el avatar de tu asistente:'; box.append(label);
    const row = document.createElement('div'); row.className = 'avatar-row'; box.append(row);
    for (const id of ids) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'avatar-opt'; b.title = id[0].toUpperCase() + id.slice(1); b.setAttribute('aria-pressed', String(id === DEMO_AVATAR));
      const img = document.createElement('img'); img.src = `./img/avatares/${id}.jpg`; img.alt = b.title; img.loading = 'lazy'; b.append(img);
      b.addEventListener('click', async () => {
        if (id === DEMO_AVATAR || row.dataset.busy) return;
        row.dataset.busy = '1'; b.classList.add('loading');
        const r = await fetch(new URL(`/demo/${encodeURIComponent(DEMO_PAGE)}/avatar`, location.href), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ avatar: id }) }).then((x) => x.json().catch(() => ({ ok: false }))).catch(() => ({ ok: false }));
        if (r.ok) return location.reload(); // el modelo se carga al abrir la página
        delete row.dataset.busy; b.classList.remove('loading'); label.textContent = r.message || 'No se pudo cambiar el avatar. Intenta de nuevo.';
      });
      row.append(b);
    }
    $('gate-text').after(box);
    // Avatar con la foto del cliente (de pago): solo se ofrece si el servidor dice que se puede en esta demo.
    fetch(new URL(`/demo/avatar-propio/info?d=${encodeURIComponent(DEMO_PAGE)}`, location.href), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((info) => {
      if (!info || !info.available) return;
      const a = document.createElement('a'); a.className = 'avatar-own'; a.href = `/avatar.html?d=${encodeURIComponent(DEMO_PAGE)}`;
      a.textContent = info.inProgress ? 'Ver cómo va mi avatar personalizado' : `¿Quieres un avatar personalizado con tu propia foto? (${info.price})`;
      box.append(a);
    }).catch(() => undefined);
  }
  if (!pic && /^\/p\/[a-z0-9-]+\/$/.test(cover)) { const f = document.createElement('iframe'); f.className = 'gate-hero'; f.src = cover; f.setAttribute('sandbox', ''); f.title = 'Portada'; f.loading = 'lazy'; $('gate-form').prepend(f); }
}

// Barra de la videollamada. Colgar cierra la conversacion y exige un toque para volver (no reabre con la voz).
let micMuted = false;
const call = createCall($('call'), $('self'), {
  hang() { armed = false; closeReason = ''; keepHold = false; socket?.close(); shutdown(''); },
  look() { socket?.send({ type: 'look_now' }); },
  mute(on) { micMuted = on; $('mic').classList.toggle('muted', on); $('mic').lastChild.textContent = on ? 'Micrófono en silencio' : 'Micrófono activo'; },
});
const look = createLook(call, $('self'), (m) => socket?.send(m));

function onMicChunk(buffer) {
  if (micMuted) return; // en silencio: no sale nada del microfono
  if (live) {
    const now = performance.now();
    if (state === 'speaking' || state === 'thinking' || state === 'working') lastTalk = now;
    if (shortMode()) {
      if (state !== 'listening' || suspended || work || music.active || !mini.quiet) macQuiet = now; // hablando, pensando, con encargo, música o una tarjeta en pantalla: no se cierra
      else if (now - macQuiet > quietMs()) { armed = false; closeReason = ''; keepHold = true; socket?.close(); shutdown('', true); return; }
    }
    let out = 0;
    if (!gate) { socket.sendAudio(buffer); out = 1; } else for (const b of gate.push(buffer, ecoMode(now))) { socket.sendAudio(b); out++; }
    diag?.chunk(buffer, out > 0);
    return;
  }
  diag?.chunk(buffer, false);
  if (carEar?.on && !connecting && !dormant) { carEar.feed(buffer); return; } // en el carro, esperando el nombre: el audio se queda en la página
  if (!armed || dormant) return; // suspendido sin sesion: no se oye nada; solo despierta con un toque
  prebuffer.push(buffer); if (prebuffer.length > 50) prebuffer.shift(); // ~2 s
  if (connecting || performance.now() < retryAt) { loud = 0; return; }
  // Deteccion simple de voz por volumen: ~0,25 s seguidos por encima del umbral.
  const pcm = new Int16Array(buffer); let sum = 0;
  for (let i = 0; i < pcm.length; i += 4) sum += pcm[i] * pcm[i];
  const rms = Math.sqrt(sum / (pcm.length / 4)) / 32768;
  loud = rms > 0.03 ? loud + 1 : Math.max(0, loud - 1);
  if (loud >= 6) { loud = 0; startSession(); }
}

// App de Mac: el Mac oyó «Javi…» por sí solo (reconocimiento en el dispositivo) y pasa lo que vino después, ya en texto.
// Con dispositivo del dueño, esa orden entra como si Javier la hubiera escrito (no gasta escucha); luego el micrófono
// queda abierto unos segundos para seguir. Sin modo dueño solo se abre la conversación.
window.__javiLlamado = async (orden) => {
  await Promise.race([ownerKnown.wait, new Promise((r) => setTimeout(r, 3000))]); // recién cargada, aún no se sabe si es un dispositivo del dueño
  const t = String(orden ?? '').replace(/\s+/g, ' ').trim().slice(0, 300), typed = !!t && (chat.shown || carOwner);
  if (live) { if (typed) socket?.send({ type: 'text', text: t, files: [] }); return 'viva'; }
  if (connecting) return 'abriendo';
  if (typed) { pendingText = t; pendingFiles = []; }
  calledNow = true; // lo llamaron por su nombre: la conversación se abre ya (y en el carro, con la ventana para seguir)
  await begin();
  return typed ? 'enviado' : 'abierta';
};

async function begin() {
  $('gate-error').textContent = '';
  try {
    // El gesto del usuario habilita el audio y el microfono del navegador.
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    await audioCtx.resume();
    serverPlayer ??= new SpeechPlayer(audioCtx); player ??= serverPlayer; serverPlayer.setMuted(voiceMuted);
    if (!mic) { mic = await startMic(audioCtx, onMicChunk); diag?.mic(audioCtx.sampleRate, mic.settings); }
    // Modo carro: tras el primer toque se prepara el oído de la página. Si queda listo, no se abre conversación: se espera
    // a que digan «Javi…». Si no carga (sin red, navegador sin soporte), el modo carro sigue como siempre.
    const fromCall = calledNow; calledNow = false;
    if (CAR && !fromCall && !carEar?.on && !carEarTried) {
      carEarTried = true; $('gate-text').textContent = 'Preparando el oído del carro…';
      const e = createCarEar({ onCall: (orden) => { void window.__javiLlamado(orden); } });
      if (await e.load()) carEar = e;
    }
    if (CAR && !fromCall && carEar?.on) { dormant = false; shutdown(''); return; } // queda esperando el nombre, sin conversación
    armed = !carEar?.on; retryAt = 0; dormant = false; wasCalled = fromCall;
    startSession();
  } catch (e) {
    armed = false;
    shutdown(e?.name === 'NotAllowedError' ? 'Necesito permiso para usar el micrófono.' : 'No pude activar el micrófono.');
  }
}
$('gate-form').addEventListener('submit', (ev) => { ev.preventDefault(); begin(); });
$('gate').addEventListener('click', (ev) => { if ($('gate').classList.contains('standby') && ev.target.id !== 'code') begin(); });

// Bucle de animacion: la boca sigue el tiempo real del audio.
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const playing = !!player && player.active;
  if (wasPlaying !== playing) { wasPlaying = playing; socket?.send({ type: 'playback', playing }); if (srvStates && live && !playing) { lips.reset(); sceneHold = now + 2500; } } // el servidor sabe cuando termina de sonar
  const talking = srvStates && live ? playing : state === 'speaking'; // con la máquina del servidor la boca sigue al audio, no al estado (puede sonar una frase mientras trabaja)
  if (!(srvStates && live) && state === 'speaking' && !playing) { lips.reset(); setState(restState()); if (state === 'away') setSub('sub-avatar', ''); sceneHold = now + 2500; } // el fondo que pidio la respuesta se queda un momento antes de volver al de reposo
  // En reposo, el fondo sigue a lo que haya en pantalla: aparece con el panel y se va cuando este se cierra (solo o a mano).
  // Con un panel en pantalla, su fondo sale DE UNA VEZ, aunque el avatar este hablando (antes salia primero el fondo que
  // pedia la respuesta, como la red neuronal, y el del panel llegaba al terminar de hablar).
  const forced = !activity && !work ? panelScene() : null;
  if (!forced && hadPanelScene) sceneHold = 0; // el panel se cerro: su fondo se va ya, sin esperar
  hadPanelScene = !!forced;
  if (forced) { if (backdrop.current !== forced) backdrop.show(forced); }
  else if ((state === 'listening' || state === 'idle' || state === 'away') && now > sceneHold) { const want = restScene(); if (backdrop.current !== want) backdrop.show(want); }
  const t = playing ? player.time() : -1;
  const w = lips.update(talking ? t : -1, dt);
  for (const v of VISEMES) avatar.setMorph(v, Math.max(w[v], avatar.exprMouth[v] || 0));
  if (talking && subChars.length) { // subtitulos que avanzan con la voz
    let n = subShown;
    while (n < subChars.length && subChars[n].t <= t + 0.25) n++;
    if (n !== subShown) { subShown = n; setSub('sub-avatar', subChars.slice(0, n).map((x) => x.c).join('')); }
  }
  if (music.active) music.duck(playing || state === 'speaking' || state === 'thinking' || state === 'working' || now < duckUntil);
  runActivities(now);
  avatar.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// Suspendido con la sesion abierta: un toque en cualquier parte lo despierta.
window.addEventListener('pointerdown', () => { if (live && suspended) socket?.send({ type: 'wake' }); });
// Con imagenes en pantalla el avatar esta pequeño en la esquina: tocarlo las quita y lo devuelve a su tamaño.
$('stage').addEventListener('click', () => { if (gallery) { hideGallery(); socket?.send({ type: 'gallery', hide: true }); } });
window.__avatarDebug = {
  react: (n) => { avatar.react(n); emojiBurst($('fx'), n); }, scene: (n) => backdrop.show(n), card: showCard, know: (m) => demoDoc.knowledge(m), knowDoc: (m) => demoDoc.update(m), gallery: showGallery, work: setWork, paint: (m) => workStrip.paint(m), music: onMusic, tesla: (d) => tesla.show(d), news: (d) => news.show(d), markets: showMarkets, panel: (d) => dataPanel.show(d), message: onMessage,
  pose: (s) => avatar.setState(s), // ver el gesto de un estado (working, paused, error…) sin conversación
  standby: () => { armed = true; shutdown(''); }, suspend: setSuspended, activity: (n) => { setActivity(n); actUntil = performance.now() + 600000; },
  get weights() { return { ...lips.weights }; }, get state() { return state; }, get time() { return player ? player.time() : -1; }, morphNames: avatar.morphNames, missing,
};
