// Cara 2D del avatar para pantallas pequeñas sin 3D (el "Javi de bolsillo"). Las imágenes salen del modelo 3D con
// `npm run cara2d`: una cara base y tres capas de recortes (cejas, ojos, boca) que se dibujan encima.
// Este archivo tiene dos partes separadas a propósito, porque la segunda se va a reescribir tal cual en el programa
// de la placa: (1) dibujar los recortes y (2) decidir QUÉ recorte toca en cada momento.

/** Carga `cara.json` y sus imágenes. */
export async function loadFace(dir) {
  const base = new URL(dir.endsWith('/') ? dir : `${dir}/`, location.href);
  const manifest = await fetch(new URL('cara.json', base), { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('falta cara.json: corre «npm run cara2d»'); return r.json(); });
  const image = (file) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error(`no cargó ${file}`)); i.src = new URL(file, base).href; });
  const layers = {};
  for (const [name, c] of Object.entries(manifest.capas)) layers[name] = { ...c, image: await image(c.archivo), index: Object.fromEntries(c.cuadros.map((f, i) => [f, i])) };
  return { side: manifest.lado, base: await image(manifest.base), layers };
}

/** Dibuja la cara en un canvas del tamaño de la pantalla. `frames`: { cejas, ojos, boca } con el nombre de cada cuadro. */
export function createFace(canvas, face) {
  canvas.width = canvas.height = face.side;
  const ctx = canvas.getContext('2d');
  // La cara se arma aparte y se pega entera: así moverla unos pixeles no deja rastros.
  const work = document.createElement('canvas'); work.width = work.height = face.side; const w = work.getContext('2d');
  let shown = '';
  return {
    draw(frames, dx = 0, dy = 0) {
      const key = Object.keys(face.layers).map((l) => frames[l] || '').join('|');
      if (key !== shown) {
        shown = key; w.clearRect(0, 0, face.side, face.side); w.drawImage(face.base, 0, 0);
        for (const [name, c] of Object.entries(face.layers)) {
          const i = c.index[frames[name]]; if (i === undefined || i === 0) continue; // el cuadro 0 es el de la cara base
          w.clearRect(c.x, c.y, c.w, c.h); w.drawImage(c.image, i * c.w, 0, c.w, c.h, c.x, c.y, c.w, c.h);
        }
      }
      ctx.clearRect(0, 0, face.side, face.side); ctx.drawImage(work, Math.round(dx), Math.round(dy));
    },
  };
}

const STRENGTH = { viseme_aa: 0.85, viseme_E: 0.7, viseme_I: 0.6, viseme_O: 0.75, viseme_U: 0.7, viseme_PP: 0.9, viseme_FF: 0.8, viseme_DD: 0.45 };
const SHORT = { viseme_aa: 'a', viseme_E: 'e', viseme_I: 'i', viseme_O: 'o', viseme_U: 'u', viseme_PP: 'p', viseme_FF: 'f', viseme_DD: 'd' };
const rnd = (a, b) => a + Math.random() * (b - a);

/** Cuadro de boca para los pesos del lip sync: el sonido que más pesa, a medio camino o completo; null = boca quieta. */
export function mouthFrame(weights) {
  let best = '', k = 0;
  for (const [v, s] of Object.entries(STRENGTH)) { const r = (weights[v] || 0) / s; if (r > k) { k = r; best = v; } }
  if (k < 0.22) return null;
  return `${SHORT[best]}${k > 0.62 ? 2 : 1}`;
}

