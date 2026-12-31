// Paneles animados de datos: dolar y Bitcoin (grafica que se dibuja sola), estado de los servicios (semaforo) y consumo
// (barras por dia). El servidor manda solo cifras y textos cortos; aqui se dibujan. Los textos van con textContent.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
const num = (v, d = 0) => Number(v || 0).toLocaleString('es-CO', { maximumFractionDigits: d, minimumFractionDigits: d });
const short = (v) => (v >= 1e6 ? `${num(v / 1e6, 1)} M` : v >= 1e4 ? `${num(v / 1e3)} mil` : num(v));
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dia = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${Number(m[3])} ${MES[Number(m[2]) - 1]}` : ''; };

/** Numero que sube hasta su valor. */
function countUp(node, value, decimals, delay) {
  const t0 = performance.now() + delay, dur = 1100;
  const step = (now) => { if (!node.isConnected) return; const p = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - Math.pow(1 - p, 3); node.textContent = num(value * e, decimals); if (p < 1) requestAnimationFrame(step); };
  node.textContent = num(0, decimals); requestAnimationFrame(step);
}

/** Grafica de linea con area que se dibuja sola, con minimo, maximo y fechas de los extremos. */
function lineChart(points, tone, delay) {
  const W = 480, H = 150, padX = 6, padTop = 14, padBot = 20;
  const vals = points.map((p) => p.v), lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const x = (i) => padX + (i * (W - 2 * padX)) / Math.max(1, points.length - 1), y = (v) => padTop + (1 - (v - lo) / span) * (H - padTop - padBot);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: `pnl-chart ${tone}`, preserveAspectRatio: 'none' });
  for (const g of [0.25, 0.5, 0.75]) s.append(svg('line', { class: 'pnl-grid', x1: padX, x2: W - padX, y1: padTop + g * (H - padTop - padBot), y2: padTop + g * (H - padTop - padBot) }));
  s.append(svg('path', { class: 'pnl-area', d: `${d} L${x(points.length - 1).toFixed(1)} ${H - padBot} L${x(0).toFixed(1)} ${H - padBot} Z`, style: `animation-delay:${delay + 700}ms` }),
    svg('path', { class: 'pnl-line', d, pathLength: 1, style: `animation-delay:${delay}ms` }),
    svg('circle', { class: 'pnl-dot', cx: x(points.length - 1).toFixed(1), cy: y(vals.at(-1)).toFixed(1), r: 4, style: `animation-delay:${delay + 1300}ms` }));
  const first = svg('text', { class: 'pnl-axis', x: padX, y: H - 5 }); first.textContent = dia(points[0].t);
  const last = svg('text', { class: 'pnl-axis', x: W - padX, y: H - 5, 'text-anchor': 'end' }); last.textContent = 'hoy';
  s.append(first, last);
  return { svg: s, lo, hi };
}

function finance(msg) {
  const wrap = el('div', 'pnl-finance');
  (msg.items || []).forEach((it, i) => {
    const delay = 150 + i * 350, up = Number(it.change) > 0, down = Number(it.change) < 0, tone = up ? 'up' : down ? 'down' : 'flat';
    const card = el('section', 'pnl-card'); card.style.animationDelay = `${i * 0.2}s`;
    const head = el('div', 'pnl-row'), big = el('div', 'pnl-big'), val = el('b', 'pnl-value'), dec = it.id === 'trm' ? 2 : 0;
    big.append(val, el('small', '', it.unit)); countUp(val, Number(it.value) || 0, dec, delay);
    const left = el('div', 'pnl-name'); left.append(el('strong', '', it.name)); if (it.extra) left.append(el('small', '', it.extra));
    head.append(left, big); card.append(head);
    if (Number.isFinite(it.change) && it.change !== 0) card.append(el('span', `mkt-chg ${tone}`, `${up ? '▲' : '▼'} ${num(Math.abs(it.change), it.id === 'trm' ? 2 : 1)}${it.id === 'trm' ? ' pesos' : ' %'} ${it.changeLabel?.replace(/^% /, '') || ''}`.trim()));
    if (Array.isArray(it.points) && it.points.length > 1) {
      const c = lineChart(it.points, tone, delay);
      const range = el('small', 'pnl-range', `mín ${num(c.lo, dec)} · máx ${num(c.hi, dec)} · ${it.id === 'trm' ? `últimos ${it.points.length} valores` : 'últimos 7 días'}`);
      card.append(c.svg, range);
    }
    card.append(el('small', 'pnl-source', `Fuente: ${it.source}`));
    wrap.append(card);
  });
  return wrap;
}

function status(msg) {
  const rows = msg.rows || [], bad = rows.filter((r) => r.ok === false).length, wrap = el('div', 'pnl-status');
  const hero = el('div', `pnl-light ${bad ? 'bad' : 'ok'}`), lamp = el('span', 'pnl-lamp');
  const text = el('div', 'pnl-name'); text.append(el('strong', '', bad ? `${bad} con problemas` : 'Todo funcionando'), el('small', '', `${rows.length} servicios revisados`));
  hero.append(lamp, text); wrap.append(hero);
  const list = el('ul', 'pnl-list');
  // Lo que falla va primero.
  [...rows].sort((a, b) => Number(a.ok !== false) - Number(b.ok !== false)).forEach((r, i) => {
    const li = el('li', `pnl-svc ${r.ok === false ? 'bad' : r.ok === null ? 'idle' : 'ok'}`); li.style.animationDelay = `${0.25 + i * 0.07}s`;
    const t = el('span', 'pnl-svc-text'); t.append(el('b', '', r.name), el('small', '', r.detail || (r.ok ? 'bien' : '')));
    li.append(el('span', 'pnl-pip'), t, el('span', 'pnl-tag', r.ok === false ? 'Falla' : r.ok === null ? 'Sin dato' : 'Bien'));
    list.append(li);
  });
  wrap.append(list);
  return wrap;
}

function usage(msg) {
  const days = msg.days || [], wrap = el('div', 'pnl-usage'), today = days.at(-1) || {};
  const METRICS = [['sesiones', 'Conversaciones', (v) => num(v)], ['escucha_min', 'Escucha', (v) => `${num(v)} min`], ['tokens', 'Modelo', (v) => `${short(v)} tokens`], ['voz', 'Voz', (v) => `${short(v)} car.`]];
  if (msg.priced) METRICS.push(['usd', 'Costo estimado', (v) => `${num(v, 2)} USD`]);
  METRICS.forEach(([key, name, fmt], i) => {
    const vals = days.map((d) => Number(d[key]) || 0), max = Math.max(1e-9, ...vals), total = vals.reduce((a, b) => a + b, 0);
    const card = el('section', 'pnl-metric'); card.style.animationDelay = `${i * 0.12}s`;
    const head = el('div', 'pnl-row'), left = el('div', 'pnl-name');
    left.append(el('strong', '', name), el('small', '', `hoy ${fmt(Number(today[key]) || 0)}`));
    head.append(left, el('b', 'pnl-total', fmt(total)));
    const bars = el('div', 'pnl-bars');
    days.forEach((d, j) => {
      const col = el('span', 'pnl-bar'), fill = el('i'); fill.style.height = `${Math.max(3, (vals[j] / max) * 100)}%`; fill.style.animationDelay = `${0.3 + i * 0.12 + j * 0.04}s`;
      if (j === days.length - 1) col.classList.add('now');
      col.title = `${dia(d.day)}: ${fmt(vals[j])}`; col.append(fill); bars.append(col);
    });
    card.append(head, bars); wrap.append(card);
  });
  wrap.append(el('small', 'pnl-source', `${days.length ? `${dia(days[0].day)} a ${dia(today.day)}` : ''} · total del periodo a la derecha${msg.priced ? '' : ' · sin precios configurados: solo unidades'}`));
  return wrap;
}

/** Tablero de tareas: resumen arriba (avance, atrasadas, hoy) y columnas por estado con sus tarjetas. */
function board(msg) {
  const wrap = el('div', 'pnl-board'), total = Math.max(1, Number(msg.total) || 0), pct = Math.round(((Number(msg.done) || 0) / total) * 100);
  const hero = el('div', 'pnl-progress'), top = el('div', 'pnl-row'), left = el('div', 'pnl-name'), val = el('b', 'pnl-total');
  left.append(el('strong', '', `${num(msg.open)} abiertas · ${num(msg.done)} hechas`), el('small', '', `${msg.identifier || ''}${msg.truncated ? ' · las 400 más recientes' : ''}`));
  val.textContent = '0 %'; top.append(left, val);
  const track = el('div', 'pnl-track'), fill = el('i'); fill.style.width = `${pct}%`; track.append(fill);
  const t0 = performance.now() + 200; const step = (now) => { if (!val.isConnected) return; const p = Math.max(0, Math.min(1, (now - t0) / 1100)); val.textContent = `${Math.round(pct * (1 - Math.pow(1 - p, 3)))} %`; if (p < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
  const chips = el('div', 'pnl-chips');
  if (msg.late) chips.append(el('span', 'mkt-chg down', `${num(msg.late)} atrasada${msg.late > 1 ? 's' : ''}`));
  if (msg.dueToday) chips.append(el('span', 'mkt-chg warn', `${num(msg.dueToday)} vence${msg.dueToday > 1 ? 'n' : ''} hoy`));
  if (!msg.late && !msg.dueToday) chips.append(el('span', 'mkt-chg up', 'nada atrasado'));
  hero.append(top, track, chips); wrap.append(hero);
  const cols = el('div', 'pnl-cols');
  (msg.columns || []).filter((c) => c.group !== 'backlog' || c.count).forEach((c, i) => {
    const col = el('section', 'pnl-col'); col.style.animationDelay = `${0.15 + i * 0.12}s`; col.style.setProperty('--c', c.color || '#6fb2ff'); col.dataset.group = c.group;
    const head = el('header', 'pnl-col-head'); head.append(el('span', 'pnl-pip'), el('b', '', c.name), el('span', 'pnl-count', num(c.count)));
    col.append(head);
    (c.cards || []).forEach((k, j) => {
      const card = el('article', `pnl-task${k.late ? ' late' : k.today ? ' today' : ''}`); card.style.animationDelay = `${0.35 + i * 0.12 + j * 0.06}s`;
      const meta = el('small', '', [k.key, k.priority && k.priority !== 'none' ? ({ urgent: 'urgente', high: 'alta', medium: 'media', low: 'baja' }[k.priority] || '') : '', k.due ? (k.late ? `venció ${dia(k.due)}` : k.today ? 'vence hoy' : dia(k.due)) : ''].filter(Boolean).join(' · '));
      card.append(el('span', 'pnl-task-name', k.name), meta); col.append(card);
    });
    if (c.count > (c.cards || []).length) col.append(el('small', 'pnl-more', `+${num(c.count - c.cards.length)} más`));
    if (!c.count) col.append(el('small', 'pnl-more', 'vacía'));
    cols.append(col);
  });
  wrap.append(cols);
  return wrap;
}

/** Imagen del mapa que armo el servidor (solo de este mismo sitio). */
function mapImage(src, alt) {
  if (typeof src !== 'string' || !/^\/mapas\/[a-f0-9]{24}\.png$/.test(src)) return null;
  const fig = el('figure', 'pnl-map'), img = el('img'); img.src = src; img.alt = alt; img.addEventListener('load', () => fig.classList.add('ready'));
  fig.append(img); return fig;
}

/** Trayecto: mapa con la ruta, el tiempo en grande, la distancia y la hora de llegada. */
function route(msg) {
  const wrap = el('div', 'pnl-route'), map = mapImage(msg.map, 'Mapa con la ruta'); if (map) wrap.append(map);
  const card = el('section', 'pnl-card'), row = el('div', 'pnl-row'), big = el('div', 'pnl-big'), mins = Math.max(1, Number(msg.minutes) || 0);
  if (mins >= 60) { const h = el('b', 'pnl-value'), m = el('b', 'pnl-value'); countUp(h, Math.floor(mins / 60), 0, 200); countUp(m, mins % 60, 0, 350); big.append(h, el('small', '', 'h'), m, el('small', '', 'min')); }
  else { const m = el('b', 'pnl-value'); countUp(m, mins, 0, 200); big.append(m, el('small', '', 'min')); }
  const left = el('div', 'pnl-name'); left.append(el('strong', '', 'En carro, con el tráfico de ahora'), el('small', '', `${msg.from || ''} → ${msg.to || ''}`));
  row.append(left, big); card.append(row);
  const chips = el('div', 'pnl-chips');
  chips.append(el('span', 'mkt-chg flat', `${num(msg.km, 1)} km`), el('span', 'mkt-chg flat', `llegas ${msg.arrive || ''}`));
  if (Number(msg.delay) >= 3) chips.append(el('span', 'mkt-chg warn', `+${num(msg.delay)} min por tráfico`)); else chips.append(el('span', 'mkt-chg up', 'sin demoras'));
  card.append(chips, el('small', 'pnl-source', 'Estimación de Google Maps')); wrap.append(card);
  // Con el Tesla conectado: con cuanta bateria se llega (la barra muestra la de ahora, tenue, y la de llegada, encendida).
  const b = msg.battery;
  if (b && Number.isFinite(b.now)) {
    const bat = el('section', `pnl-card pnl-battery ${!b.enough ? 'short' : b.arrive < 15 ? 'low' : 'ok'}`), top = el('div', 'pnl-row'), name = el('div', 'pnl-name'), bigB = el('div', 'pnl-big');
    name.append(el('strong', '', b.enough ? 'Batería al llegar' : 'No alcanza la batería'), el('small', '', `sale con ${num(b.now)} % · ${num(b.rangeKm)} km de autonomía${b.live === false && Number.isFinite(b.ageMin) ? ` · dato de hace ${b.ageMin < 90 ? `${b.ageMin} min` : `${Math.round(b.ageMin / 60)} h`}` : ''}`));
    if (b.enough) { const v = el('b', 'pnl-value'); countUp(v, b.arrive, 0, 500); bigB.append(v, el('small', '', '%')); }
    else { const v = el('b', 'pnl-value'); countUp(v, b.shortKm, 0, 500); bigB.append(el('small', '', 'faltan'), v, el('small', '', 'km')); }
    top.append(name, bigB);
    const track = el('div', 'pnl-track pnl-bat'), now = el('i', 'now'), arr = el('i', 'arrive'); now.style.width = `${Math.max(0, Math.min(100, b.now))}%`; arr.style.width = `${Math.max(0, Math.min(100, b.enough ? b.arrive : 0))}%`; track.append(now, arr);
    bat.append(top, track, el('small', 'pnl-source', b.enough ? 'Aproximado: autonomía que marca el carro menos los kilómetros de la ruta' : 'Hay que cargar antes o en el camino: di «¿dónde puedo cargar?»'));
    wrap.append(bat);
  }
  return wrap;
}

/** Cargadores: mapa con los puntos numerados y la lista con distancia, potencia y conectores. */
function chargers(msg) {
  const wrap = el('div', 'pnl-chargers'), map = mapImage(msg.map, 'Mapa con los cargadores'); if (map) wrap.append(map);
  const list = el('ul', 'pnl-list');
  (msg.items || []).forEach((c, i) => {
    const li = el('li', `pnl-charger${c.fast ? ' fast' : ''}`); li.style.animationDelay = `${0.3 + i * 0.07}s`;
    const t = el('span', 'pnl-svc-text'); t.append(el('b', '', c.title), el('small', '', [c.town, (c.connectors || []).join(' · '), c.cost].filter(Boolean).join(' — ')));
    const right = el('span', 'pnl-charger-side'); right.append(el('b', '', `${num(c.km, 1)} km`), el('small', '', c.kw ? `${num(c.kw)} kW${c.fast ? ' · rápida' : ''}` : 'potencia sin dato'));
    li.append(el('span', 'nws-n', String(c.n)), t, right); list.append(li);
  });
  wrap.append(list, el('small', 'pnl-source', `Di «llévame al ${Math.min(2, (msg.items || []).length) || 1}» · distancias en línea recta · datos: Open Charge Map y su comunidad (CC BY 4.0); pueden estar desactualizados`));
  return wrap;
}


/** Resumen del dia: fecha, mosaico de tarjetas (lo que pide accion resaltado) y unos titulares. */
function brief(msg) {
  const wrap = el('div', 'pnl-brief');
  if (msg.subtitle) wrap.append(el('p', 'pnl-date', msg.subtitle));
  const grid = el('div', 'pnl-tiles');
  (msg.cards || []).forEach((c, i) => {
    const t = el('section', `pnl-tile${c.alert ? ' alert' : ''}`); t.dataset.id = c.id || ''; t.style.animationDelay = `${0.1 + i * 0.09}s`;
    const head = el('div', 'pnl-tile-head'); head.append(el('span', 'pnl-tile-icon', c.icon || '•'), el('span', 'pnl-tile-label', c.label || ''));
    t.append(head);
    if (Number.isFinite(c.value)) {
      const big = el('div', 'pnl-big'), val = el('b', 'pnl-value'); big.append(val); if (c.unit) big.append(el('small', '', c.unit));
      countUp(val, Number(c.value), Number(c.decimals) || 0, 250 + i * 90); t.append(big);
    }
    if (Number.isFinite(c.meter)) { const m = el('div', 'pnl-track'), f = el('i'); const v = Math.max(0, Math.min(100, c.meter)); f.style.width = `${v}%`; f.style.background = v < 20 ? '#ef5350' : v < 50 ? '#f0b429' : ''; m.append(f); t.append(m); }
    if (Number.isFinite(c.change) && c.change !== 0) t.append(el('span', `mkt-chg ${c.change > 0 ? 'up' : 'down'}`, `${c.change > 0 ? '▲' : '▼'} ${num(Math.abs(c.change), c.changeUnit === '%' ? 1 : 2)} ${c.changeUnit || ''}`.trim()));
    if (c.note) t.append(el('small', 'pnl-tile-note', c.note));
    if (Array.isArray(c.list) && c.list.length && c.alert) { const ul = el('ul', 'pnl-tile-list'); c.list.slice(0, 3).forEach((x) => ul.append(el('li', '', x))); t.append(ul); }
    grid.append(t);
  });
  wrap.append(grid);
  if (Array.isArray(msg.headlines) && msg.headlines.length) {
    const news = el('section', 'pnl-heads'); news.style.animationDelay = `${0.2 + (msg.cards || []).length * 0.09}s`;
    news.append(el('small', 'pnl-tile-label', '📰 Titulares'));
    msg.headlines.slice(0, 3).forEach((h) => news.append(el('span', 'pnl-head', h)));
    wrap.append(news);
  }
  if (Array.isArray(msg.failed) && msg.failed.length) wrap.append(el('small', 'pnl-source', `No se pudo consultar: ${msg.failed.join(', ')}`));
  return wrap;
}
/** Agenda de Google: los días con sus eventos (hora, título, lugar). Los textos los escribió quien creó cada evento. */
function agenda(msg) {
  const wrap = el('div', 'pnl-agenda'), days = (msg.days || []).filter((d) => (d.events || []).length);
  if (!days.length) { wrap.append(el('p', 'pnl-empty', 'No hay nada en la agenda.')); return wrap; }
  for (const d of days.slice(0, 7)) {
    const sec = el('section', 'pnl-day'); sec.append(el('h4', '', String(d.label || '')));
    const list = el('ul', 'pnl-events');
    for (const e of d.events.slice(0, 8)) {
      const li = el('li', e.tentative ? 'maybe' : '');
      const text = el('div', 'pnl-ev'); text.append(el('strong', '', String(e.title || '')), el('small', '', [e.where, e.others ? `con ${e.others} más` : '', e.tentative ? 'sin confirmar' : ''].filter(Boolean).join(' · ')));
      li.append(el('time', '', String(e.time || '')), text); list.append(li);
    }
    if (d.events.length > 8) list.append(el('li', 'more', `+${d.events.length - 8} más`));
    sec.append(list); wrap.append(sec);
  }
  return wrap;
}

/** Correo de Gmail: la lista numerada (remitente, asunto, hora y un trozo) o un correo abierto. Todo lo escribieron terceros. */
function mail(msg) {
  const wrap = el('div', 'pnl-mail');
  if (msg.open) {
    const o = msg.open, head = el('div', 'pnl-mail-head');
    head.append(el('strong', '', String(o.subject || '')), el('small', '', [o.from, o.when, o.attachments ? `${o.attachments} adjunto${o.attachments === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')));
    wrap.append(head, el('p', 'pnl-mail-text', String(o.text || '') + (o.more ? ' …' : '')));
    return wrap;
  }
  const list = el('ul', 'pnl-events');
  for (const m of (msg.items || []).slice(0, 8)) {
    const li = el('li', m.unread ? 'unread' : '');
    const text = el('div', 'pnl-ev'); text.append(el('strong', '', `${m.from || ''} · ${m.subject || ''}`), el('small', '', [m.when, m.snippet].filter(Boolean).join(' · ')));
    li.append(el('time', '', String(m.n || '')), text); list.append(li);
  }
  if (!list.children.length) wrap.append(el('p', 'pnl-empty', 'No hay correos.')); else wrap.append(list);
  return wrap;
}