// ---------- ánimo de reposo ----------
// Cuando nadie le habla, la cara no se queda igual: tiene un ánimo según la hora y lo que pasa, y cada tanto hace algo
// pequeño (un guiño, un bostezo…), como una mascota. Solo actúa en reposo; nunca toca la escucha, el habla ni la boca que
// dicta el servidor. Estas tres listas están IGUALES en placa/main/mind.c (la verificación las compara).
/** Ánimos, en orden de prioridad: gana el primero que se cumpla. */
export const MOODS = ['dormido', 'buscando', 'cansado', 'preocupado', 'atento', 'contento', 'sonoliento', 'despertando', 'tranquilo'];
/** Acciones al azar y cuánto dura cada una (segundos; ninguna pasa de 3). */
export const ACTIONS = { guino: 0.9, bostezo: 2.6, fijo: 2.5, tararear: 2.8, lados: 2.4 };
/** Qué acciones se permiten en cada ánimo (los que no están aquí, ninguna). */
export const ALLOWED = {
  cansado: ['bostezo', 'lados'],
  preocupado: ['guino', 'bostezo', 'fijo', 'lados'],
  contento: ['guino', 'bostezo', 'fijo', 'tararear', 'lados'],
  sonoliento: ['bostezo', 'lados'],
  despertando: ['guino', 'bostezo', 'fijo', 'tararear', 'lados'],
  tranquilo: ['guino', 'bostezo', 'fijo', 'tararear', 'lados'],
};
export const NAP_AFTER = 20; // de noche, segundos sin tocarla para quedarse dormido (el reloj de reposo sale a los 45)
export const ACT_EVERY = [20, 60]; // cada cuánto hace una acción al azar

/**
 * El ánimo de reposo. `c`: { hour (0-23 hora local; -1 = no se sabe), nowifi, tired (batería < 20 % sin cargar),
 * down (servicio caído), notice (aviso sin abrir), lead (interesado nuevo hace poco) }. `untouched`: segundos sin tocarla.
 */
export function restMood(c, untouched) {
  const night = c.hour >= 22 || (c.hour >= 0 && c.hour < 6);
  if (night && untouched >= NAP_AFTER) return 'dormido';
  if (c.nowifi) return 'buscando';
  if (c.tired) return 'cansado';
  if (c.down) return 'preocupado';
  if (c.notice) return 'atento';
  if (c.lead) return 'contento';
  if (night) return 'sonoliento';
  if (c.hour >= 6 && c.hour < 9) return 'despertando';
  return 'tranquilo';
}

/**
 * Decide los cuadros y el desplazamiento de la cabeza. Mismo comportamiento que el visor 3D (public/js/avatar.js),
 * reducido a lo que se puede hacer con recortes: parpadeo, mirada, cejas, sonrisa, reacciones y un leve vaivén.
 * Estados: idle | listening | thinking | speaking | away (suspendido: duerme). En `idle` manda el ánimo de reposo.
 */