/** Google Drive: la lista numerada de archivos (nombre, tipo, fecha) o un archivo abierto con el comienzo de su texto. */
function files(msg) {
  const wrap = el('div', 'pnl-mail');
  if (msg.open) {
    const o = msg.open, head = el('div', 'pnl-mail-head');
    head.append(el('strong', '', String(o.name || '')), el('small', '', [o.kindName, o.when, o.owner, o.note].filter(Boolean).join(' · ')));
    wrap.append(head, el('p', 'pnl-mail-text', String(o.text || '') + (o.more ? ' …' : '')));
    return wrap;
  }
  const list = el('ul', 'pnl-events');
  for (const f of (msg.items || []).slice(0, 8)) {
    const li = el('li', f.readable ? '' : 'dim');
    const text = el('div', 'pnl-ev'); text.append(el('strong', '', String(f.name || '')), el('small', '', [f.kindName, f.when, f.owner, f.readable ? '' : 'no se puede leer aquí'].filter(Boolean).join(' · ')));
    li.append(el('time', '', String(f.n || '')), text); list.append(li);
  }
  if (!list.children.length) wrap.append(el('p', 'pnl-empty', 'No hay archivos.')); else wrap.append(list);
  return wrap;
}

/** Búsqueda web: lo que respondió el buscador (si lo trae) y la lista numerada, o una página abierta con el comienzo de su texto. */
function web(msg) {
  const wrap = el('div', 'pnl-mail pnl-web');
  if (msg.open) {
    const o = msg.open, head = el('div', 'pnl-mail-head');
    head.append(el('strong', '', String(o.title || '')), el('small', '', [o.site, o.part ? `parte ${o.part} de ${o.parts}` : o.parts > 1 ? `${o.parts} partes` : ''].filter(Boolean).join(' · ')));
    wrap.append(head, el('p', 'pnl-mail-text', String(o.text || '') + (o.more ? ' …' : '')));
    return wrap;
  }
  if (msg.query) wrap.append(el('p', 'pnl-web-q', `«${msg.query}»`));
  if (msg.answer) wrap.append(el('p', 'pnl-web-a', String(msg.answer)));
  const list = el('ul', 'pnl-events');
  for (const r of (msg.items || []).slice(0, 6)) {
    const li = el('li', ''), text = el('div', 'pnl-ev');
    text.append(el('strong', '', String(r.title || '')), el('small', '', [r.site, r.snippet].filter(Boolean).join(' · ')));
    li.append(el('time', '', String(r.n || '')), text); list.append(li);
  }
  if (list.children.length) wrap.append(list); else if (!msg.answer) wrap.append(el('p', 'pnl-empty', 'Sin resultados.'));
  return wrap;
}


/** Lo que devolvió una conexión (n8n, Notion…): lista numerada o la ficha de un elemento. Lo arma el servidor; aquí solo se dibuja. */
function conexion(msg) {
  const wrap = el('div', 'pnl-mail pnl-cx'), head = el('div', 'pnl-cx-head');
  const ico = el('span', 'pnl-cx-ico', String(msg.app || '?').slice(0, 1).toUpperCase());
  if (/^#[0-9a-f]{6}$/i.test(msg.color || '')) ico.style.background = msg.color;
  const names = el('div', 'pnl-ev'); names.append(el('strong', '', String(msg.app || 'Conexión')), el('small', '', ['Solo lectura', msg.what].filter(Boolean).join(' · ')));
  head.append(ico, names); wrap.append(head);
  const tag = (text, tone) => el('span', `pnl-cx-tag${tone ? ` ${tone}` : ''}`, String(text));
  if (msg.open) {
    const o = msg.open, top = el('div', 'pnl-mail-head');
    top.append(el('strong', '', String(o.title || '')), el('small', '', o.n ? `${o.n} de ${o.of}` : ''));
    wrap.append(top); if (o.tag) wrap.append(tag(o.tag, o.tone));
    const dl = el('dl', 'pnl-cx-fields');
    for (const f of (o.fields || []).slice(0, 12)) dl.append(el('dt', '', String(f.k || '')), el('dd', '', String(f.v || '')));
    if (dl.children.length) wrap.append(dl);
    return wrap;
  }
  const list = el('ul', 'pnl-events pnl-cx-list');
  for (const r of (msg.items || []).slice(0, 12)) {
    const li = el('li', ''), text = el('div', 'pnl-ev');
    text.append(el('strong', '', String(r.title || '')), el('small', '', String(r.detail || '')));
    li.append(el('time', '', String(r.n || '')), text); if (r.tag) li.append(tag(r.tag, r.tone)); list.append(li);
  }
  if (!list.children.length) { wrap.append(el('p', 'pnl-empty', 'No llegó nada que mostrar.')); return wrap; }
  wrap.append(list);
  const shown = list.children.length, total = Number(msg.total) || shown;
  if (total > shown || msg.cut) wrap.append(el('p', 'pnl-empty', total > shown ? `Se ven ${shown} de ${total}${msg.cut ? ' (la respuesta llegó recortada)' : ''}.` : 'La respuesta llegó recortada: puede haber más.'));
  return wrap;
}

/** Salud (datos del iPhone y el Apple Watch de Javier): anillos del día, cifras con su tendencia, la semana en barras y las notas. */
function salud(msg) {
  const wrap = el('div', 'pnl-salud');
  const d = String(msg.day || ''), when = /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
  wrap.append(el('p', `pnl-salud-day${msg.stale ? ' stale' : ''}`, msg.stale ? `Últimos datos: ${when}. De hoy no ha llegado nada.` : 'Datos de hoy'));
  const rings = (msg.rings || []).slice(0, 3);
  if (rings.length) {
    const row = el('div', 'pnl-rings');
    rings.forEach((r, i) => {
      const box = el('div', 'pnl-ring'), R = 30, C = 2 * Math.PI * R, pct = Math.max(0, Math.min(100, Number(r.pct) || 0));
      const s = svg('svg', { viewBox: '0 0 76 76', class: `pnl-ring-svg r${i}` });
      s.append(svg('circle', { cx: 38, cy: 38, r: R, class: 'pnl-ring-bg' }), svg('circle', { cx: 38, cy: 38, r: R, class: 'pnl-ring-fg', 'stroke-dasharray': C.toFixed(1), 'stroke-dashoffset': (C * (1 - pct / 100)).toFixed(1), style: `--full:${C.toFixed(1)};animation-delay:${i * 120}ms` }));
      const t = svg('text', { x: 38, y: 43, 'text-anchor': 'middle', class: 'pnl-ring-pct' }); t.textContent = `${pct}%`; s.append(t);
      box.append(s, el('strong', '', String(r.text || '')), el('small', '', String(r.label || ''))); row.append(box);
    });
    wrap.append(row);
  }
  const stats = (msg.stats || []).slice(0, 8);
  if (stats.length) {
    const grid = el('div', 'pnl-salud-stats');
    for (const st of stats) { const c = el('div', 'pnl-salud-stat'); const v = el('strong', '', String(st.value || '')); if (st.trend === 'sube' || st.trend === 'baja') v.append(el('span', `pnl-trend ${st.trend}`, st.trend === 'sube' ? ' ▲' : ' ▼')); c.append(el('small', '', String(st.label || '')), v); if (st.hint) c.append(el('small', 'hint', String(st.hint))); grid.append(c); }
    wrap.append(grid);
  }
  const b = msg.bars;
  if (b && Array.isArray(b.items) && b.items.length > 1) {
    const max = Math.max(...b.items.map((x) => Number(x.value) || 0), Number(b.goal) || 0) || 1, box = el('div', 'pnl-salud-bars');
    box.append(el('small', '', `${b.label || ''} · últimos ${b.items.length} días`));
    const row = el('div', 'pnl-bars-row');
    b.items.slice(-7).forEach((x, i) => { const col = el('div', 'pnl-bar-col'), bar = el('i', ''); bar.style.height = `${Math.max(4, Math.round(((Number(x.value) || 0) / max) * 100))}%`; bar.style.animationDelay = `${i * 60}ms`; if (b.goal && Number(x.value) >= Number(b.goal)) bar.className = 'ok'; col.append(bar, el('small', '', String(x.label || ''))); row.append(col); });
    box.append(row); wrap.append(box);
  }
  const notes = (msg.notes || []).slice(0, 8);
  if (notes.length) { const list = el('ul', 'pnl-salud-notes'); const ICON = { entrenamiento: '🏃', medicamento: '💊', ciclo: '🌙' }; for (const n of notes) { const li = el('li', ''); li.append(el('span', '', ICON[n.kind] || '•'), el('span', '', String(n.text || ''))); list.append(li); } wrap.append(list); }
  if (!rings.length && !stats.length && !notes.length) wrap.append(el('p', 'pnl-empty', 'Todavía no han llegado datos del iPhone.'));
  return wrap;
}

// ---- Modo cripto: el comité en vivo, el semáforo de riesgo y la gráfica (Lightweight Charts, servida desde aquí) ----
const LIGHT = { verde: ['ok', 'Verde', 'sin señales fuertes de rug'], amarillo: ['warn', 'Amarillo', 'cuidado'], rojo: ['bad', 'Rojo', 'señales fuertes de rug'] };
const BY = { piso: 'piso de seguridad', jev: 'Jev', mayoria: 'mayoría del comité', sin_mayoria: 'sin mayoría: queda en rojo hasta que lo revises' };
const money = (v) => (v === undefined || v === null ? 'sin dato' : v >= 1 ? `${short(v)} USD` : `${Number(v).toPrecision(3)} USD`);
let lwc; // la librería se carga una sola vez, la primera vez que hace falta
const loadCharts = () => (lwc ??= import('/vendor/lightweight-charts/lightweight-charts.standalone.production.mjs'));
async function drawChart(box, candles, range) {
  box.replaceChildren();
  const rows = (candles?.[range] || []).filter((r) => Array.isArray(r) && r.length >= 6 && r.every((x) => Number.isFinite(Number(x))));
  if (rows.length < 2) { box.append(el('p', 'cr-empty', 'GeckoTerminal no tiene velas de este rango.')); return; }
  const L = await loadCharts(); if (!box.isConnected) return;
  const last = Math.abs(rows.at(-1)[4]) || 1, precision = Math.min(12, Math.max(2, Math.ceil(-Math.log10(last)) + 3));
  const chart = L.createChart(box, { autoSize: true, layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#9aa6b8', fontSize: 11, attributionLogo: true },
    grid: { vertLines: { color: 'rgba(255,255,255,.04)' }, horzLines: { color: 'rgba(255,255,255,.06)' } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false }, handleScroll: false, handleScale: false });
  const price = chart.addSeries(L.CandlestickSeries, { upColor: '#34d17f', downColor: '#ef5350', wickUpColor: '#34d17f', wickDownColor: '#ef5350', borderVisible: false, priceFormat: { type: 'price', precision, minMove: Math.pow(10, -precision) } });
  price.setData(rows.map((r) => ({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4] })));
  const vol = chart.addSeries(L.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, color: 'rgba(111,178,255,.35)', lastValueVisible: false, priceLineVisible: false });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
  vol.setData(rows.map((r) => ({ time: r[0], value: r[5] })));
  chart.timeScale().fitContent();
}
function cripto(msg) {
  const wrap = el('div', 'pnl-cripto'), t = msg.token || {}, v = msg.verdict;
  const head = el('div', 'cr-token');
  if (t.image) { const img = el('img', 'cr-img'); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = t.image; img.onerror = () => img.remove(); head.append(img); }
  const id = el('div', 'cr-id'); id.append(el('strong', '', t.name ? `${t.name}${t.symbol && t.symbol.toLowerCase() !== t.name.toLowerCase() ? ` · ${t.symbol}` : ''}` : 'Juntando datos del token…'), el('small', '', `${String(msg.mint || '').slice(0, 6)}…${String(msg.mint || '').slice(-4)}${t.dex ? ` · ${t.dex}` : ''}${t.age ? ` · ${t.age}` : ''}`));
  head.append(id); wrap.append(head);
  const [tone, word, means] = v ? LIGHT[v.light] || LIGHT.rojo : ['wait', msg.stage === 'datos' ? 'Juntando datos' : 'Votando', 'el comité está revisando'];
  const light = el('div', `cr-light ${tone}`); light.append(el('span', 'cr-lamp'));
  const lt = el('div', 'cr-light-text'); lt.append(el('strong', '', word), el('small', '', v ? `${means} · decidió: ${BY[v.by] || v.by}` : means));
  light.append(lt); wrap.append(light);
  if (v?.review) wrap.append(el('p', 'cr-review', 'Sin mayoría: queda en rojo y en tu lista de revisión del panel.'));
  if (v?.reason) wrap.append(el('p', 'cr-reason', v.reason + (v.jev && v.by !== 'jev' ? ` · Jev: ${v.jev}` : '')));
  const members = el('div', 'cr-members');
  for (const m of msg.members || []) {
    const c = el('section', `cr-member ${m.state === 'voto' ? (LIGHT[m.light] || LIGHT.rojo)[0] : m.state}`);
    const top = el('div', 'cr-mtop'); top.append(el('strong', '', m.label), el('span', 'cr-vote', m.state === 'voto' ? `${(LIGHT[m.light] || LIGHT.rojo)[1]} · ${Math.round((m.confidence || 0) * 100)} %` : m.state === 'abstencion' ? 'se abstuvo' : 'pensando…'));
    c.append(top);
    if (m.state === 'voto') { const bar = el('div', 'cr-bar'); const fill = el('i'); fill.style.width = `${Math.round((m.confidence || 0) * 100)}%`; bar.append(fill); c.append(bar, el('p', 'cr-why', (m.reasons || []).slice(0, 2).join(' '))); }
    else if (m.state === 'abstencion') c.append(el('p', 'cr-why', m.note || ''));
    members.append(c);
  }
  wrap.append(members);
  if (msg.risk?.length) { const ul = el('ul', 'cr-risk'); for (const r of msg.risk) { const li = el('li', r.tone); li.append(el('span', '', r.label), el('b', '', r.value)); ul.append(li); } wrap.append(ul); }
  if (msg.candles) {
    const tabs = el('div', 'cr-tabs'), chart = el('div', 'cr-chart');
    const pick = (range) => { for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.r === range)); void drawChart(chart, msg.candles, range).catch(() => chart.replaceChildren(el('p', 'cr-empty', 'No se pudo dibujar la gráfica.'))); };
    for (const r of ['1h', '24h', '7d']) { const b = el('button', 'cr-tab', r === '1h' ? '1 hora' : r === '24h' ? '24 horas' : '7 días'); b.type = 'button'; b.dataset.r = r; b.addEventListener('click', () => pick(r)); tabs.append(b); }
    const liq = el('p', 'cr-liq', `Precio ${money(t.price)} · Liquidez actual ${money(t.liquidity)} · Capitalización ${money(t.mcap)}. Velas de precio y volumen; GeckoTerminal no da el historial de la liquidez.`);
    wrap.append(tabs, chart, liq);
    requestAnimationFrame(() => pick('24h'));
    const credit = el('p', 'cr-credit'); const a = el('a', '', 'TradingView Lightweight Charts™'); a.href = 'https://www.tradingview.com/'; a.target = '_blank'; a.rel = 'noopener';
    credit.append(a, document.createTextNode(' · Copyright (с) 2025 TradingView, Inc. · Datos: GeckoTerminal y PumpGrok'));
    wrap.append(credit);
  }
  wrap.append(el('p', 'cr-note', msg.note || 'Señal de riesgo de rug, no una recomendación de compra.'));
  return wrap;
}