export function createMind() {
  let state = 'idle', clock = 0;
  let blinkAt = rnd(1, 3), blinkT = -1, gazeAt = 0, gaze = 'frente', browPulse = 0;
  const expr = { name: '', t: 0, dur: 2.8 };
  // Reposo: lo que se sabe (hora, avisos…), cuánto lleva sin tocarla y la acción en curso.
  let ctx = { hour: -1, day: 0, nowifi: false, tired: false, down: false, notice: false, lead: false, visible: true };
  let untouched = 0, act = '', actT = 0, actAt = rnd(...ACT_EVERY), lastAct = '', yawnDay = -1;
  let wasMood = '', startAt = 0, startT = -1, nodAt = 0, nodT = -1;
  return {
    setState(s) { if (s !== state) { state = s; gazeAt = 0; } },
    raiseBrows() { browPulse = 0.45; },
    react(name) { expr.name = name; expr.t = 0; },
    /** Lo que cambia el ánimo de reposo (ver `restMood`); `visible`: la cara grande está en pantalla; `day`: día local. */
    setContext(c) { ctx = { ...ctx, ...c }; },
    /** Un toque: ya no está "sin tocar" y, si es el primero de la mañana (6 a 9), bosteza mientras se conecta. */
    touch() {
      untouched = 0;
      if (state === 'idle' && ctx.hour >= 6 && ctx.hour < 9 && ctx.day !== yawnDay) { yawnDay = ctx.day; act = lastAct = 'bostezo'; actT = 0; }
    },
    /** Para la demostración y las pruebas: adelanta el tiempo sin tocarla, o lanza una acción ya. */
    skip(seconds) { untouched += seconds; },
    act(name) { if (ACTIONS[name] && state === 'idle') { act = lastAct = name; actT = 0; } },
    get state() { return state; },
    /**
     * dt en segundos; weights = pesos del lip sync (o null). `given`: recorte de boca ya decidido por el servidor (así le
     * llega a la placa); '-' o vacío = boca quieta. Devuelve { frames, dx, dy, mood, act }.
     */
    update(dt, weights, given) {
      clock += dt;
      if (expr.name) { expr.t += dt; if (expr.t >= expr.dur) expr.name = ''; }
      const e = expr.name, away = state === 'away', resting = state === 'idle';

      // Ánimo de reposo y acción al azar (solo en reposo; una reacción o salir del reposo cortan la acción).
      if (resting) untouched += dt; else untouched = 0;
      const mood = !resting ? 'fuera' : e ? 'reaccion' : restMood(ctx, untouched);
      if (mood === 'fuera' || mood === 'reaccion' || mood === 'dormido') { act = ''; if (!resting) actAt = clock + rnd(...ACT_EVERY); }
      if (act) { actT += dt; if (actT >= ACTIONS[act]) { act = ''; actAt = clock + rnd(...ACT_EVERY); } }
      else if (resting && ctx.visible && clock >= actAt) {
        const list = (ALLOWED[mood] || []).filter((a) => a !== lastAct); // nunca la misma dos veces seguidas
        if (list.length) { act = lastAct = list[Math.floor(Math.random() * list.length)]; actT = 0; } else actAt = clock + rnd(...ACT_EVERY);
      }
      if (mood !== wasMood) { wasMood = mood; startAt = clock + rnd(8, 14); startT = -1; nodAt = clock + rnd(3, 6); nodT = -1; }

      // Ojos: parpadeo irregular (a veces doble); la mirada se va a un lado al pensar o al esperar.
      if (blinkT < 0 && clock >= blinkAt) blinkT = 0;
      let eyes = '';
      if (blinkT >= 0) {
        blinkT += dt; eyes = blinkT < 0.04 ? 'medio' : blinkT < 0.11 ? 'cerrados' : 'medio';
        if (blinkT >= 0.15) { blinkT = -1; eyes = ''; blinkAt = clock + (Math.random() < 0.18 ? rnd(0.12, 0.25) : rnd(1.8, 5.5)); }
      }
      if (clock >= gazeAt) {
        if (mood === 'buscando') { gazeAt = clock + rnd(0.7, 1.5); gaze = gaze === 'izquierda' ? 'derecha' : 'izquierda'; } // busca la red a un lado y al otro
        else {
          gazeAt = clock + rnd(0.9, 2.8);
          gaze = state === 'thinking' ? 'pensando' : state === 'idle' ? (Math.random() < 0.45 ? 'frente' : Math.random() < 0.5 ? 'izquierda' : 'derecha') : 'frente';
        }
      }
      let startled = false, perked = false;
      if (away) eyes = 'cerrados';
      else if (mood === 'dormido') { // duerme; de vez en cuando se sobresalta: abre los ojos de golpe y se le vuelven a cerrar
        if (startT < 0 && clock >= startAt) { startT = 0; startAt = clock + rnd(25, 60); }
        if (startT >= 0) { startT += dt; startled = startT < 0.45; eyes = startled ? 'frente' : 'medio'; if (startT >= 0.8) startT = -1; } else eyes = 'cerrados';
      }
      else if (act === 'guino') eyes = actT >= 0.12 && actT < 0.62 ? 'guino' : 'frente';
      else if (act === 'bostezo' && actT < 2.3) eyes = actT < 0.3 || actT >= 2.0 ? 'medio' : 'cerrados';
      else if (!eyes) {
        if (act === 'fijo') eyes = 'frente';
        else if (act === 'lados') eyes = actT < 0.9 ? 'izquierda' : actT < 1.8 ? 'derecha' : 'frente';
        else if (e) eyes = e === 'risa' ? 'medio' : e === 'pensativo' ? 'pensando' : gaze;
        else if (mood === 'atento') eyes = 'arriba'; // hacia donde salió la tarjeta
        else if (mood === 'cansado') eyes = 'medio';
        else if (mood === 'sonoliento') { // párpados a medias; cada tanto se le cierran y se despabila
          if (nodT < 0 && clock >= nodAt) { nodT = 0; nodAt = clock + rnd(4, 9); }
          if (nodT >= 0) { nodT += dt; perked = nodT >= 0.7; eyes = perked ? 'frente' : 'cerrados'; if (nodT >= 1.0) nodT = -1; } else eyes = 'medio';
        }
        else eyes = gaze;
      }

      // Cejas: pulso al empezar a hablar, algo arriba al escuchar, las de cada reacción y las del ánimo de reposo.
      browPulse = Math.max(0, browPulse - dt);
      let brows = 'reposo';
      if (e === 'sorpresa' || e === 'celebracion') brows = 'arriba2';
      else if (e === 'pena') brows = 'tristes';
      else if (e === 'pensativo') brows = 'ceno';
      else if (e === 'alegria' || e === 'despedida' || e === 'dinero') brows = 'arriba1';
      else if (browPulse > 0.2) brows = 'arriba2';
      else if (browPulse > 0 || state === 'listening') brows = 'arriba1';
      else if (startled) brows = 'arriba2';
      else if (perked || act === 'guino' || act === 'tararear' || (act === 'bostezo' && actT < 2.3)) brows = 'arriba1';
      else if (mood === 'buscando') brows = 'tristes';
      else if (mood === 'preocupado') brows = 'ceno';
      else if (mood === 'atento') brows = 'arriba1';

      // Boca: primero lo que se está diciendo; si no habla, el gesto de la reacción, la acción o el ánimo.
      let mouth = given !== undefined ? (given && given !== '-' ? given : null) : weights ? mouthFrame(weights) : null;
      if (!mouth) {
        if (e === 'pena') mouth = 'triste';
        else if (e === 'sorpresa') mouth = 'o1';
        else if (e === 'alegria' || e === 'risa' || e === 'celebracion' || e === 'despedida' || e === 'dinero') mouth = 'sonrisa2';
        else if (act === 'bostezo') mouth = actT < 0.3 ? 'bostezo1' : actT < 1.9 ? 'bostezo2' : actT < 2.3 ? 'bostezo1' : 'reposo';
        else if (act === 'tararear') mouth = actT < 2.6 ? ['u1', 'o1', 'u1', 'p1'][Math.floor(actT / 0.22) % 4] : 'sonrisa1'; // sin sonido
        else if (act === 'guino' || act === 'fijo' || mood === 'contento') mouth = 'sonrisa2';
        else if (mood === 'dormido' || mood === 'buscando' || mood === 'cansado' || mood === 'preocupado' || mood === 'sonoliento') mouth = 'reposo';
        else mouth = state === 'listening' || state === 'idle' ? 'sonrisa1' : 'reposo';
      }

      // Cabeza: respira siempre; al hablar se mueve un poco más; algunas reacciones la sacuden.
      let dx = Math.sin(clock * 0.43) * 1.2, dy = Math.sin(clock * 0.9) * 1.5;
      if (state === 'speaking') { dx += Math.sin(clock * 1.7) * 1.5; dy += Math.sin(clock * 3.1) * 1.5; }
      if (state === 'thinking') { dx += 3; dy -= 2; }
      if (away) dy += 4 + Math.sin(clock * 0.5) * 2; // cabecea dormido
      if (e === 'risa') dy += Math.sin(expr.t * 16) * 3;
      else if (e === 'alegria' || e === 'celebracion') dy -= Math.abs(Math.sin(expr.t * 8)) * 4;
      else if (e === 'despedida') dx += Math.sin(expr.t * 6) * 5;
      else if (e === 'pena') dy += 3;
      return { frames: { cejas: brows, ojos: eyes, boca: mouth }, dx, dy, mood, act };
    },
  };
}