// ---- Posiciones en papel: resumen, gráfica de cada posición abierta desde la entrada y las últimas cerradas ----
const usdSigned = (v) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${num(Math.abs(v), 2)} USD`;
async function drawPosition(box, p) {
  const rows = (p.candles || []).filter((r) => Array.isArray(r) && r.length >= 6 && r.every((x) => Number.isFinite(Number(x))));
  if (rows.length < 2) { box.classList.add('pp-chart-empty'); box.replaceChildren(el('p', 'cr-empty', p.why || 'Recién abierta: la gráfica aparece cuando haya precio de al menos 30 minutos.')); return; }
  const L = await loadCharts(); if (!box.isConnected) return;
  const ref = Math.abs(p.priceIn || rows.at(-1)[4]) || 1, precision = Math.min(12, Math.max(2, Math.ceil(-Math.log10(ref)) + 3));
  const chart = L.createChart(box, { autoSize: true, layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#9aa6b8', fontSize: 11, attributionLogo: true },
    grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(255,255,255,.05)' } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false }, handleScroll: false, handleScale: false });
  const up = (p.pnl?.pnl ?? 0) >= 0, color = up ? '#34d17f' : '#ef5350';
  const area = chart.addSeries(L.AreaSeries, { lineColor: color, topColor: up ? 'rgba(52,209,127,.28)' : 'rgba(239,83,80,.28)', bottomColor: 'rgba(0,0,0,0)', lineWidth: 2, priceFormat: { type: 'price', precision, minMove: Math.pow(10, -precision) },
    // La entrada siempre a la vista aunque el precio no haya pasado por ahí (si no, la línea queda fuera de la escala).
    autoscaleInfoProvider: (orig) => { const r = orig(); if (r && p.priceIn) { r.priceRange.minValue = Math.min(r.priceRange.minValue, p.priceIn); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, p.priceIn); } return r; } });
  area.setData(rows.map((r) => ({ time: r[0], value: r[4] })));
  const line = (price, c, title, style) => price && area.createPriceLine({ price, color: c, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title });
  line(p.priceIn, '#c9d3e0', 'entrada', 2);
  chart.timeScale().fitContent();
}
function papel(msg) {
  const wrap = el('div', 'pnl-papel'), s = msg.summary || {};
  if (msg.event) wrap.append(el('p', 'pp-event', msg.event)); // lo que Javier acaba de decidir en el panel
  const sum = el('div', 'pp-sum');
  const stat = (label, value, tone) => { const c = el('section', `pp-stat ${tone || ''}`); c.append(el('small', '', label), el('b', '', value)); return c; };
  sum.append(stat('Abiertas', String(s.open ?? 0)), stat('Cerradas', String(s.closed ?? 0)), stat('Neto en papel', usdSigned(s.net || 0), s.net > 0 ? 'ok' : s.net < 0 ? 'bad' : ''),
    s.realNet !== undefined && s.realNet !== null ? stat(`Neto real (${s.realCount})`, usdSigned(s.realNet), s.realNet > 0 ? 'ok' : s.realNet < 0 ? 'bad' : '') : stat('Con ganancia', s.winRate === null || s.winRate === undefined ? '—' : `${s.winRate} %`));
  wrap.append(sum);
  if (s.need) { const bar = el('div', 'pp-goal'); const fill = el('i'); fill.style.width = `${Math.min(100, Math.round(((s.autoClosed || 0) / s.need) * 100))}%`; bar.append(fill);
    if (s.realCount) wrap.append(el('p', 'pp-goal-text', 'Neto real: lo que habría llegado de verdad según las cotizaciones de Jupiter (precio de compra y venta, deslizamiento y comisiones). Solo cotización: no se movió dinero.'));
    wrap.append(el('p', 'pp-goal-text', s.ready ? `Papel automático: ya cumple la condición (${s.need} cerradas con ganancia neta). El dinero real necesita su propio plan.` : `Papel automático: ${s.autoClosed || 0} de ${s.need} cerradas para pensar en dinero real · neto ${usdSigned(s.autoNet || 0)}`), bar); }
  for (const [i, p] of (msg.open || []).entries()) {
    const card = el('section', 'pp-card'); card.style.animationDelay = `${i * 0.15}s`;
    const head = el('div', 'pp-head');
    if (p.image) { const img = el('img', 'cr-img'); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = p.image; img.onerror = () => img.remove(); head.append(img); }
    const id = el('div', 'cr-id'); id.append(el('strong', '', `#${p.id} ${p.name || 'Token'}`), el('small', '', [p.auto ? 'automática' : 'tuya', `${num(p.usd)} USD`, p.hoursLeft !== undefined ? `se cierra sola en ${num(p.hoursLeft, p.hoursLeft < 10 ? 1 : 0)} h como máximo` : p.status === 'cierre_pendiente' ? 'cierre por aprobar' : ''].filter(Boolean).join(' · ')));
    const pnl = el('div', `pp-pnl ${p.pnl ? (p.pnl.pnl > 0 ? 'ok' : p.pnl.pnl < 0 ? 'bad' : '') : ''}`);
    pnl.append(el('b', '', p.pnl ? `${p.pnl.pct > 0 ? '+' : ''}${num(p.pnl.pct, 1)} %` : '—'), el('small', '', p.pnl ? usdSigned(p.pnl.pnl) : 'sin precio ahora'));
    head.append(id, pnl);
    const chart = el('div', 'pp-chart');
    card.append(head, chart);
    const rq = p.real || {}; // X3a: lo que de verdad habría pasado según Jupiter (cotización, sin dinero)
    if (rq.now !== undefined || rq.inImpact !== undefined) card.append(el('p', 'pp-real', [rq.now !== undefined ? `Si vendieras ahora (cotización real de Jupiter): ${num(rq.now, 2)} USD, ${usdSigned(rq.now - p.usd)}` : '', rq.inImpact !== undefined ? `la compra habría movido el precio ${num(rq.inImpact, 1)} %` : ''].filter(Boolean).join(' · ')));
    else if (rq.note) card.append(el('p', 'pp-rule', `Sin cotización real: ${rq.note}`));
    const px = (v) => Number(v).toPrecision(3);
    const rl = p.rule || msg.rules;
    if (p.auto && rl) card.append(el('p', 'pp-rule', `${p.tag ? `${p.tag} · ` : ''}Línea punteada: precio de entrada (${px(p.priceIn)} USD). Se cierra sola con −${rl.stopPct} % (${px(p.stop)}), +${msg.rules.takePct} % (${px(p.take)}) o a las ${msg.rules.hours} h.`));
    else if (p.priceIn) card.append(el('p', 'pp-rule', `Línea punteada: precio de entrada (${px(p.priceIn)} USD). Es tuya: no se cierra sola.`));
    wrap.append(card);
    requestAnimationFrame(() => void drawPosition(chart, p).catch(() => chart.replaceChildren(el('p', 'cr-empty', 'No se pudo dibujar la gráfica.'))));
  }
  if (!(msg.open || []).length) wrap.append(el('p', 'cr-empty', 'No hay posiciones abiertas.'));
  if ((msg.trials || []).length) { // cada versión de la estrategia corre en papel junto a las demás; no se juzga antes de 30 cerradas
    wrap.append(el('h4', 'pp-sub', 'Estrategias en prueba'));
    const ul = el('ul', 'fz-log'); for (const t of msg.trials) { const li = el('li', t.verdict === 'pasa' ? 'ok' : t.verdict === 'no_pasa' ? 'bad' : ''); li.append(el('b', '', t.name), el('span', '', `${t.real ? `REAL, escalón ${t.real} % (lo operas tú a mano) · ` : ''}${t.status === 'papel' ? '' : `${t.status} · `}−${t.exit.stopPct} % / +${t.exit.takePct} % / ${t.exit.hours} h · ${t.open} abiertas · ${t.text}`)); ul.append(li); } wrap.append(ul);
  }
  if ((msg.closed || []).length) {
    const ul = el('ul', 'pp-closed'); const WHY = { parada: 'cierra todo', perdida: 'límite de pérdida', ganancia: 'ganancia objetivo', tiempo: 'tiempo máximo', desaparecio: 'pool desaparecido' };
    for (const c of msg.closed) { const li = el('li', c.pnl ? (c.pnl.pnl > 0 ? 'ok' : c.pnl.pnl < 0 ? 'bad' : '') : ''); li.append(el('span', '', `#${c.id} ${c.name}${c.reason ? ` · ${WHY[c.reason] || c.reason}` : c.auto ? '' : ' · cerrada por ti'}${c.real !== undefined ? ` · real ${usdSigned(c.real)}` : ''}`), el('b', '', c.pnl ? `${c.pnl.pct > 0 ? '+' : ''}${num(c.pnl.pct, 1)} %` : '—')); ul.append(li); }
    wrap.append(el('h4', 'pp-sub', 'Cerradas'), ul);
  }
  if ((msg.open || []).some((p) => (p.candles || []).length >= 2)) {
    const credit = el('p', 'cr-credit'); const a = el('a', '', 'TradingView Lightweight Charts™'); a.href = 'https://www.tradingview.com/'; a.target = '_blank'; a.rel = 'noopener';
    credit.append(a, document.createTextNode(' · Copyright (с) 2025 TradingView, Inc. · Datos: GeckoTerminal')); wrap.append(credit);
  }
  wrap.append(el('p', 'cr-note', msg.note || 'Posiciones en papel: sin dinero real.'));
  return wrap;
}

/** Módulos de Plane de Javier: la lista (estado, entrega, avance, lo que le queda) o un módulo con sus tareas. */
function modulos(msg) {
  const wrap = el('div', 'pnl-mods');
  const bar = (done, total) => { const t = el('div', 'pnl-track'), f = el('i'); f.style.width = `${total ? Math.round((done / total) * 100) : 0}%`; t.append(f); return t; };
  const chip = (r) => el('span', `mkt-chg ${r.late ? 'down' : r.soon ? 'warn' : r.status === 'completed' ? 'up' : ''}`, r.late ? 'Atrasado' : String(r.label || ''));
  if (msg.detail) {
    const d = msg.detail, head = el('div', 'pnl-mail-head');
    head.append(el('strong', '', String(d.name || '')), el('small', '', [d.due ? `${d.late ? 'Venció' : 'Entrega'} ${dia(d.due)}` : 'Sin fecha', `${num(d.done)} de ${num(d.total)} tareas`].join(' · ')));
    const row = el('div', 'pnl-chips'); row.append(chip(d)); wrap.append(head, bar(d.done, d.total), row);
    const list = el('ul', 'pnl-events');
    for (const t of (d.tasks || []).slice(0, 12)) { const li = el('li', t.open ? 'unread' : 'dim'), text = el('div', 'pnl-ev'); text.append(el('strong', '', String(t.name || '')), el('small', '', [t.key, t.open ? 'abierta' : 'hecha', t.due ? dia(t.due) : ''].filter(Boolean).join(' · '))); li.append(el('time', '', t.open ? '•' : '✓'), text); list.append(li); }
    wrap.append(list.children.length ? list : el('p', 'pnl-empty', 'No tienes tareas en este módulo.'));
    if (msg.when) wrap.append(el('small', 'pnl-more', `Dato de ${msg.when}`));
    return wrap;
  }
  const hero = el('div', 'pnl-progress'), top = el('div', 'pnl-row'), left = el('div', 'pnl-name'), chips = el('div', 'pnl-chips');
  left.append(el('strong', '', `${num(msg.open)} sin terminar · ${num(msg.mine)} con tareas tuyas`), el('small', '', `de ${num(msg.all)} módulos del proyecto${msg.when ? ` · dato de ${msg.when}` : ''}`));
  top.append(left);
  if (msg.late) chips.append(el('span', 'mkt-chg down', `${num(msg.late)} atrasado${msg.late > 1 ? 's' : ''}`));
  if (msg.soon) chips.append(el('span', 'mkt-chg warn', `${num(msg.soon)} vence${msg.soon > 1 ? 'n' : ''} esta semana`));
  if (!msg.late && !msg.soon) chips.append(el('span', 'mkt-chg up', 'nada por vencer'));
  hero.append(top, chips); wrap.append(hero);
  const list = el('ul', 'pnl-events');
  (msg.rows || []).slice(0, 14).forEach((r, i) => {
    const li = el('li', r.late ? 'unread' : r.status === 'completed' || r.status === 'cancelled' ? 'dim' : ''); li.style.animationDelay = `${0.1 + i * 0.04}s`;
    const text = el('div', 'pnl-ev'), meta = el('small', '', [r.due ? `${r.late ? 'venció' : 'entrega'} ${dia(r.due)}` : 'sin fecha', `${num(r.done)}/${num(r.total)}`, r.mine ? `te quedan ${num(r.mine)}` : ''].filter(Boolean).join(' · '));
    const name = el('strong', '', String(r.name || '')); text.append(name, meta, bar(r.done, r.total));
    li.append(el('time', '', String(r.n || '')), text, chip(r)); list.append(li);
  });
  wrap.append(list);
  if ((msg.rows || []).length > 14) wrap.append(el('small', 'pnl-more', `+${num(msg.rows.length - 14)} más`));
  return wrap;
}
/** Sesión de trabajo: el reloj en grande (corre solo mientras el panel está a la vista) y las últimas sesiones con su nota. */
function trabajo(msg) {
  const wrap = el('div', 'pnl-work'), hero = el('div', 'pnl-progress'), top = el('div', 'pnl-row'), left = el('div', 'pnl-name'), val = el('b', 'pnl-total');
  const a = msg.active;
  if (a) {
    const end = Date.parse(a.endsAt), start = Date.parse(a.at), track = el('div', 'pnl-track'), fill = el('i'); track.append(fill);
    left.append(el('strong', '', String(a.title || 'Trabajo')), el('small', '', `${num(a.minutes)} min`)); top.append(left, val); hero.append(top, track);
    const paint = () => { if (!val.isConnected) return; const s = Math.max(0, Math.round((end - Date.now()) / 1000)); val.textContent = s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Tiempo'; fill.style.width = `${Math.min(100, Math.max(0, ((Date.now() - start) / Math.max(1, end - start)) * 100))}%`; setTimeout(paint, 1000); };
    val.textContent = '…'; requestAnimationFrame(paint);
  } else { left.append(el('strong', '', 'Sin sesión en curso'), el('small', '', 'Di «voy a trabajar una hora en…» para empezar una')); top.append(left); hero.append(top); }
  wrap.append(hero);
  const list = el('ul', 'pnl-events');
  for (const s of (msg.items || []).slice(0, 5)) { const li = el('li'), text = el('div', 'pnl-ev'); text.append(el('strong', '', String(s.title || '')), el('small', '', [s.when, `${num(s.minutes)} min`, s.note || 'sin nota'].filter(Boolean).join(' · '))); li.append(text); list.append(li); }
  if (list.children.length) wrap.append(list);
  return wrap;
}
// ---- Misiones: objetivos que el avatar sigue en segundo plano. La lista, o una con sus notas y lo último que hizo ----
const M_WORD = { activa: 'Activa', pausada: 'En pausa', esperando_usuario: 'Te espera', completada: 'Lista', fallida: 'Detenida' };
function misiones(msg) {
  const wrap = el('div', 'pnl-work');
  if (msg.held) wrap.append(el('p', 'fz-warn', msg.held === 'variable' ? 'Pausa general (variable del servidor): ninguna misión despierta.' : 'Pausa general: ninguna misión despierta. Se quita con «reanuda las misiones».'));
  const sub = (m) => [m.status === 'activa' && m.nextText ? `despierta ${m.nextText}` : m.why || '', `${num(m.wakes)} despertar${m.wakes === 1 ? '' : 'es'}`, `${num(m.tokens)} de ${num(m.budget)} tokens`].filter(Boolean).join(' · ');
  // Lo que una misión propone y espera tu decisión: qué haría, tal cual, y cómo decidir.
  const asks = el('ul', 'pnl-events');
  for (const r of (msg.requests || []).slice(0, 3)) { const li = el('li', 'maybe'), text = el('div', 'pnl-ev'); text.append(el('strong', '', `Solicitud #${num(r.id)} · ${String(r.title || '')}`), el('small', '', `${r.tainted ? '⚠ salió tras leer contenido de terceros · ' : ''}${String(r.summary || '')} · di «aprueba la solicitud ${num(r.id)}» o «rechaza la solicitud ${num(r.id)}»`)); li.append(el('time', '', 'Decide'), text); asks.append(li); }
  if (asks.children.length) wrap.append(asks);
  const o = msg.one;
  if (o) {
    const hero = el('div', 'pnl-progress'), top = el('div', 'pnl-row'), left = el('div', 'pnl-name'), track = el('div', 'pnl-track'), fill = el('i');
    left.append(el('strong', '', String(o.title || 'Misión')), el('small', '', sub(o))); top.append(left, el('b', 'pnl-total', M_WORD[o.status] || String(o.status || '')));
    fill.style.width = `${Math.min(100, Math.max(0, (Number(o.tokens) / Math.max(1, Number(o.budget))) * 100))}%`; track.append(fill); hero.append(top, track); wrap.append(hero);
    wrap.append(el('p', 'cr-note', `Objetivo: ${String(o.instruction || '')}`), el('p', 'cr-note', `Terminada cuando: ${String(o.doneWhen || '')}`));
    if (o.lastResult) wrap.append(el('p', 'cr-note', `Lo último: ${String(o.lastResult)}`));
    const list = el('ul', 'pnl-events');
    for (const l of (o.log || []).slice(0, 6)) { const li = el('li'), text = el('div', 'pnl-ev'); text.append(el('strong', '', String(l.kind || '')), el('small', '', String(l.text || ''))); li.append(el('time', '', String(l.at || '').replace(/^hoy a las /, '')), text); list.append(li); }
    if (list.children.length) wrap.append(list);
    return wrap;
  }
  const list = el('ul', 'pnl-events');
  for (const m of (msg.items || []).slice(0, 8)) { const li = el('li'), text = el('div', 'pnl-ev'); if (m.status === 'esperando_usuario') li.className = 'maybe'; text.append(el('strong', '', `#${num(m.id)} ${String(m.title || '')}`), el('small', '', sub(m))); li.append(el('time', '', M_WORD[m.status] || ''), text); list.append(li); }
  if (list.children.length) wrap.append(list); else wrap.append(el('p', 'cr-note', 'No hay misiones. Di, por ejemplo, «vigila si sale la versión nueva de tal cosa y avísame».'));
  return wrap;
}
// ---- Fusible cripto: los límites que rigen, lo que cambia mañana y las últimas decisiones (PASS / BLOCK) ----
function fusible(msg) {
  const wrap = el('div', 'pnl-fuse');
  if (msg.stop?.kill) wrap.append(el('p', 'fz-bad', 'KILL activo: no se abre nada. Solo tú lo quitas, borrando el archivo KILL en el servidor.'));
  else if (msg.stop?.paused) wrap.append(el('p', 'fz-warn', 'Cripto en pausa: no hay posiciones nuevas; las salidas siguen. Se quita con «sigue cripto».'));
  if (!msg.ok) { wrap.append(el('p', 'fz-bad', `Sin límites válidos: ${msg.error || 'no se pudieron leer'}. Hoy no se abre ninguna posición nueva; las salidas siguen funcionando.`)); }
  else {
    const top = el('div', 'fz-top'); const big = el('section', 'fz-big'); big.append(el('small', '', 'Cada posición nueva, como máximo'), el('b', '', `${num(msg.ticketUsd, 2)} USD`)); top.append(big);
    const ceil = el('section', 'fz-big'); ceil.append(el('small', '', 'Techos fijos en el código'), el('b', '', `${msg.ceil?.tokenPct ?? 15} % · ${msg.ceil?.totalPct ?? 30} %`), el('small', '', 'un token · todo lo abierto')); top.append(ceil);
    wrap.append(top);
    const ul = el('ul', 'fz-rows');
    for (const [i, r] of (msg.rows || []).entries()) { const li = el('li'); li.style.animationDelay = `${i * 0.05}s`; li.append(el('span', '', r.label), el('b', '', r.value)); if (r.tomorrow) li.append(el('em', '', `mañana ${r.tomorrow}`)); ul.append(li); }
    wrap.append(ul);
  }
  if ((msg.log || []).length) {
    wrap.append(el('h4', 'pp-sub', 'Últimas decisiones'));
    const ul = el('ul', 'fz-log');
    for (const d of msg.log) { const li = el('li', d.verdict === 'PASS' ? 'ok' : 'bad'); li.append(el('b', '', d.verdict === 'PASS' ? 'Pasa' : 'Bloqueada'), el('span', '', `${d.name}${d.manual ? ' · tuya' : ''} · ${d.verdict === 'PASS' ? `${num(d.size, 2)} USD` : d.reason}`)); ul.append(li); }
    wrap.append(ul);
  }
  wrap.append(el('p', 'cr-note', 'El fusible es código: corre después del comité y ningún modelo cambia una talla. Endurecer aplica ya; aflojar solo editando limits.json, y cuenta desde mañana. Todo en papel.'));
  return wrap;
}

// ---- Ranking del comité (aciertos y calibración) y las tres listas del libro sombra ----
function ranking(msg) {
  const wrap = el('div', 'pnl-rank'), sh = msg.shadow || {};
  if (msg.evaluated) {
    wrap.append(el('p', 'cr-note', `${msg.evaluated} análisis con resultado${msg.enough ? '' : ' (pocos todavía: con menos de 20 dice poco)'}. Brier: qué tan bien calibrada va la confianza; más bajo es mejor.`));
    const ul = el('ul', 'rk-rows');
    for (const [i, r] of (msg.rows || []).entries()) { const li = el('li'); li.style.animationDelay = `${i * 0.06}s`; li.append(el('span', '', r.who), el('b', '', r.rate === null || r.rate === undefined ? '—' : `${num(r.rate, 1)} %`), el('em', '', r.brier === null || r.brier === undefined ? 'Brier —' : `Brier ${num(r.brier, 3)}`)); ul.append(li); }
    wrap.append(ul);
  } else wrap.append(el('p', 'cr-empty', `Aún no hay análisis con resultado${msg.pending ? ` (${msg.pending} esperando)` : ''}.`));
  const list = (title, items, tone, total, line) => {
    wrap.append(el('h4', 'pp-sub', `${title} (${items.length})${items.length ? ` · ${usdSigned(total)}` : ''}`));
    if (!items.length) { wrap.append(el('p', 'cr-empty', 'Nada todavía.')); return; }
    const ul = el('ul', 'fz-log'); for (const x of items.slice(0, 6)) { const li = el('li', tone(x)); li.append(el('b', '', line(x)[0]), el('span', '', line(x)[1])); ul.append(li); } wrap.append(ul);
  };
  const WHY = { perdida: 'tocó el stop', ganancia: 'llegó a la ganancia', tiempo: 'se acabó el tiempo' };
  const sline = (x) => [usdSigned(x.pnl_usd || 0), `${x.name} · ${x.why === 'fusible' ? 'lo bloqueó el fusible' : `comité: ${x.detail}`} · ${WHY[x.exit_reason] || x.exit_reason} (${num(x.exit_pct || 0, 1)} %)`];
  // Por color: qué habría pasado entrando con amarillo, con rojo o con lo que frenó el fusible.
  if ((sh.colors || []).length) {
    wrap.append(el('h4', 'pp-sub', 'Si se hubiera entrado, por color'));
    const ul = el('ul', 'fz-log');
    for (const c of sh.colors) { const li = el('li', !c.resolved ? '' : c.netUsd > 0 ? 'ok' : 'bad'); li.append(el('b', '', c.resolved ? usdSigned(c.netUsd) : '—'), el('span', '', c.resolved ? `${c.label} · ${c.resolved} con resultado: ${c.won} ganan, ${c.lost} pierden · promedio ${usdSigned(c.avgUsd || 0)}${c.pending ? ` · ${c.pending} esperando` : ''}${c.resolved < 30 ? ' · pocos todavía' : ''}` : `${c.label} · ${c.pending} esperando su plazo`)); ul.append(li); }
    wrap.append(ul);
  }
  list('Dijo que no y habría ganado', sh.missed || [], () => 'bad', sh.missedUsd || 0, sline);
  list('Dijo que no y habría perdido', sh.saved || [], () => 'ok', sh.savedUsd || 0, sline);
  list('Actuaste contra el comité', sh.contra || [], (x) => (x.pnl > 0 ? 'ok' : x.pnl < 0 ? 'bad' : ''), sh.contraUsd || 0, (x) => [x.pnl === null || x.pnl === undefined ? 'abierta' : usdSigned(x.pnl), `#${x.id} ${x.name} · ${num(x.usd, 2)} USD`]);
  wrap.append(el('p', 'cr-note', `Libro sombra: cuenta hipotética con el mismo plan del papel (stop, ganancia y tiempo). Nada de eso se abrió.${sh.pending ? ` ${sh.pending} esperando su plazo.` : ''}`));
  return wrap;
}

const KINDS = { ranking, fusible, trabajo, misiones, modulos, finance, status, usage, board, route, chargers, brief, agenda, mail, files, web, conexion, salud, cripto, papel };
export function createDataPanel(box) {
  let timer = 0;
  const hide = () => { clearTimeout(timer); box.hidden = true; box.replaceChildren(); document.body.classList.remove('panel'); };
  return {
    show(msg) {
      const render = KINDS[msg.kind];
      if (msg.action === 'hide' || !render) return hide();
      clearTimeout(timer); box.replaceChildren(); box.dataset.kind = msg.kind; box.dataset.scene = typeof msg.scene === 'string' && /^[a-z]{3,20}$/.test(msg.scene) ? msg.scene : '';
      const head = el('header', 'nws-head'); head.append(el('strong', 'nws-title', msg.title || ''));
      const x = el('button', 'nws-close', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Quitar el panel'); x.addEventListener('click', hide); head.append(x);
      box.append(head, render(msg));
      box.hidden = false; document.body.classList.add('panel');
      box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
      timer = setTimeout(hide, msg.kind === 'papel' || msg.kind === 'fusible' || msg.kind === 'ranking' ? 180000 : msg.kind === 'cripto' ? (msg.stage === 'listo' ? 180000 : 240000) : ['board', 'route', 'chargers', 'brief', 'agenda', 'mail', 'files', 'web', 'conexion', 'salud'].includes(msg.kind) ? 120000 : 45000); // son consultas puntuales: se van solas (el tablero dura mas)
    },
    hide,
    get active() { return !box.hidden; },
    /** Que panel esta en pantalla (finance, status, usage, board, route, chargers). */
    get kind() { return box.hidden ? '' : box.dataset.kind || ''; },
    /** Fondo que pide el propio panel (el resumen del dia lleva el del clima). */
    get scene() { return box.hidden ? '' : box.dataset.scene || ''; },
  };
}
