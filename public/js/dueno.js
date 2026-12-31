// Panel privado de Javier: registro del dispositivo, cifras, interesados, conversaciones, consumo, taller y dispositivos.
const $ = (id) => document.getElementById(id);
const api = (path, opts) => fetch(new URL(`owner/${path}`, window.location.href), { credentials: 'same-origin', ...opts });
const json = async (path) => { const r = await api(path); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const fecha = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
const n = (v) => Math.round(v || 0).toLocaleString('es-CO');
const min = (v) => Math.round((v || 0) / 60);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const short = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1).replace('.0', '') + ' M' : v >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace('.0', '') + ' mil' : String(Math.round(v)));

/**
 * Barras por dia (apiladas si hay varias series). Un solo eje; con dos o mas series lleva leyenda; al pasar el cursor
 * muestra el valor de ese dia. labels: fechas AAAA-MM-DD en orden. series: [{name, values}].
 */
function barChart(box, labels, series, unit = '') {
  const W = 640, H = 220, L = 44, R = 8, T = 10, B = 24, pw = W - L - R, ph = H - T - B;
  const totals = labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0));
  const peak = Math.max(...totals, 0);
  box.replaceChildren();
  if (!peak) { box.append(el('p', { className: 'muted', textContent: 'Sin datos todavía.' })); return; }
  // Escala con marcas redondas (1, 2 o 5 por una potencia de 10) y como mucho 5 divisiones.
  const mag = Math.pow(10, Math.floor(Math.log10(peak))), tick = [1, 2, 5, 10].map((m) => m * mag).find((s) => peak / s <= 5), ticks = Math.max(1, Math.ceil(peak / tick)), top = ticks * tick;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': series.map((s) => s.name).join(', ') });
  for (let g = 0; g <= ticks; g++) {
    const y = T + ph - (ph * g) / ticks;
    root.append(svg('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'gridline' }));
    const t = svg('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }); t.textContent = short(tick * g); root.append(t);
  }
  const slot = pw / labels.length, bw = Math.max(2, Math.min(26, slot - 2));
  const tip = el('div', { className: 'tip', hidden: true });
  labels.forEach((label, i) => {
    const x = L + slot * i + (slot - bw) / 2;
    let y = T + ph;
    const live = series.map((s, k) => ({ k, v: s.values[i] || 0 })).filter((s) => s.v > 0);
    live.forEach((s, idx) => {
      const h = Math.max(1, (s.v / top) * ph - (idx < live.length - 1 ? 2 : 0)); // 2 px de separacion entre tramos
      y -= h;
      const last = idx === live.length - 1, r = last ? Math.min(4, bw / 2, h) : 0;
      root.append(svg('path', { d: `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${y + h} Z`, fill: COLORS[s.k] }));
      if (!last) y -= 2;
    });
    const every = Math.ceil(labels.length / 8), lastI = labels.length - 1;
    if (i === lastI || (i % every === 0 && lastI - i >= every)) { // la ultima fecha siempre; las demas, espaciadas y sin encimarse con ella
      const t = svg('text', { x: x + bw / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }); t.textContent = label.slice(8) + '/' + label.slice(5, 7); root.append(t);
    }
    const hit = svg('rect', { x: L + slot * i, y: T, width: slot, height: ph, fill: 'transparent' }); // zona de cursor mas grande que la barra
    hit.addEventListener('pointerenter', () => {
      tip.textContent = `${label.slice(8)}/${label.slice(5, 7)} · ` + (series.length > 1 ? series.map((s) => `${s.name}: ${n(s.values[i])}`).join(' · ') : n(totals[i])) + (unit ? ` ${unit}` : '');
      tip.style.left = `${((L + slot * i + slot / 2) / W) * 100}%`; tip.style.top = `${((T + ph - (totals[i] / top) * ph) / H) * 100}%`; tip.hidden = false;
    });
    hit.addEventListener('pointerleave', () => { tip.hidden = true; });
    root.append(hit);
  });
  box.append(root, tip);
  if (series.length > 1) box.append(el('div', { className: 'legend' }, ...series.map((s, k) => el('span', {}, el('i', { style: `background:${COLORS[k]}` }), s.name))));
}

/** Barras horizontales para comparar categorias (estado, origen, interes), con el valor escrito al lado. */
function hbars(box, rows, label = (k) => k) {
  const peak = Math.max(...rows.map((r) => r.n), 1);
  box.replaceChildren(...(rows.length ? rows.map((r) => el('div', { className: 'hbar' }, el('span', { textContent: label(r.k) }), el('div', { style: `width:${Math.max(1, (r.n / peak) * 100)}%` }), el('b', { textContent: n(r.n) })))
    : [el('p', { className: 'muted', textContent: 'Sin datos todavía.' })]));
}
const pretty = (k) => String(k).replace(/_/g, ' ').replace(/^formulario:/, 'formulario · ').replace(/^./, (c) => c.toUpperCase());
const SOURCE = (k) => (k === 'sin dato' ? 'Sin dato (anteriores)' : k === 'voz' ? 'Conversación en el sitio' : k === 'llamada' ? 'Llamada de WhatsApp' : pretty(k));

// ---------- pestañas ----------
const loaders = { resumen: loadSummary, interesados: loadLeads, visitas: loadVisits, portafolio: loadCases, imagenes: loadImages, demos: loadDemos, avatares: loadAvatars, conexiones: loadConnections, catalogo: loadCatalog, aprobaciones: loadApprovals, autonomia: loadPolicy, bitacora: loadActions, decisiones: loadDecisions, conversaciones: loadConversations, consumo: loadUsage, taller: loadProjects, creados: loadMade, conocimiento: loadKnow, memoria: loadMemory, ideas: loadIdeas, rutinas: loadRoutines, misiones: loadMissions, cripto: loadCripto, charlas: loadTalks, adk: loadAdk, dispositivos: loadDevices };
function show(tab) {
  if (!loaders[tab]) tab = 'resumen';
  for (const b of $('tabs').querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  const now = $('tabs').querySelector(`[data-tab="${tab}"]`); if ($('here') && now) $('here').textContent = now.firstChild.textContent.trim(); // en celular, el nombre de la sección va en la barra
  menu(false);
  for (const v of document.querySelectorAll('[data-view]')) v.hidden = v.dataset.view !== tab;
  try { history.replaceState(null, '', `#${tab}`); } catch { /* sin historial */ }
  loaders[tab]().catch((e) => console.warn('panel:', e.message));
}
/** Menú del celular: abrir o cerrar. Se cierra al elegir una sección, con Escape o al tocar fuera. */
function menu(open) {
  const btn = $('menu-btn'), rail = btn?.closest('.rail'); if (!btn || !rail) return;
  rail.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); btn.setAttribute('aria-label', open ? 'Cerrar el menú' : 'Abrir el menú');
}
$('menu-btn')?.addEventListener('click', () => menu($('menu-btn').getAttribute('aria-expanded') !== 'true'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('menu-btn')?.getAttribute('aria-expanded') === 'true') { menu(false); $('menu-btn').focus(); } });
document.addEventListener('click', (e) => { if ($('menu-btn')?.getAttribute('aria-expanded') === 'true' && !e.target.closest('.rail')) menu(false); });
/** Contador de pendientes junto al nombre de una sección del menú (vacío = sin pendientes). */
const badge = (tab, count) => { const b = document.querySelector(`[data-count="${tab}"]`); if (b) b.textContent = count > 0 ? String(count) : ''; if ($('menu-dot')) $('menu-dot').hidden = ![...document.querySelectorAll('[data-count]')].some((x) => x.textContent); };
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (loaders[t] && document.querySelector(`[data-view="${t}"]`).hidden) show(t); });
$('tabs').addEventListener('click', (ev) => { const t = ev.target.closest('button[data-tab]'); if (t) show(t.dataset.tab); });

async function refresh() {
  const st = await (await api('status')).json();
  if (!st.enabled) { $('register').hidden = false; $('msg').textContent = 'El modo dueño está desactivado en el servidor.'; $('form').hidden = true; return; }
  $('register').hidden = st.registered; $('panel').hidden = !st.registered;
  if (!st.registered) return;
  $('me').textContent = `Este dispositivo está autorizado como "${st.device}".`;
  json('summary').then((s) => { $('db').textContent = s.db === 'postgres' ? 'PostgreSQL' : 'SQLite (falta DATABASE_URL)'; }).catch(() => undefined);
  show(location.hash.slice(1));
}

// ---------- resumen ----------
/**
 * "Necesita tu atención": lo que espera una decisión de Javier, junto en un solo lugar y con lo más antiguo primero.
 * No agrega datos nuevos: lee las mismas rutas que cada sección. Si una falla, esa parte se omite.
 */
async function drawAttention(sum) {
  const hour = new Date().getHours();
  $('hello').textContent = `${hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches'}, Javier`;
  const items = [], go = (tab) => () => show(tab), ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} día${Math.round(m / 1440) === 1 ? '' : 's'}`; };
  const cop = (v) => `$${Number(v).toLocaleString('es-CO')}`;
  const [av, ap] = await Promise.all([json('avatares').catch(() => null), json('approvals').catch(() => null)]);
  for (const a of av?.items || []) {
    if (a.state === 'PENDIENTE_VALIDACION') items.push({ at: a.updated_at, tone: 'warn', chip: 'Pago por revisar', title: `${a.name || 'Un cliente'} envió un comprobante de ${cop(a.price)}`, meta: `Avatar personalizado · ${ago(a.updated_at)} · revisa tu cuenta antes de aprobar`, action: 'Revisar', primary: true, run: go('avatares') });
    else if (a.state === 'ERROR_GENERACION') items.push({ at: a.updated_at, tone: 'bad', chip: 'Error al generar', title: `No se pudo crear el avatar de ${a.name || 'un cliente'}`, meta: `Ya pagó · ${ago(a.updated_at)} · puedes reintentar o pedirle otra foto`, action: 'Abrir', run: go('avatares') });
    else if (a.state === 'COMPLETADO' && a.wa_status && a.wa_status !== 'enviada' && a.wa_status !== 'simulada') items.push({ at: a.wa_at || a.updated_at, tone: 'info', chip: 'Aviso sin enviar', title: `${a.name || 'Un cliente'} no ha recibido el WhatsApp de su avatar`, meta: a.wa_status, action: 'Abrir', run: go('avatares') });
  }
  if (av) badge('avatares', av.items.filter((a) => a.state === 'PENDIENTE_VALIDACION').length);
  for (const a of ap?.pending || []) items.push({ at: a.created_at, tone: 'info', chip: 'Aprobación', title: `${ap.kinds?.[a.kind]?.label || a.kind} → ${a.contact.includes('@') ? a.contact : '+' + a.contact}`, meta: `Pendiente ${ago(a.created_at)}`, action: 'Decidir', run: go('aprobaciones') });
  if (sum.pending > 0) items.push({ at: '', tone: 'bad', chip: 'Esperando hace días', title: `${n(sum.pending)} interesado${sum.pending === 1 ? '' : 's'} sin contactar`, meta: 'Dejaron sus datos y nadie les ha escrito', action: 'Abrir', run: go('interesados') });
  const down = Object.entries(sum.services || {}).filter(([, st]) => !st.ok);
  for (const [name, st] of down) items.push({ at: '', tone: 'bad', chip: 'Servicio caído', title: `${name} no responde`, meta: st.detail || 'Revisa su clave o su estado', action: 'Ver', run: () => $('services').scrollIntoView({ block: 'center' }) });
  items.sort((a, b) => (a.at || '9').localeCompare(b.at || '9'));
  $('hello-sub').textContent = `${new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase())}. ${items.length ? `${items.length === 1 ? 'Una cosa espera' : `${items.length} cosas esperan`} una decisión tuya.` : 'No hay nada esperando una decisión tuya.'}`;
  $('todo-note').textContent = items.length > 1 ? 'Lo más antiguo primero' : '';
  $('todo').replaceChildren(...(items.length ? items.slice(0, 12).map((it) => {
    const b = el('button', { type: 'button', className: it.primary ? 'small primary' : 'small', textContent: it.action }); b.addEventListener('click', it.run);
    return el('li', {}, el('span', { className: `chip ${it.tone}`, textContent: it.chip }), el('div', {}, el('strong', { textContent: it.title }), el('span', { className: 'meta', textContent: it.meta })), b);
  }) : [el('li', { className: 'empty', textContent: 'Todo al día. Aquí aparecen los pagos por revisar, las aprobaciones y los interesados que llevan días esperando.' })]));
  const known = Object.keys(sum.services || {}).length;
  $('svc-line').replaceChildren(el('span', { className: `dot ${!known ? 'unknown' : down.length ? 'bad' : ''}` }), !known ? 'Servicios aún sin comprobar' : down.length ? `${down.length} servicio${down.length === 1 ? '' : 's'} sin responder` : 'Todos los servicios responden');
}
let summary = null;
async function loadSummary() {
  json('misiones').then((d) => { const t = document.querySelector('[data-tab="misiones"]'); if (t) t.hidden = !d.enabled; badge('misiones', (d.missions || []).filter((m) => m.status === 'esperando_usuario').length); }).catch(() => {}); // la sección solo existe con las misiones encendidas
  json('cripto/analisis').then((d) => { const t = document.querySelector('[data-tab="cripto"]'); if (t) t.hidden = !d.enabled; badge('cripto', (d.items || []).filter((a) => a.review && !a.reviewed_at).length); }).catch(() => {}); // la sección solo existe con el modo cripto
  summary = await json('summary');
  const s = summary.stats, nuevo = s.byStatus.find((r) => r.k === 'nuevo')?.n || 0, last7 = s.days.slice(-7).reduce((a, d) => a + d.leads, 0);
  const tile = (value, label) => el('div', { className: 'tile' }, el('b', { textContent: value }), el('span', { textContent: label }));
  $('tiles').replaceChildren(
    tile(n(s.total), 'Interesados en total'), tile(n(nuevo), 'Sin contactar'), tile(n(summary.pending), 'Esperando hace días'), tile(n(last7), 'Interesados en 7 días'),
    tile(n(s.conversations), 'Conversaciones guardadas, 30 días'), tile(`${n(s.talkSeconds / 60)} min`, 'Tiempo conversado, 30 días'),
    ...(summary.workshop.enabled ? [tile(n(summary.workshop.projects), 'Proyectos del taller')] : []));
  $('features').replaceChildren('Funciones: ', ...Object.entries(summary.features || {}).flatMap(([name, on], i) => [i ? ' · ' : '', el('span', { style: `color:${on ? 'var(--ok)' : 'var(--warn)'}`, textContent: `${on ? '✓' : '✗'} ${name}${on ? '' : ' (falta su clave)'}` })]));
  const sv = Object.entries(summary.services || {});
  $('services').replaceChildren(sv.length ? 'Servicios: ' : 'Servicios: aún sin comprobar (la primera revisión tarda unos segundos).', ...sv.flatMap(([name, st], i) => [i ? ' · ' : '', el('span', { style: `color:${st.ok ? 'var(--ok)' : 'var(--bad-ink)'}`, title: st.detail || '', textContent: `${st.ok ? '✓' : '✗'} ${name}${st.detail && (!st.ok || /saldo/i.test(name)) ? ` (${st.detail})` : ''}` })]),
    summary.alerts ? '' : ' · Los avisos por Telegram están apagados (falta configurarlo).');
  drawFunnel(summary.funnel, summary.reports);
  badge('aprobaciones', summary.approvals); badge('interesados', summary.pending); // que se note al entrar al panel
  void drawAttention(summary);
  barChart($('ch-leads'), s.days.map((d) => d.day), [{ name: 'Interesados', values: s.days.map((d) => d.leads) }], 'interesados');
  hbars($('by-status'), s.byStatus, pretty); hbars($('by-source'), s.bySource, SOURCE); hbars($('by-interest'), s.byInterest, pretty);
}

/**
 * Embudo: una barra por paso, todas medidas contra el total de conversaciones (el porcentaje va escrito al lado).
 * Los pasos no son uno dentro de otro (se puede dejar datos sin hacer la demostracion); por eso la segunda tarjeta
 * compara, entre quienes mostraron interes, cuantos dejaron datos con y sin demostracion, y con y sin caso contado.
 */
function drawFunnel(f, reports) {
  const pc = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const bar = (label, value, total, of, color) => el('div', { className: 'hbar', title: `${n(value)} de ${n(total)}` }, el('span', { textContent: label }),
    el('div', { style: `width:${total ? Math.max(1, (value / total) * 100) : 1}%;background:${color}` }), el('b', {}, of ? (total ? `${n(value)} de ${n(total)}` : 'ninguna aún') : n(value), el('small', { className: 'muted', textContent: total ? `${pc(value, total)} %` : '' })));
  if (!f || !f.conversations) {
    $('funnel').replaceChildren(el('p', { className: 'muted', textContent: 'Todavía no hay conversaciones con visitantes registradas (se cuentan desde esta versión).' }));
    $('funnel-note').textContent = ''; $('funnel-split').replaceChildren(el('p', { className: 'muted', textContent: 'Sin datos todavía.' })); return;
  }
  const t = f.conversations;
  $('funnel').replaceChildren(bar('Conversaciones', t, t, false, 'var(--s1)'), bar('Mostraron interés', f.interested, t, false, 'var(--s1)'), bar('Se les ofreció la demostración', f.demoOffered, t, false, 'var(--s1)'),
    bar('Hicieron la demostración', f.demoDone, t, false, 'var(--s1)'), bar('Dejaron sus datos', f.leads, t, false, 'var(--s1)'));
  $('funnel-note').textContent = `Porcentajes sobre las ${n(t)} conversaciones${f.calls || f.chats ? ` (${[f.calls ? `${n(f.calls)} llamadas de WhatsApp` : '', f.chats ? `${n(f.chats)} chats de WhatsApp` : ''].filter(Boolean).join(' y ')})` : ''}.` + (reports ? '' : ' El análisis está apagado (VISIT_REPORTS=0): "mostraron interés" solo cuenta a quienes hicieron la demostración o dejaron datos.');
  const pair = (title, s, withLabel, withoutLabel) => [el('small', { textContent: title }), bar(withLabel, s.withLeads, s.withN, true, 'var(--s3)'), bar(withoutLabel, s.withoutLeads, s.withoutN, true, 'var(--s4)')];
  $('funnel-split').replaceChildren(...pair('Demostración en vivo', f.demo, 'Con demostración', 'Sin demostración'), ...pair('Caso del portafolio', f.cases, 'Con un caso contado', 'Sin caso'),
    ...(f.interested < 20 ? [el('small', { textContent: `Con ${n(f.interested)} ${f.interested === 1 ? 'conversación' : 'conversaciones'} con interés todavía es pronto para sacar conclusiones.` })] : []));
}

// ---------- visitas ----------
let visits = [];
async function loadVisits() { ({ visits } = await json('visits')); drawVisits(); }
function drawVisits() {
  const all = $('visit-all').checked, rows = visits.filter((v) => all || Number(v.interested));
  $('visit-count').textContent = `(${rows.length}${rows.length !== visits.length ? ` de ${visits.length}` : ''})`;
  const tag = (text, on = true) => (on ? el('span', { className: 'tag', textContent: text }) : null);
  const lines = (label, text) => (text ? el('div', {}, el('small', { textContent: `${label}: ` }), text.split(' | ').join(' · ')) : null);
  $('visit-list').replaceChildren(...(rows.length ? rows.map((v) => {
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Borrar' });
    del.addEventListener('click', async () => { if (del.dataset.sure) { await api(`visits/${v.id}`, { method: 'DELETE' }); loadVisits(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Toca otra vez'; } });
    return el('li', {},
      el('div', { className: 'row' }, el('strong', { textContent: v.kind === 'llamada' ? 'Llamada de WhatsApp' : v.kind === 'whatsapp' ? 'Chat de WhatsApp' : 'Conversación en el sitio' }), tag(pretty(v.interest), !!v.interest), tag('Dejó sus datos', !!Number(v.lead)),
        tag(Number(v.demo_done) ? 'Hizo la demostración' : 'Demostración ofrecida', !!Number(v.demo_done) || !!Number(v.demo_offered)), tag('Caso del portafolio', !!Number(v.cases)), tag('Sin interés', !Number(v.interested))),
      el('small', { textContent: `${fecha(v.at)} · ${v.seconds < 90 ? `${v.seconds} s` : `${min(v.seconds)} min`} · ${v.turns} ${v.turns === 1 ? 'intervención' : 'intervenciones'} de la persona` }),
      v.summary ? el('div', { textContent: v.summary }) : el('div', { className: 'muted', textContent: 'Sin resumen.' }), lines('Preguntó', v.asked), lines('Dudas u objeciones', v.objections), el('div', { className: 'row' }, del));
  }) : [el('p', { className: 'muted', textContent: visits.length ? 'Ninguna mostró interés todavía. Marca la casilla para verlas todas.' : 'Todavía no hay visitas registradas.' })]));
}
$('visit-all').addEventListener('change', drawVisits);

// ---------- portafolio ----------
let cases = [], editing = null;
const CASE_FIELDS = { title: 'case-title', sector: 'case-sector', client: 'case-client', problem: 'case-problem', solution: 'case-solution', result: 'case-result', tech: 'case-tech', link: 'case-link' };
/** Reduce la foto a 1600 px de lado mayor y la pasa a JPEG, para que suba rapido y no pese en la pantalla del avatar. */
async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no se pudo preparar la foto'))), 'image/jpeg', 0.86));
}
async function sendOk(res) { if (res.ok) return res.json(); const e = await res.json().catch(() => ({})); throw new Error(e.message || `el servidor respondió ${res.status}`); }
function editCase(c) {
  editing = c;
  for (const [k, id] of Object.entries(CASE_FIELDS)) $(id).value = c ? c[k] || '' : '';
  $('case-visible').checked = c ? c.visible : true; $('case-photo').value = ''; $('case-msg').textContent = '';
  $('case-form-title').textContent = c ? `Editar: ${c.title}` : 'Agregar un caso'; $('case-save').textContent = c ? 'Guardar cambios' : 'Guardar caso'; $('case-cancel').hidden = !c;
  if (c) $('case-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function loadCases() {
  ({ cases } = await json('portfolio'));
  $('case-count').textContent = `(${cases.length}${cases.some((c) => !c.visible) ? `, ${cases.filter((c) => !c.visible).length} ocultos` : ''})`;
  const part = (label, text) => (text ? el('div', {}, el('small', { textContent: `${label}: ` }), text) : null);
  $('case-list').replaceChildren(...(cases.length ? cases.map((c) => {
    const edit = el('button', { type: 'button', className: 'small', textContent: 'Editar' }); edit.addEventListener('click', () => editCase(c));
    const hide = el('button', { type: 'button', className: 'small', textContent: c.visible ? 'Ocultar' : 'Mostrar' });
    hide.addEventListener('click', async () => { await api(`portfolio/${c.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visible: !c.visible }) }); loadCases(); });
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Borrar' });
    del.addEventListener('click', async () => { if (del.dataset.sure) { await api(`portfolio/${c.id}`, { method: 'DELETE' }); if (editing?.id === c.id) editCase(null); loadCases(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Toca otra vez'; } });
    const noPhoto = !c.image ? null : el('button', { type: 'button', className: 'small', textContent: 'Quitar foto' });
    noPhoto?.addEventListener('click', async () => { await api(`portfolio/${c.id}/image`, { method: 'DELETE' }); loadCases(); });
    const missing = [!c.problem && 'el problema', !c.solution && 'lo que hiciste', !c.result && 'el resultado'].filter(Boolean);
    return el('li', {},
      el('div', { className: 'row' }, el('strong', { textContent: c.title }), c.sector ? el('span', { className: 'tag', textContent: c.sector }) : null, el('span', { className: 'tag', textContent: c.visible ? 'El avatar lo cuenta' : 'Oculto' })),
      el('small', { textContent: `${c.client ? `Cliente: ${c.client}` : 'Cliente sin nombrar'} · actualizado ${fecha(c.updated_at)}` }),
      part('Problema', c.problem), part('Lo que hiciste', c.solution), part('Resultado', c.result), part('Tecnologías', c.tech),
      c.link ? el('a', { href: c.link, target: '_blank', rel: 'noopener', textContent: c.link }) : null,
      missing.length ? el('span', { style: 'color:var(--warn);font-size:14px', textContent: `Le falta ${missing.join(' y ')}: el avatar lo contará incompleto.` }) : null,
      c.image ? el('img', { className: 'case-photo', src: c.image, alt: `Foto de ${c.title}`, loading: 'lazy' }) : null,
      el('div', { className: 'row' }, edit, hide, noPhoto, del));
  }) : [el('p', { className: 'muted', textContent: 'Todavía no hay casos. Con tres o cuatro el avatar ya puede mostrar lo que haces en vez de solo describirlo.' })]));
}
$('case-cancel').addEventListener('click', () => editCase(null));
$('case-form').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const msg = $('case-msg'); msg.textContent = ''; $('case-save').disabled = true;
  try {
    const body = { visible: $('case-visible').checked }; for (const [k, id] of Object.entries(CASE_FIELDS)) body[k] = $(id).value;
    const saved = await sendOk(await api(editing ? `portfolio/${editing.id}` : 'portfolio', { method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    const file = $('case-photo').files[0];
    let photo = '';
    if (file) try { await sendOk(await api(`portfolio/${saved.id}/image`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: await shrink(file) })); }
      catch (e) { photo = /decod/i.test(e.message) ? 'el archivo no es una imagen que el navegador pueda abrir' : e.message; }
    editCase(null); await loadCases();
    if (photo) msg.textContent = `El caso se guardó, pero la foto no: ${photo}. Puedes subirla de nuevo con Editar.`;
  } catch (e) { msg.textContent = `No se guardó: ${e.message}`; }
  $('case-save').disabled = false;
});

// ---------- interesados ----------
let leads = [], statuses = [], scoring = null;
async function loadLeads() {
  ({ statuses, leads, scoring } = await json('leads'));
  const fill = (sel, values, label) => { const keep = sel.value; sel.replaceChildren(sel.firstElementChild, ...values.map((v) => el('option', { value: v, textContent: label(v) }))); sel.value = keep; };
  fill($('lead-status'), statuses, pretty); fill($('lead-source'), [...new Set(leads.map((l) => l.source || 'sin dato'))], SOURCE);
  drawLeads(); loadOptouts(); drawScoring();
}
/** Los puntos de la calificación, editables: base y umbrales, lo que suma, lo que resta y los plazos. */
function drawScoring() {
  $('score-tune').hidden = !scoring; if (!scoring) return;
  const a = scoring.accuracy; $('score-acc').textContent = !a || !a.marked ? '' : a.enough ? `· marcaste ${a.marked}: ${Math.round((a.ok / a.marked) * 100)} % estaban bien` : `· llevas ${a.marked} marcadas (${a.ok} bien); con ${a.needed} se puede hablar de un porcentaje`;
  const field = (st) => {
    const input = el('input', { type: 'number', min: st.min, max: st.max, step: 1, value: st.value, ariaLabel: st.label });
    input.addEventListener('change', async () => { try { await patchSetting(st.key, Number(input.value)); $('score-msg').textContent = ''; await loadLeads(); } catch (e) { $('score-msg').textContent = `No se guardó «${st.label}»: ${e.message}.`; input.value = st.value; } });
    return el('label', {}, el('span', { textContent: st.label.replace(/^(Suma|Resta): /, '') }), input, st.hint ? el('small', { textContent: st.hint }) : null);
  };
  const open = $('score-tune').open, groups = [['Base y niveles', (s) => /\.(base|caliente|tibio)$/.test(s.key)], ['Suma', (s) => s.label.startsWith('Suma')], ['Resta', (s) => s.label.startsWith('Resta')], ['Plazos (días)', (s) => /\.dias_/.test(s.key)]];
  $('score-fields').replaceChildren(...groups.map(([title, test]) => el('fieldset', {}, el('legend', { textContent: title }), ...(scoring.settings || []).filter(test).map(field))));
  $('score-tune').open = open;
}
async function loadOptouts() {
  const { optouts } = await json('optouts');
  $('optout-count').textContent = `(${optouts.length})`;
  $('optout-list').replaceChildren(...optouts.map((o) => {
    const lift = el('button', { type: 'button', className: 'small', textContent: 'Quitar marca' });
    lift.addEventListener('click', async () => { if (lift.dataset.sure) { await api(`optouts/${o.id}`, { method: 'DELETE' }); loadLeads(); } else { lift.dataset.sure = '1'; lift.textContent = '¿Seguro? Podrá volver a ser contactado. Toca otra vez'; } });
    return el('li', {}, el('div', { className: 'row' }, el('strong', { textContent: o.contact.includes('@') ? o.contact : '+' + o.contact }), el('span', { className: 'tag', textContent: o.marked_by === 'javier' ? 'Marcado por ti' : 'Lo pidió' })),
      el('small', { textContent: `${fecha(o.at)} · ${o.source}` }), o.evidence ? el('div', { textContent: `«${o.evidence}»` }) : null, el('div', { className: 'row' }, lift));
  }));
}
$('optout-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const r = await api('optouts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact: $('optout-contact').value, note: $('optout-note').value }) });
  const d = await r.json().catch(() => ({}));
  $('optout-msg').textContent = !r.ok ? (d.error || 'No se pudo marcar.') : d.added ? 'Marcado.' : 'Ese contacto ya estaba marcado.';
  if (r.ok) { $('optout-contact').value = ''; $('optout-note').value = ''; loadLeads(); }
});
/** «¿Está bien este puntaje?»: tu opinión queda guardada con el puntaje de ese momento, para medir después cuánto acierta la tabla. */
function opine(l) {
  const cur = l.ratingMark?.mark || '', send = async (mark) => { const r = await api(`leads/${l.id}/calificacion`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mark }) }); if (r.ok) loadLeads(); };
  const btn = (mark, text) => { const b = el('button', { type: 'button', className: `small${cur === mark ? ' on' : ''}`, textContent: text, ariaPressed: String(cur === mark) }); b.addEventListener('click', () => send(cur === mark ? '' : mark)); return b; };
  return el('div', { className: 'row opine' }, el('small', { className: 'muted', textContent: cur ? `Lo marcaste el ${fecha(l.ratingMark.at)} (tenía ${l.ratingMark.score}):` : '¿Te parece bien este puntaje?' }), btn('bien', 'Está bien'), btn('mal', 'No coincide'));
}
function drawLeads() {
  const q = $('lead-q').value.trim().toLowerCase(), st = $('lead-status').value, src = $('lead-source').value;
  const lv = $('lead-level').value, byScore = $('lead-order').value === 'puntos';
  const rows = leads.filter((l) => (!st || l.status === st) && (!lv || l.rating?.level === lv) && (!src || (l.source || 'sin dato') === src) && (!q || `${l.name} ${l.contact} ${l.company} ${l.detail} ${l.notes}`.toLowerCase().includes(q)));
  // Por puntaje: los calificados de mayor a menor; los que no se califican (cliente, descartado, no contactar) van al final.
  if (byScore) rows.sort((a, b) => (b.rating?.score ?? -1) - (a.rating?.score ?? -1) || Date.parse(b.created_at) - Date.parse(a.created_at));
  $('lead-count').textContent = `(${rows.length}${rows.length !== leads.length ? ` de ${leads.length}` : ''})`;
  $('lead-list').replaceChildren(...(rows.length ? rows.map((l) => {
    const save = (patch) => api(`leads/${l.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
    const sel = el('select', {}, ...statuses.map((s) => el('option', { value: s, textContent: pretty(s), selected: s === l.status })));
    sel.addEventListener('change', async () => { await save({ status: sel.value }); l.status = sel.value; });
    const notes = el('textarea', { placeholder: 'Notas', value: l.notes || '' });
    notes.addEventListener('change', async () => { await save({ notes: notes.value }); l.notes = notes.value; });
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Borrar' });
    del.addEventListener('click', async () => { if (del.dataset.sure) { await api(`leads/${l.id}`, { method: 'DELETE' }); loadLeads(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Toca otra vez'; } });
    // Calificación: nivel y puntos, con el desglose de qué sumó y qué restó (el puntaje ordena y sugiere; no hace nada solo).
    const r = l.rating, LEVEL = { caliente: ['Caliente', 'bad'], tibio: ['Tibio', 'warn'], frio: ['Frío', 'info'], cliente: ['Cliente', 'ok'], descartado: ['Descartado', ''], no_contactar: ['Sin calificar', ''] }[r?.level] || null;
    const chip = LEVEL ? el('span', { className: `chip ${LEVEL[1]}`, textContent: r.score === null ? LEVEL[0] : `${LEVEL[0]} · ${r.score}` }) : null;
    const why = r && r.score !== null ? el('details', { className: 'why' }, el('summary', { textContent: r.items.length ? `Por qué ${r.score} puntos` : `${r.score} puntos: solo la base` }),
      el('ul', {}, el('li', {}, el('span', { textContent: 'Base' }), el('b', { textContent: String(scoring?.base ?? '') })), ...r.items.map((i) => el('li', { className: i.points > 0 ? 'up' : 'down' }, el('span', { textContent: `${i.label}${i.at ? ` · ${fecha(i.at)}` : ''}` }), el('b', { textContent: `${i.points > 0 ? '+' : '−'}${Math.abs(i.points)}` })))),
      opine(l)) : null;
    return el('li', {},
      el('div', { className: 'row' }, el('strong', { textContent: l.name + (l.company ? ` — ${l.company}` : '') }), chip, l.blocked ? el('span', { className: 'tag', style: 'background:rgba(217,89,38,.3)', textContent: 'No contactar' }) : null, l.quote_at ? el('span', { className: 'tag', style: 'background:rgba(201,133,0,.35)', textContent: 'Pidió precio' }) : null, el('span', { className: 'tag', textContent: pretty(l.interest) }), el('span', { className: 'tag', textContent: SOURCE(l.source || 'sin dato') })),
      el('small', { textContent: `${l.contact} · ${fecha(l.created_at)} · #${l.id}` }),
      l.status === 'nuevo' && Date.now() - Date.parse(l.created_at) > 2 * 86400000 ? el('span', { style: 'color:var(--warn);font-size:14px', textContent: `Sin contactar hace ${Math.floor((Date.now() - Date.parse(l.created_at)) / 86400000)} días` }) : null,
      l.detail ? el('div', { textContent: l.detail }) : null, why, el('div', { className: 'row' }, sel, del), notes);
  }) : [el('p', { className: 'muted', textContent: leads.length ? 'Ninguno coincide con el filtro.' : 'Todavía no hay interesados.' })]));
}
for (const id of ['lead-q', 'lead-status', 'lead-source', 'lead-level', 'lead-order']) $(id).addEventListener('input', drawLeads);

// ---------- conversaciones ----------
async function loadConversations() {
  const { conversations } = await json('conversations');
  $('conv-count').textContent = `(${conversations.length})`;
  $('conv-note').textContent = 'Llamadas de WhatsApp que atendió el avatar. Las conversaciones del sitio solo se guardan si activas SAVE_CONVERSATIONS=1.';
  $('conv-list').replaceChildren(...(conversations.length ? conversations.map((c) => {
    const body = el('pre', { hidden: true }), open = el('button', { type: 'button', className: 'small', textContent: 'Ver transcripción' });
    open.addEventListener('click', async () => {
      if (!body.textContent) body.textContent = (await json(`conversations/${c.id}`)).transcript || '(sin texto reconocido)';
      body.hidden = !body.hidden; open.textContent = body.hidden ? 'Ver transcripción' : 'Ocultar';
    });
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Borrar' });
    del.addEventListener('click', async () => { if (del.dataset.sure) { await api(`conversations/${c.id}`, { method: 'DELETE' }); loadConversations(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Toca otra vez'; } });
    return el('li', {},
      el('div', { className: 'row' }, el('strong', { textContent: c.who || 'Sin nombre' }), el('span', { className: 'tag', textContent: c.kind === 'llamada' ? 'Llamada de WhatsApp' : c.kind === 'whatsapp' ? 'Chat de WhatsApp' : 'Sitio' })),
      el('small', { textContent: `${fecha(c.at)} · ${c.seconds < 90 ? `${c.seconds} s` : `${min(c.seconds)} min`} · ${c.turns} ${c.turns === 1 ? 'intervención' : 'intervenciones'} de la persona` }),
      el('div', { className: 'row' }, open, del), body);
  }) : [el('p', { className: 'muted', textContent: 'Todavía no hay conversaciones guardadas.' })]));
}

// ---------- consumo ----------
async function loadUsage() {
  const { days } = await json('usage');
  const asc = [...days].reverse(), labels = asc.map((d) => d.day), col = (f) => asc.map(f);
  barChart($('ch-listen'), labels, [{ name: 'Conversando', values: col((d) => Math.max(0, (d.deepgram_s || 0) - (d.deepgram_susp_s || 0)) / 60) }, { name: 'Suspendido', values: col((d) => (d.deepgram_susp_s || 0) / 60) }, { name: 'Respaldo OpenAI', values: col((d) => (d.openai_stt_s || 0) / 60) }], 'min');
  barChart($('ch-tokens'), labels, [{ name: 'Desde caché', values: col((d) => d.deepseek_cache || 0) }, { name: 'Sin caché', values: col((d) => Math.max(0, (d.deepseek_in || 0) - (d.deepseek_cache || 0))) }], 'tokens');
  barChart($('ch-voice'), labels, [{ name: 'Caracteres de voz', values: col((d) => d.eleven_chars || 0) }], 'caracteres');
  barChart($('ch-claude'), labels, [{ name: 'Minutos de Claude Code', values: col((d) => (d.claude_s || 0) / 60) }], 'min');
  const cols = [
    ['Día', (d) => d.day], ['Conversaciones', (d) => n(d.sesiones)], ['Escucha (min)', (d) => min(d.deepgram_s)], ['Suspendido (min)', (d) => min(d.deepgram_susp_s)], ['Escucha OpenAI (min)', (d) => min((d.openai_stt_s || 0) + (d.openai_stt_pre_s || 0))],
    ['Modelo: llamadas', (d) => n((d.deepseek_calls || 0) + (d.deepseek_sin_dato || 0))], ['Tokens leídos', (d) => n(d.deepseek_in)],
    ['En caché', (d) => (d.deepseek_in ? Math.round(((d.deepseek_cache || 0) / d.deepseek_in) * 100) + ' %' : '')], ['Tokens escritos', (d) => n(d.deepseek_out)],
    ['Voz (caracteres)', (d) => n(d.eleven_chars)], ['Jev (decisiones)', (d) => (d.jev_calls ? `${n(d.jev_calls)} · ${n(d.jev_in)} tokens` : '')], ['Spotify', (d) => n(d.spotify_searches)], ['Tesla', (d) => n(d.tesla_calls)], ['YouTube', (d) => n(d.youtube_searches)], ['WhatsApp (respuestas)', (d) => n(d.wa_out)],
    ['Claude Code', (d) => (d.claude_jobs ? `${n(d.claude_jobs)} · ${min(d.claude_s)} min · ${(d.claude_usd || 0).toFixed(2)} USD equiv.` : '')],
    ['Estimado (USD)', (d) => (d.estimado_usd === undefined ? '' : d.estimado_usd.toFixed(2))],
  ];
  const row = (cells, tag) => el('tr', {}, ...cells.map((c) => el(tag, { textContent: c })));
  $('usage-table').replaceChildren(row(cols.map((c) => c[0]), 'th'), ...(days.length ? days.map((d) => row(cols.map((c) => c[1](d)), 'td')) : [row(['Sin datos todavía'], 'td')]));
}

// ---------- taller ----------
// ---- Autonomia: los limites dentro de los que el avatar actua solo. Cada cambio se guarda al salir del campo. ----
const MODES = { pausa: '⏸ En pausa: no hace nada por su cuenta.', simulacion: '🧪 Simulación: nada sale de verdad; la bitácora anota lo que habría hecho.', pruebas: '🔬 Pruebas: solo puede contactar a los números de prueba.', produccion: '🟢 Producción: actúa de verdad, dentro de los límites.' };
const STATUS_LABEL = { enviada: 'Enviada', simulada: 'Simulada', requiere_aprobacion: 'Espera aprobación', rechazada: 'Rechazada por ti', bloqueada: 'Bloqueada', fallo: 'Falló' };
const CLASS_LABEL = { libre: 'Libre', autonoma: 'Sola, dentro de los límites', aprobacion: 'Siempre con tu aprobación' };
function settingField(st, after) {
  const save = async (value, input) => { try { await patchSetting(st.key, value); $('pol-msg').textContent = `Guardado: ${st.label}.`; after?.(); } catch (e) { $('pol-msg').textContent = `No se guardó «${st.label}»: ${e.message}.`; if (input.type === 'checkbox') input.checked = st.value; else input.value = st.value; } };
  let input;
  if (st.type === 'boolean') { input = el('input', { type: 'checkbox', checked: st.value }); input.addEventListener('change', () => save(input.checked, input)); return el('label', { style: 'display:grid;gap:2px' }, el('span', { className: 'row' }, input, el('strong', { textContent: st.label })), st.hint ? el('small', { textContent: st.hint }) : null); }
  if (st.type === 'number') { input = el('input', { type: 'number', min: st.min, max: st.max, step: 'any', value: st.value, style: 'width:120px' }); input.addEventListener('change', () => save(Number(input.value), input)); }
  else { input = el('input', { type: 'text', value: st.value, placeholder: st.example || '', maxLength: st.max, style: 'flex:1;min-width:150px' }); input.addEventListener('change', () => save(input.value, input)); }
  return el('label', { style: 'display:grid;gap:2px' }, el('span', { className: 'row', style: 'flex-wrap:wrap' }, el('span', { textContent: st.label, style: 'min-width:120px' }), input), st.hint ? el('small', { textContent: st.hint }) : null);
}
// ---- Catalogo de precios: lo unico que el avatar puede decir que cuesta algo ----
async function loadCatalog() {
  const { items, empty } = await json('catalog');
  $('cat-count').textContent = `(${items.length})`;
  $('cat-note').textContent = empty ? 'Está vacío: el avatar no dice ningún precio ni envía ofertas. Si le preguntan, responde que tú preparas la cotización, lo anota en el interesado y te avisa.'
    : 'El avatar solo puede decir estos precios, exactos. Para lo demás responde que tú preparas la cotización. Los cambios aplican desde la conversación siguiente.';
  $('cat-list').replaceChildren(...items.map((i) => {
    const toggle = el('button', { type: 'button', className: 'small', textContent: Number(i.active) ? 'Desactivar' : 'Activar' });
    toggle.addEventListener('click', async () => { await api(`catalog/${i.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !Number(i.active) }) }); loadCatalog(); });
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Borrar' });
    del.addEventListener('click', async () => { if (del.dataset.sure) { await api(`catalog/${i.id}`, { method: 'DELETE' }); loadCatalog(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Toca otra vez'; } });
    return el('li', {}, el('div', { className: 'row' }, el('strong', { textContent: i.name }), el('span', { className: 'tag', textContent: `${Number(i.price).toLocaleString('es-CO')} ${i.currency}${i.unit ? ' · ' + i.unit : ''}` }), Number(i.active) ? null : el('span', { className: 'tag', textContent: 'Inactivo: no lo dice' })),
      i.description ? el('small', { textContent: i.description }) : null, el('div', { className: 'row' }, toggle, del));
  }));
}
$('cat-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const r = await api('catalog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: $('cat-name').value, price: Number($('cat-price').value), currency: $('cat-currency').value, unit: $('cat-unit').value, description: $('cat-description').value }) });
  const d = await r.json().catch(() => ({}));
  $('cat-msg').textContent = r.ok ? 'Agregado.' : `No se agregó: ${d.error || 'revisa los datos'}.`;
  if (r.ok) { ev.target.reset(); loadCatalog(); }
});

// ---- Aprobaciones: lo que el avatar quiere hacer y necesita tu si. No vencen. ----
function approvalBody(a, kinds) {
  return [el('div', { className: 'row' }, el('strong', { textContent: kinds[a.kind]?.label || a.kind }), el('span', { className: 'tag', textContent: a.contact.includes('@') ? a.contact : '+' + a.contact }), a.lead_id ? el('span', { className: 'tag', textContent: `Interesado #${a.lead_id}` }) : null),
    el('small', { textContent: `Pedida el ${fecha(a.created_at)} · #${a.id}${Number(a.cost_usd) ? ` · costo estimado ${Number(a.cost_usd).toFixed(4)} USD` : ''}` }),
    el('div', {}, el('small', { textContent: 'Por qué: ' }), `${a.trigger}${a.why ? ` — ${a.why}` : ''}`), el('div', {}, el('small', { textContent: 'Texto exacto: ' }), a.content)];
}
async function loadApprovals() {
  const { pending, waiting, recent, kinds, telegram, simulation } = await json('approvals');
  $('apr-waiting-card').hidden = !waiting.length; $('apr-waiting-count').textContent = `(${waiting.length})`;
  $('apr-waiting').replaceChildren(...waiting.map((a) => { const no = el('button', { type: 'button', className: 'small danger', textContent: 'Cancelar' }); no.addEventListener('click', async () => { no.disabled = true; await api(`approvals/${a.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: 'rechazar' }) }); loadApprovals(); }); return el('li', {}, ...approvalBody(a, kinds), a.result ? el('small', { textContent: a.result }) : null, el('div', { className: 'row' }, no)); }));
  $('apr-count').textContent = `(${pending.length})`;
  badge('aprobaciones', pending.length);
  $('apr-note').textContent = (simulation ? 'Estás en modo simulación: aunque apruebes, nada sale de verdad; queda en la bitácora. ' : 'Al aprobar se vuelven a comprobar el horario, los topes y si la persona pidió no ser contactada. ')
    + (!telegram.enabled ? 'Telegram no está configurado: se decide solo aquí.' : telegram.buttons && !telegram.problem ? 'También puedes decidir con los botones del mensaje de Telegram.' : `Los botones de Telegram no están funcionando: ${telegram.problem || 'aún no arrancan'}.`);
  $('apr-pending').replaceChildren(...(pending.length ? pending.map((a) => {
    const msg = el('small', {}), yes = el('button', { type: 'button', className: 'small primary', textContent: 'Aprobar' }), no = el('button', { type: 'button', className: 'small danger', textContent: 'Rechazar' });
    const decide = async (decision) => { yes.disabled = no.disabled = true; const r = await api(`approvals/${a.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision }) }); const d = await r.json().catch(() => ({})); msg.textContent = d.text || 'No se pudo decidir.'; setTimeout(loadApprovals, 1800); };
    yes.addEventListener('click', () => decide('aprobar')); no.addEventListener('click', () => decide('rechazar'));
    return el('li', {}, ...approvalBody(a, kinds), el('div', { className: 'row' }, yes, no), msg);
  }) : [el('li', { textContent: 'No hay nada esperando tu aprobación.' })]));
  $('apr-recent').replaceChildren(...(recent.length ? recent.map((a) => el('li', {}, ...approvalBody(a, kinds),
    el('div', { className: 'row' }, el('span', { className: 'tag', textContent: a.status === 'aprobada' ? 'Aprobada' : 'Rechazada' }), el('small', { textContent: `${fecha(a.decided_at)} · desde ${a.decided_by === 'telegram' ? 'Telegram' : 'el panel'}` })), a.result ? el('small', { textContent: a.result }) : null))
    : [el('li', { textContent: 'Todavía no has decidido ninguna.' })]));
}
async function loadPolicy() {
  const { status, settings, kinds } = await json('policy');
  const t = status.today, l = status.limits;
  $('pol-mode').textContent = MODES[status.mode] || status.mode;
  $('pol-today').textContent = `Hoy: ${n(t.messages)} de ${n(l.messages)} mensajes, ${n(t.calls)} de ${n(l.calls)} llamadas, ${t.usd.toFixed(2)} de ${l.usdDay ? l.usdDay + ' USD' : 'sin tope'} · este mes ${status.month.usd.toFixed(2)} de ${l.usdMonth ? l.usdMonth + ' USD' : 'sin tope'} · ${n(t.blocked)} bloqueadas y ${n(t.pending)} a la espera de aprobación.`
    + (status.outsideHours ? ` Ahora mismo no contactaría a nadie: ${status.outsideHours}.` : '') + (status.mode === 'pruebas' && !status.testNumbers ? ' No hay números de prueba cargados: no puede contactar a nadie.' : '');
  const pick = (keys) => keys.map((k) => settings.find((s) => s.key === 'politica.' + k)).filter(Boolean);
  $('pol-switches').replaceChildren(...pick(['pausa', 'simulacion', 'produccion', 'numeros_prueba']).map((s) => settingField(s, loadPolicy)));
  $('pol-hours').replaceChildren(...settings.filter((s) => s.group === 'horario').map((s) => settingField(s, loadPolicy)));
  $('pol-tz').textContent = '(hora de Colombia, formato 08:00-18:00)';
  $('pol-limits').replaceChildren(...pick(['max_mensajes_contacto_dia', 'max_llamadas_contacto_dia', 'max_mensajes_dia', 'max_llamadas_dia', 'max_intentos_interesado', 'gasto_dia_usd', 'gasto_mes_usd', 'costo_plantilla_usd', 'recordatorio_hora']).map((s) => settingField(s, loadPolicy)));
  $('pol-kinds').replaceChildren(...Object.values(kinds).map((k) => el('li', { className: 'row' }, el('strong', { textContent: k.label }), el('span', { className: 'tag', textContent: CLASS_LABEL[k.class] }))));
}
async function loadActions() {
  const q = new URLSearchParams({ status: $('act-status').value, kind: $('act-kind').value, q: $('act-q').value, days: $('act-days').value });
  const { actions, chain, kinds } = await json(`actions?${q}`);
  const sel = $('act-kind'); if (sel.options.length === 1) sel.append(...Object.entries(kinds).map(([k, v]) => el('option', { value: k, textContent: v.label })));
  $('act-count').textContent = `(${actions.length})`;
  $('act-chain').textContent = chain.ok ? `✓ Cadena íntegra (${n(chain.rows)} filas)` : `⚠ La cadena se rompe en la fila #${chain.brokenAt}: alguien cambió la bitácora por fuera`;
  $('act-chain').style.background = chain.ok ? '' : 'rgba(217,89,38,.4)';
  $('act-list').replaceChildren(...(actions.length ? actions.map((a) => el('li', {},
    el('div', { className: 'row' }, el('strong', { textContent: kinds[a.kind]?.label || a.kind }), el('span', { className: 'tag', textContent: STATUS_LABEL[a.status] || a.status }), a.contact ? el('span', { className: 'tag', textContent: a.contact.includes('@') ? a.contact : '+' + a.contact }) : null),
    el('small', { textContent: `${fecha(a.at)} · disparador: ${a.trigger || 'sin dato'}${a.lead_id ? ` · interesado #${a.lead_id}` : ''}${Number(a.cost_usd) ? ` · ${Number(a.cost_usd).toFixed(4)} USD` : ''}${a.decisions ? ` · decisiones ${a.decisions}` : ''} · #${a.id}` }),
    el('div', { textContent: a.content }), a.reason ? el('small', { textContent: `Motivo: ${a.reason}` }) : null))
    : [el('li', { textContent: 'No hay nada en la bitácora con esos filtros.' })]));
}
for (const id of ['act-status', 'act-kind', 'act-days']) $(id).addEventListener('change', loadActions);
$('act-q').addEventListener('input', () => { clearTimeout(loadActions.t); loadActions.t = setTimeout(loadActions, 300); });

// ---- Decisiones: quien decide (Jev o DeepSeek), umbrales, modo sombra, prueba y registro ----
const PROVIDERS = { jev: 'Jev', deepseek: 'DeepSeek', defecto: 'valor por defecto' };
const showValue = (v) => (v === true ? 'sí' : v === false ? 'no' : String(v));
function answerLine(id, a) {
  const probs = a.probabilities ? ' · ' + Object.entries(a.probabilities).map(([k, p]) => `${k} ${Math.round(p * 100)} %`).join(', ') : '';
  return `${id}: ${showValue(a.value)} — ${PROVIDERS[a.by] || a.by}${a.backup ? ' (respaldo)' : ''}${a.confidence === null || a.confidence === undefined ? '' : ` · confianza ${Math.round(a.confidence * 100)} %`}${probs}${a.reference === undefined ? '' : ` · el respaldo dijo: ${showValue(a.reference)}`}`;
}
async function patchSetting(key, value) { const r = await api('settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value }) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'no se guardó'); }
async function loadDecisions() {
  const { status, decisions, route, settings, capableModel, capableProblem } = await json('decisions');
  drawRoute(status, route, settings, capableModel, capableProblem);
  $('dec-provider').textContent = status.provider === 'jev' ? `Decide Jev (${status.model}), con DeepSeek de respaldo.` : `Decide DeepSeek (${status.model}). Jev está apagado: falta JEV_API_KEY.`;
  $('dec-note').textContent = status.graded ? 'Con confianza por debajo del umbral, la pregunta se repite al respaldo. En modo sombra Jev decide sin efecto y se compara con el respaldo.'
    : 'Sin Jev no hay umbrales de confianza ni modo sombra: quedan preparados y se activan solos al configurar la clave.';
  const row = (cells, tag = 'td') => el('tr', {}, ...cells.map((c) => (c instanceof Node ? el(tag, {}, c) : el(tag, { textContent: c }))));
  $('dec-kinds').replaceChildren(row(['Decisión', 'Umbral', 'Sombra', 'Total', 'Con respaldo', 'Por defecto', 'Tiempo (mediana)', 'Coincide con el respaldo', 'Revisadas'], 'th'), ...status.kinds.map((k) => {
    const thr = el('input', { type: 'number', min: 0, max: 1, step: 0.05, value: k.threshold, disabled: !status.graded, style: 'width:80px' });
    thr.addEventListener('change', async () => { try { await patchSetting(`decisiones.umbral.${k.kind}`, Number(thr.value)); } catch (e) { thr.value = k.threshold; alertText(e.message); } });
    const sh = el('input', { type: 'checkbox', checked: k.shadowSetting, disabled: !status.graded, 'aria-label': `Modo sombra de ${k.label}` });
    sh.addEventListener('change', async () => { try { await patchSetting(`decisiones.sombra.${k.kind}`, sh.checked); } catch (e) { sh.checked = k.shadowSetting; alertText(e.message); } });
    return row([k.label, thr, sh, n(k.n), n(k.backup), n(k.defaulted), k.msMedian === null ? '' : `${n(k.msMedian)} ms (tope ${n(k.budgetMs)})`,
      k.compared ? `${n(k.agreed)} de ${n(k.compared)} (${Math.round((k.agreed / k.compared) * 100)} %)` : 'sin comparar aún', k.ok + k.bad ? `${k.ok} bien · ${k.bad} mal` : 'ninguna']);
  }));
  const sel = $('dec-test-kind'); if (!sel.options.length) sel.replaceChildren(...status.kinds.map((k) => el('option', { value: k.kind, textContent: k.label })));
  $('dec-count').textContent = `(últimas ${decisions.length})`;
  $('dec-list').replaceChildren(...(decisions.length ? decisions.map((d) => {
    let detail = {}; try { detail = JSON.parse(d.detail); } catch { /* registro dañado */ }
    const label = status.kinds.find((k) => k.kind === d.kind)?.label || d.kind;
    const mark = (value, text) => { const b = el('button', { type: 'button', className: 'small' + (d.mark === value ? ' on' : ''), textContent: text }); b.addEventListener('click', async () => { await api(`decisions/${d.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mark: d.mark === value ? '' : value }) }); loadDecisions(); }); return b; };
    return el('li', {},
      el('div', { className: 'row' }, el('strong', { textContent: label }), el('span', { className: 'tag', textContent: PROVIDERS[d.provider] || d.provider }),
        Number(d.shadow) ? el('span', { className: 'tag', textContent: 'Sombra: sin efecto' }) : null, Number(d.backup) ? el('span', { className: 'tag', textContent: 'Usó respaldo' }) : null,
        Number(d.defaulted) ? el('span', { className: 'tag', textContent: 'Valor por defecto' }) : null, d.agree === null ? null : el('span', { className: 'tag', textContent: Number(d.agree) ? 'Coincidió' : 'No coincidió' })),
      el('small', { textContent: `${fecha(d.at)} · ${n(d.ms)} ms${d.tokens ? ` · ${n(d.tokens)} tokens` : ''}${d.subject ? ` · ${d.subject}` : ''}${d.error ? ` · fallo: ${d.error}` : ''}` }),
      el('div', { textContent: `«${d.state}»` }),
      el('pre', { textContent: Object.entries(detail).map(([id, a]) => answerLine(id, a)).join('\n') + (d.outcome ? `\nLo que pasó: ${d.outcome}` : '') }),
      el('div', { className: 'row' }, mark('ok', d.mark === 'ok' ? '✓ Correcta' : 'Correcta'), mark('mal', d.mark === 'mal' ? '✗ Incorrecta' : 'Incorrecta')));
  }) : [el('li', { textContent: 'Todavía no hay decisiones registradas. Prueba una arriba.' })]));
}
const alertText = (t) => { $('dec-note').textContent = t; };
function drawRoute(status, route, settings, capableModel, capableProblem) {
  const kind = status.kinds.find((k) => k.kind === 'ruta');
  if (!status.graded) { $('route-stats').textContent = 'Apagado: el enrutamiento solo existe con Jev (sin JEV_API_KEY no compensa su costo ni su latencia).'; $('route-note').textContent = ''; $('route-settings').replaceChildren(); return; }
  const pct = (a) => (route.n ? Math.round((a / route.n) * 100) : 0);
  $('route-stats').textContent = route.n
    ? `${n(route.n)} turnos medidos: acertó ${n(route.right)} (${pct(route.right)} %); en ${n(route.missed)} (${pct(route.missed)} %) dijo que no hacía falta una herramienta y sí se usó; en ${n(route.extra)} (${pct(route.extra)} %) pidió herramientas de sobra.${route.jobs ? ` Encargos largos: reconoció ${n(route.jobsRight)} de ${n(route.jobs)}.` : ''}`
    : 'Todavía no hay turnos medidos. Se llena solo con las conversaciones por voz.';
  $('route-note').textContent = (kind?.shadow ? 'En modo sombra: Jev clasifica cada turno y se compara con lo que el modelo hizo de verdad, sin cambiar nada. ' : 'Activo. ')
    + 'El error que importa es el primero (faltó una herramienta). Medición del 2026-11-18: enviar menos herramientas no acelera la voz; solo ahorra tokens.'
    + (route.examples.length ? ` Ejemplos de fallo: ${route.examples.join('; ')}.` : '');
  $('route-settings').replaceChildren(...settings.map((st) => {
    const box = el('input', { type: 'checkbox', checked: st.value });
    box.addEventListener('change', async () => { try { await patchSetting(st.key, box.checked); } catch (e) { box.checked = st.value; alertText(e.message); } });
    const extra = st.key === 'ruta.modelo_capaz' ? (capableModel ? ` (${capableModel}; tarda más en empezar a responder)` : ` (sin efecto: ${capableProblem || 'no hay modelo capaz configurado; se define con MODELO_CAPAZ_PROVEEDOR, MODELO_CAPAZ y MODELO_CAPAZ_KEY'})`) : ' (charla y preguntas sencillas solo llevan registrar interesado y portafolio)';
    return el('label', { className: 'row' }, box, el('span', { textContent: st.label + extra + (kind?.shadow ? ' — no actúa mientras la ruta esté en modo sombra' : '') }));
  }));
}
$('dec-test').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const out = $('dec-test-out'); out.hidden = false; out.textContent = 'Decidiendo…';
  const r = await api('decisions/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: $('dec-test-kind').value, text: $('dec-test-text').value }) });
  if (!r.ok) { out.textContent = 'No se pudo probar.'; return; }
  const d = await r.json(); let logged = {}; try { logged = JSON.parse(d.logged?.detail || '{}'); } catch { /* sin detalle */ }
  out.textContent = `${n(d.ms)} ms${d.shadow ? ' · en modo sombra: esto es lo que Jev decidió, pero el código sigue usando el valor por defecto' : ''}\n` + Object.entries(d.shadow ? logged : d.answers).map(([id, a]) => answerLine(id, a)).join('\n');
  loadDecisions();
});

/**
 * Conexiones con otras aplicaciones (etapa A). Cada herramienta nace SIN confirmar y bloqueada: solo se puede usar la que
 * confirmes como lectura. La clave se escribe aquí y no se vuelve a mostrar.
 */
async function loadConnections() {
  const d = await json('connections'), items = d.items || [];
  const post = async (path, body, method = 'POST') => { const r = await api(`connections${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); return { ok: r.ok, data: await r.json().catch(() => ({})) }; };
  $('conn-count').textContent = `(${items.length})`;
  drawApps(d);
  $('conn-open').hidden = !!d.problem;
  $('conn-note').textContent = d.problem ? `Las conexiones están apagadas: ${d.problem}.`
    : (d.oauthRedirect ? `Para conectar con tu cuenta, si la aplicación te pide una dirección de retorno, es: ${d.oauthRedirect}. ` : 'Para conectar con tu cuenta hace falta PUBLIC_URL en el servidor. ') + 'Solo existen en modo dueño y solo LEEN. Cada herramienta de un conector empieza bloqueada: mira qué hace y confírmala como lectura para poder usarla. Lo que escribe, publica o borra no se ejecuta nunca, lo pida quien lo pida. ' + (d.voice ? 'En modo dueño el avatar usa por voz las que confirmaste como lectura ("busca en mis notas…"); lo que lee se revisa antes de entregárselo al modelo, y si una consulta tarda te avisa cuando llega.' : 'El avatar NO las usa por voz (CONEXION_VOZ=0): solo se prueban aquí.');
  $('conn-list').replaceChildren(...items.map((c) => {
    const msg = el('small', { className: 'danger-text' });
    const pending = c.tools.filter((t) => !t.confirmed && !t.gone).length, reads = c.tools.filter((t) => t.confirmed && t.klass === 'lectura' && !t.gone).length;
    const head = [el('strong', { textContent: c.name }), el('small', { className: 'muted', textContent: [c.enabled ? 'Activa' : 'Desactivada', new URL(c.url).host, c.auth_kind === 'oauth' ? ({ conectada: 'con tu cuenta', sin_autorizar: 'SIN AUTORIZAR', reconectar: 'HAY QUE VOLVER A CONECTAR' })[c.oauth] : c.auth_kind === 'ninguna' ? 'sin clave' : 'clave guardada', `${reads} de lectura`, pending ? `${pending} sin confirmar` : '', c.last_used_at ? `último uso ${fecha(c.last_used_at)}` : 'sin usar'].filter(Boolean).join(' · ') })];
    if (c.last_error) head.push(el('small', { className: 'danger-text', textContent: `Último error: ${c.last_error}` }));
    const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', fn); return b; };
    const tools = el('ul', { className: 'list' }, ...c.tools.map((t) => {
      const out = el('pre', { hidden: true });
      const sel = el('select', {}, ...['lectura', 'borrador', 'escritura'].map((k) => el('option', { value: k, textContent: k, selected: (t.confirmed ? t.klass : t.suggested) === k })));
      const ok = btn(t.confirmed ? 'Cambiar' : 'Confirmar', async () => {
        let r = await post(`/${c.id}/clasificar`, { tool: t.name, klass: sel.value, sure: ok.dataset.sure === '1' });
        if (r.data.needsSure) { ok.dataset.sure = '1'; ok.textContent = 'Sí, solo lee: confirmar'; msg.textContent = r.data.text; return; }
        if (!r.ok || r.data.ok === false) { msg.textContent = r.data.message || r.data.text || 'No se pudo.'; return; }
        loadConnections();
      });
      const kids = [el('strong', { textContent: t.name }), el('small', { className: t.confirmed && t.klass === 'lectura' ? 'muted' : 'danger-text', textContent: t.gone ? 'ya no la ofrece el conector' : t.confirmed ? (t.klass === 'lectura' ? 'lectura confirmada: se puede usar' : `${t.klass}: bloqueada`) : `sin confirmar: bloqueada (${t.recommended ? 'lectura recomendada por el directorio' : `sugerida: ${t.suggested}`})` }),
        el('small', { textContent: [t.description, t.params.length ? `Parámetros: ${t.params.join(', ')}` : '', t.hint].filter(Boolean).join(' · ') })];
      const row = [sel, ok];
      if (t.confirmed && t.klass === 'lectura' && !t.gone) {
        const args = el('input', { type: 'text', placeholder: 'Datos en JSON, ej. {"query":"hola"}' });
        row.push(args, btn('Probar', async () => {
          let parsed = {}; try { parsed = args.value.trim() ? JSON.parse(args.value) : {}; } catch { msg.textContent = 'Los datos deben ser JSON válido.'; return; }
          const r = await post(`/${c.id}/probar`, { tool: t.name, args: parsed }); out.hidden = false; out.textContent = r.data.text || '(sin respuesta)';
        }));
      }
      if (!t.gone) kids.push(el('div', { className: 'row' }, ...row));
      kids.push(out);
      return el('li', {}, ...kids);
    }));
    const del = btn('Desconectar', async () => { if (del.dataset.sure) { await post(`/${c.id}`, {}, 'DELETE'); loadConnections(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Borra la clave guardada'; } }, 'small danger');
    const again = c.auth_kind === 'oauth' ? [btn(c.oauth === 'conectada' ? 'Volver a conectar' : 'Conectar', async () => { const r = await post('/oauth', { id: c.id }); if (!r.ok) { msg.textContent = r.data.message || 'No se pudo.'; return; } askToGo(c.name, r.data); }, c.oauth === 'conectada' ? 'small' : 'small primary')] : [];
    const recs = c.tools.filter((t) => t.recommended && !t.gone && !(t.confirmed && t.klass === 'lectura')).map((t) => t.name);
    const recBtn = recs.length ? [btn(`Confirmar las ${recs.length} recomendadas`, async (e) => {
      const b = e.currentTarget;
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Sí, confirmarlas como lectura'; msg.className = 'muted'; msg.textContent = `El directorio de ${c.app || 'esta aplicación'} recomienda como lectura: ${recs.join(', ')}. Revisa la lista y vuelve a pulsar. Las que tengan nombre de escritura se quedan fuera.`; return; }
      const r = await post(`/${c.id}/recomendadas`); if (!r.ok) { msg.className = 'danger-text'; msg.textContent = r.data.message || 'No se pudo.'; return; }
      await loadConnections(); if (r.data.skipped?.length) $('conn-msg').textContent = `Confirmadas ${r.data.done.length}. Quedaron fuera, para confirmar una por una: ${r.data.skipped.join(', ')}.`;
    }, 'small primary')] : [];
    const actions = el('div', { className: 'row' }, ...again, ...recBtn,
      btn('Volver a leer herramientas', async () => { const r = await post(`/${c.id}/descubrir`); if (!r.ok) { msg.textContent = r.data.message || 'No se pudo.'; return; } loadConnections(); }),
      ...(c.auth_kind === 'oauth' && c.oauth === 'sin_autorizar' ? [] : [btn(c.enabled ? 'Desactivar' : 'Activar', async () => { await post(`/${c.id}`, { enabled: !c.enabled }, 'PATCH'); loadConnections(); })]), del);
    return el('li', { className: 'demo-row' }, ...head, actions, msg, tools);
  }));
  $('conn-log').replaceChildren(...(d.log || []).map((l) => el('li', {}, el('small', { className: l.status === 'ok' ? 'muted' : 'danger-text', textContent: `${fecha(l.at)} · ${l.connection} · ${l.tool} (${l.klass}) · ${l.status}${l.ms ? ` · ${l.ms} ms` : ''} · ${l.detail}` }))));
}
/**
 * Antes de salir hacia la aplicación: qué permisos se van a pedir y a qué dirección vas. El panel no abre nada solo.
 * `r`: lo que devolvió el servidor ({ done, authorizeUrl, scopes, how }).
 */
function askToGo(name, r) {
  if (r.done) { $('conn-go').hidden = true; $('conn-msg').textContent = ''; loadConnections(); return; }
  let host = ''; try { host = new URL(r.authorizeUrl).host; } catch { /* sin dirección: no se muestra el botón */ }
  $('conn-go-title').textContent = `Autorizar «${name}»`;
  $('conn-go-text').textContent = `Vas a salir a ${host || 'la aplicación'} para dar el permiso (${r.how}). Aunque la aplicación permita escribir, aquí toda herramienta queda bloqueada hasta que la confirmes como lectura. Tienes 10 minutos. ${r.scopes.length ? 'Se van a pedir estos permisos:' : 'La aplicación no dijo qué permisos pide: revísalos en su pantalla antes de aceptar.'}`;
  $('conn-go-scopes').replaceChildren(...r.scopes.map((s) => el('li', {}, el('small', { textContent: s }))));
  $('conn-go-link').href = host ? r.authorizeUrl : '#'; $('conn-go-link').hidden = !host;
  $('conn-go').hidden = false; $('conn-go').scrollIntoView({ block: 'nearest' });
}
$('conn-go-cancel')?.addEventListener('click', () => { $('conn-go').hidden = true; loadConnections(); });
// Ventana «Conectar un servidor MCP»: tres formas de entrar (con tu cuenta, token de acceso, clave API) o ninguna.
/**
 * Directorio de aplicaciones: atajos que llenan la ventana de conexión. Las de Google y Plane ya las atiende el avatar
 * por su cuenta: su tarjeta solo dice cómo están. Conectar una no salta ninguna regla (todo entra bloqueado).
 */
const APP_STATE = { conectada: ['Conectada', 'ok'], falta_permiso: ['Falta permiso', 'warn'], sin_configurar: ['Sin configurar', ''], reconectar: ['Hay que reconectar', 'warn'], sin_autorizar: ['Sin autorizar', 'warn'] };
let appsData = { catalog: [], problem: '' };
function drawApps(d) {
  if (d) appsData = d;
  const all = appsData.catalog || [], cat = $('app-cat'), q = $('app-q').value.trim().toLowerCase();
  const cats = [...new Set(all.map((a) => a.category))].sort((a, b) => a.localeCompare(b, 'es'));
  if (cat.options.length !== cats.length + 1) { const keep = cat.value; cat.replaceChildren(el('option', { value: '', textContent: 'Todas las categorías' }), ...cats.map((c) => el('option', { value: c, textContent: c }))); cat.value = cats.includes(keep) ? keep : ''; }
  const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const shown = all.filter((a) => (!cat.value || a.category === cat.value) && (!q || norm(`${a.name} ${a.description} ${a.category}`).includes(norm(q))));
  $('app-empty').hidden = shown.length > 0 || !all.length;
  $('app-grid').replaceChildren(...shown.map((a) => {
    const msg = el('small', { className: 'danger-text' });
    const side = [];
    const st = APP_STATE[a.state];
    if (st) side.push(el('span', { className: `chip ${st[1]}`.trim(), textContent: st[0] }));
    const act = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', fn); side.push(b); };
    if (a.kind === 'nativa') {
      if (a.native === 'google' && a.state !== 'conectada' && a.state !== 'sin_configurar') act(a.state === 'falta_permiso' ? 'Dar permiso' : 'Conectar', () => { location.hash = '#dispositivos'; }, 'small primary');
    } else if (a.state === 'disponible') {
      if (!appsData.problem) act('Conectar', () => openConn(a), 'small primary');
    } else if (a.state !== 'conectada') {
      act('Conectar', async () => { const r = await api('connections/oauth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.connection }) }); const j = await r.json().catch(() => ({})); if (!r.ok) { msg.textContent = j.message || 'No se pudo.'; return; } askToGo(a.name, j); }, 'small primary');
    }
    const extra = a.kind === 'nativa' ? (a.state === 'sin_configurar' ? (a.native === 'plane' ? 'Falta PLANE_MCP_URL en el servidor.' : 'Falta configurar Google en el servidor.') : 'Integración propia del avatar.') : '';
    return el('li', { className: 'app-card' },
      el('span', { className: 'app-ico', style: `background:${a.color}`, textContent: a.name.slice(0, 1).toUpperCase(), 'aria-hidden': 'true' }),
      el('div', { className: 'app-txt' }, el('strong', { textContent: a.name }), el('small', { textContent: a.description }), ...(extra ? [el('small', { className: 'muted', textContent: extra })] : []), msg),
      el('div', { className: 'app-side' }, ...side));
  }));
}
function openConn(a) {
  connMsg(''); const note = $('conn-app-note');
  $('conn-dialog-title').textContent = a ? `Conectar ${a.name}` : 'Conectar un servidor MCP';
  $('conn-name').value = a ? a.name : ''; $('conn-url').value = a?.url || ''; $('conn-url').placeholder = a?.urlHint || 'https://ejemplo.com/mcp';
  $('conn-auth').value = a?.auth || 'oauth'; $('conn-header').value = a?.header || ''; $('conn-scope').value = a?.scope || '';
  note.textContent = a?.note || ''; note.hidden = !a?.note;
  connFields(); $('conn-advanced').open = !!a?.client; $('conn-dialog').showModal(); (a && a.url ? (a.auth === 'oauth' ? $('conn-name') : $('conn-secret')) : a ? $('conn-url') : $('conn-name')).focus();
}
$('app-q')?.addEventListener('input', () => drawApps()); $('app-cat')?.addEventListener('change', () => drawApps());

const CONN_HELP = { oauth: 'Te lleva a la aplicación para que des el permiso con tu cuenta. Antes verás qué permisos pide.', bearer: 'Un token que te da la aplicación. Se envía como «Authorization: Bearer …» y queda guardado cifrado.', cabecera: 'Una clave que se envía en una cabecera propia (lo usual es X-API-Key). Queda guardada cifrada.', ninguna: 'Para servidores que no piden clave.' };
const connMsg = (t) => { $('conn-msg').textContent = t; $('conn-dmsg').textContent = t; };
const connFields = () => {
  const k = $('conn-auth').value, wrap = (id) => $(id).closest('label');
  wrap('conn-header').hidden = k !== 'cabecera'; wrap('conn-secret').hidden = k === 'ninguna' || k === 'oauth'; $('conn-advanced').hidden = k !== 'oauth';
  $('conn-secret').required = k === 'bearer' || k === 'cabecera';
  $('conn-secret-label').textContent = k === 'cabecera' ? 'Clave API' : 'Token de acceso'; $('conn-auth-help').textContent = CONN_HELP[k] || '';
};
$('conn-open')?.addEventListener('click', () => openConn());
for (const id of ['conn-close', 'conn-cancel']) $(id)?.addEventListener('click', () => { $('conn-secret').value = $('conn-client-secret').value = ''; $('conn-dialog').close(); });
$('conn-dialog')?.addEventListener('click', (e) => { if (e.target === $('conn-dialog')) $('conn-dialog').close(); }); // un toque fuera la cierra
$('conn-auth')?.addEventListener('change', connFields); if ($('conn-auth')) connFields();
// Al volver de la aplicación: el resultado llega en la dirección (sin datos sensibles) y se quita de ahí.
{ const q = new URLSearchParams(location.search), r = q.get('conexion'); if (r && $('conn-msg')) { $('conn-msg').textContent = r === 'ok' ? 'Cuenta conectada. Sus herramientas entraron bloqueadas: confirma cuáles son de lectura.' : `No se conectó: ${q.get('motivo') || 'no se pudo completar'}.`; history.replaceState(null, '', location.pathname + location.hash); } }
$('conn-form')?.addEventListener('submit', async (e) => {
  e.preventDefault(); connMsg('Conectando…');
  if ($('conn-auth').value === 'oauth') {
    const name = $('conn-name').value;
    const r = await api('connections/oauth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, url: $('conn-url').value, clientId: $('conn-client-id').value, clientSecret: $('conn-client-secret').value, scope: $('conn-scope').value }) });
    const j = await r.json().catch(() => ({}));
    $('conn-client-secret').value = ''; // el secreto no se queda en la página
    if (!r.ok) { connMsg(j.message || 'No se pudo empezar.'); loadConnections(); return; }
    connMsg(''); $('conn-dialog').close(); $('conn-name').value = $('conn-url').value = $('conn-client-id').value = $('conn-scope').value = '';
    await loadConnections(); askToGo(name, j); return;
  }
  const r = await api('connections', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: $('conn-name').value, url: $('conn-url').value, authKind: $('conn-auth').value, authHeader: $('conn-header').value.trim() || 'X-API-Key', secret: $('conn-secret').value }) });
  const j = await r.json().catch(() => ({}));
  $('conn-secret').value = ''; // la clave no se queda en la página
  if (!r.ok) { connMsg(j.message || 'No se pudo conectar.'); return; }
  connMsg(j.found?.error ? `Guardada, pero ${j.found.error}` : ''); $('conn-dialog').close(); $('conn-name').value = $('conn-url').value = '';
  loadConnections();
});

/** Avatares personalizados: cada solicitud con su estado, el pago por decidir, el aviso por WhatsApp y sus archivos. */
const AVATAR_STATES = { PENDIENTE_PAGO: 'Esperando el pago', PENDIENTE_VALIDACION: 'Comprobante por revisar', PAGO_RECHAZADO: 'Pago rechazado', PAGO_APROBADO: 'Pago aprobado · en cola', GENERANDO_AVATAR: 'Generando', AVATAR_GENERADO: 'Generado', AVATAR_ACTIVADO: 'Activado', COMPLETADO: 'Completado', ERROR_GENERACION: 'Error al generar', FOTO_RECIBIDA: 'Foto recibida' };
async function loadAvatars() {
  const d = await json('avatares'), items = d.items || [];
  const cop = (v) => `$${Number(v).toLocaleString('es-CO')}`;
  $('avatar-count').textContent = `(${items.length})`;
  const waiting = items.filter((a) => a.state === 'PENDIENTE_VALIDACION').length;
  badge('avatares', waiting);
  $('avatar-note').textContent = d.problem ? `La función está apagada en este servidor: ${d.problem}.`
    : `Precio ${cop(d.price)} por Bre-B a la llave ${d.key}. Antes de aprobar un pago, revisa tu cuenta: el comprobante es solo una imagen que envía el cliente. La foto se borra a los ${d.photoDays} días de completado y el comprobante a los ${d.proofDays}; el retrato dura lo que dure la demo.`;
  $('avatar-list').replaceChildren(...items.map((a) => {
    const act = async (decision, extra = {}) => { const r = await api(`avatares/${a.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision, ...extra }) }); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) note.textContent = j.message || j.text || 'No se pudo.'; else loadAvatars(); };
    const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', fn); return b; };
    const link = (which, text) => el('a', { href: `owner/avatares/${a.id}/${which}`, target: '_blank', rel: 'noopener', textContent: text });
    const note = el('small', { className: 'danger-text' });
    const tone = { PENDIENTE_VALIDACION: 'warn', COMPLETADO: 'ok', AVATAR_ACTIVADO: 'ok', ERROR_GENERACION: 'bad', PAGO_RECHAZADO: 'bad', PAGO_APROBADO: 'info', GENERANDO_AVATAR: 'info', AVATAR_GENERADO: 'info' }[a.state] || '';
    const kids = [el('div', { className: 'row' }, el('strong', { textContent: `#${a.id} · ${a.name || 'Sin nombre'}` }), el('span', { className: `chip ${tone}`, textContent: AVATAR_STATES[a.state] || a.state })),
      el('small', { className: 'muted', textContent: [a.phone, `demo ${a.demo}`, cop(a.price), `creada ${fecha(a.created_at)}`, a.proofs ? `${a.proofs} comprobante${a.proofs === 1 ? '' : 's'}` : '', a.decided_at ? `decidido ${fecha(a.decided_at)} desde ${a.decided_by}` : ''].filter(Boolean).join(' · ') })];
    if (a.reject_reason) kids.push(el('small', { textContent: `Motivo del rechazo: ${a.reject_reason}` }));
    if (a.error) kids.push(el('small', { className: 'danger-text', textContent: `Error (${a.attempts} intento${a.attempts === 1 ? '' : 's'}): ${a.error}` }));
    if (a.base_avatar) { let c = {}; try { c = JSON.parse(a.colors || '{}'); } catch { /* sin colores */ }
      kids.push(el('small', {}, document.createTextNode(`Avatar base: ${a.base_avatar} `), ...['piel', 'pelo', 'ojos'].filter((k) => /^#[0-9a-f]{6}$/i.test(c[k] || '')).map((k) => el('span', { className: 'swatch', title: `${k} ${c[k]}`, style: `background:${c[k]}` })))); }
    if (a.state === 'COMPLETADO') kids.push(el('small', { className: a.wa_status === 'enviada' ? 'muted' : 'danger-text', textContent: `WhatsApp al cliente: ${a.wa_status || 'pendiente'}${a.wa_at ? ` (${fecha(a.wa_at)})` : ''}` }));
    const files = [a.photo && !a.photo_deleted_at ? link('foto', 'Ver la foto') : a.photo_deleted_at ? el('small', { className: 'muted', textContent: `Foto borrada el ${fecha(a.photo_deleted_at)}` }) : null,
      a.proof && !a.proof_deleted_at ? link('comprobante', 'Ver el comprobante') : a.proof_deleted_at ? el('small', { className: 'muted', textContent: `Comprobante borrado el ${fecha(a.proof_deleted_at)}` }) : null,
      a.portrait ? link('retrato', 'Ver el retrato') : null, el('a', { href: `demo/${a.demo}`, target: '_blank', rel: 'noopener', textContent: 'Abrir la demo' })];
    kids.push(el('div', { className: 'row' }, ...files));
    const actions = [];
    if (a.state === 'PENDIENTE_VALIDACION') {
      actions.push(btn('Aprobar pago', (e) => { const b = e.currentTarget; if (b.dataset.sure) act('aprobar'); else { b.dataset.sure = '1'; b.textContent = '¿Ya viste el dinero en tu cuenta? Aprobar'; } }, 'small primary'));
      const why = el('input', { type: 'text', placeholder: 'Motivo (lo verá el cliente)', maxLength: 160 });
      actions.push(why, btn('Rechazar pago', () => act('rechazar', { motivo: why.value }), 'small danger'));
    }
    if (a.state === 'ERROR_GENERACION') actions.push(btn('Reintentar con la misma foto', () => act('reintentar')));
    if (a.state === 'COMPLETADO' && a.wa_status !== 'enviada') actions.push(btn('Reenviar el WhatsApp', () => act('reenviar')));
    if (!['PENDIENTE_VALIDACION', 'PAGO_APROBADO', 'GENERANDO_AVATAR', 'AVATAR_GENERADO'].includes(a.state) && (!a.photo_deleted_at || !a.proof_deleted_at || a.portrait))
      actions.push(btn('Borrar sus datos', (e) => { const b = e.currentTarget; if (b.dataset.sure) act('borrar'); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Borra foto, comprobantes y retrato'; } }, 'small danger'));
    if (actions.length) kids.push(el('div', { className: 'row' }, ...actions));
    kids.push(note);
    return el('li', { className: 'demo-row' }, ...kids);
  }));
}

async function loadDemos() {
  const { enabled, demos, perChat, perDay, totalToday, totalCap } = await json('demos');
  $('demo-count').textContent = `(${demos.length})`;
  $('demo-note').textContent = demos.length ? `Cada enlace dura 7 días (puedes alargarlo). Charlas de hasta ${perChat} min y ${perDay} min al día por demo. Hoy van ${totalToday} de ${totalCap} min entre todas. Se borran solas al vencer, con su documento.`
    : enabled ? 'Todavía no hay ninguna. Aparecen cuando un visitante sube el documento de su negocio durante una demostración.' : 'La subida de documentos no está activa (hace falta el modelo capaz de OpenAI).';
  const estado = { listo: 'Lista', leyendo: 'Leyendo el documento', error: 'Con error' };
  $('demo-list').replaceChildren(...demos.map((d) => {
    const vence = Date.parse(d.expires), dias = Math.max(0, Math.ceil((vence - Date.now()) / 86400000));
    const title = el('strong', {}, ...(d.color ? [el('span', { className: 'swatch', style: `background:${/^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#888'}` })] : []), document.createTextNode(d.business));
    const meta = el('small', { className: 'muted', textContent: [estado[d.status] || d.status, `creada ${fecha(d.created)}`, `vence en ${dias} día${dias === 1 ? '' : 's'}`, `${d.kind.toUpperCase()}${d.kind === 'pdf' ? ` · ${d.pages} pág.` : ''}`, `${d.chunks} fragmentos`, d.sessions ? `la abrieron ${d.sessions} ve${d.sessions === 1 ? 'z' : 'ces'} (${d.minutes} min; hoy ${d.minutesToday})` : 'aún no la abren', d.lead ? `interesado #${d.lead}` : 'sin datos de contacto'].join(' · ') });
    const kids = [title, meta];
    if (d.error) kids.push(el('small', { className: 'danger-text', textContent: `Error: ${d.error}` }));
    if (d.saludo) kids.push(el('small', { textContent: `Saludo: «${d.saludo}»${d.preguntas.length ? ` · Preguntas: ${d.preguntas.join(' / ')}` : ''}` }));
    if (d.image) kids.push(el('a', { href: d.image, target: '_blank', rel: 'noopener' }, el('img', { src: d.image, alt: `Imagen de ${d.business}`, loading: 'lazy', className: 'demo-img' })));
    else if (d.imageError) kids.push(el('small', { className: 'danger-text', textContent: `Sin imagen del negocio: ${d.imageError}${d.portada ? ' · tiene portada hecha por Claude Code' : ' · puedes pedirle al avatar «haz la portada de la demo de …»'}` }));
    if (d.ficha) kids.push(el('pre', { textContent: d.ficha }));
    const open = el('a', { href: d.url, target: '_blank', rel: 'noopener', textContent: 'Abrir la demo' });
    const copy = el('button', { type: 'button', className: 'small', textContent: 'Copiar enlace' });
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(new URL(d.url, location.href).href); copy.textContent = 'Copiado'; } catch { copy.textContent = 'No se pudo copiar'; } });
    const more = el('button', { type: 'button', className: 'small', textContent: 'Alargar 7 días' });
    more.addEventListener('click', async () => { await api(`demos/${encodeURIComponent(d.id)}/alargar`, { method: 'POST' }); loadDemos(); });
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Borrar' });
    del.addEventListener('click', async () => { if (del.dataset.sure) { await api(`demos/${encodeURIComponent(d.id)}`, { method: 'DELETE' }); loadDemos(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Borra también su documento'; } });
    kids.push(el('div', { className: 'row' }, ...(d.status === 'listo' ? [open, copy] : []), more, del));
    return el('li', { className: 'demo-row' }, ...kids);
  }));
}

// Lo que el avatar creo en Google (documentos, hojas y presentaciones). Solo se muestra: aqui no se borra ni se cambia.
const MADE = { documento: 'Documento', hoja: 'Hoja de cálculo', presentacion: 'Presentación' };
let madeKind = '';
async function loadMade() {
  const d = await json('google/creados'), all = d.files || [], files = all.filter((f) => !madeKind || f.kind === madeKind);
  $('made-count').textContent = `(${all.length})`;
  $('made-note').textContent = !all.length ? (!d.configured ? 'Google no está configurado en el servidor.' : d.connected ? 'Todavía no hay nada. Pídele al avatar, en modo dueño, un documento, una hoja o una presentación y aparecerá aquí.' : 'Google no está conectado: se conecta en Dispositivos.')
    : `Lo que el avatar ha creado en tu Drive, en la carpeta «minijavi».${d.today ? ` Hoy: ${d.today.n} de ${d.today.limit}.` : ''} Desde aquí solo se abren: para cambiarlos o borrarlos, en Google.${d.connected ? '' : ' Google está desconectado: los enlaces siguen sirviendo, las miniaturas no.'}`;
  const kinds = ['', ...Object.keys(MADE).filter((k) => all.some((f) => f.kind === k))];
  $('made-filter').hidden = kinds.length < 3;
  $('made-filter').replaceChildren(...kinds.map((k) => { const b = el('button', { type: 'button', className: `small${k === madeKind ? ' primary' : ''}`, textContent: k ? `${MADE[k]} (${all.filter((f) => f.kind === k).length})` : 'Todos' }); b.setAttribute('aria-pressed', String(k === madeKind)); b.addEventListener('click', () => { madeKind = k; loadMade(); }); return b; }));
  $('made-list').replaceChildren(...files.map((f) => {
    const mark = el('span', { className: `made-mark k-${f.kind}`, textContent: { documento: 'Doc', hoja: 'Hoja', presentacion: 'Pres' }[f.kind] });
    mark.setAttribute('aria-hidden', 'true');
    let pic = mark;
    if (f.thumb) { const img = el('img', { className: 'made-thumb', src: `/owner/google/creados/${encodeURIComponent(f.id)}/miniatura`, alt: `Portada de ${f.title}`, loading: 'lazy', width: 200, height: 112 }); img.addEventListener('error', () => img.replaceWith(mark)); pic = img; }
    const qr = f.qr ? el('img', { className: 'made-qr', src: f.qr, alt: `Código QR de ${f.title}`, width: 140, height: 140, hidden: true }) : null;
    const show = qr ? el('button', { type: 'button', className: 'small', textContent: 'Ver QR' }) : null;
    show?.addEventListener('click', () => { qr.hidden = !qr.hidden; show.textContent = qr.hidden ? 'Ver QR' : 'Ocultar QR'; });
    const added = (f.added || []).length;
    return el('li', {}, el('div', { className: 'made-row' }, pic,
      el('div', { className: 'made-info' }, el('strong', { textContent: f.title || 'Archivo' }),
        el('small', { className: 'muted', textContent: [MADE[f.kind], fecha(f.at), f.source, f.theme ? `tema ${{ noche: 'oscuro azul', grafito: 'oscuro grafito', bosque: 'oscuro verde', arena: 'claro cálido', claro: 'claro' }[f.theme] || f.theme}` : ''].filter(Boolean).join(' · ') }),
        added ? el('small', { className: 'muted', textContent: `Se le agregó contenido ${added === 1 ? 'una vez' : `${added} veces`} (la última, ${fecha(f.added[0].at)}).` }) : null,
        el('div', { className: 'row' }, el('a', { className: 'button small primary', href: f.link, target: '_blank', rel: 'noopener', textContent: 'Abrir en Google' }), show), qr)));
  }));
}

// Documentos que Javier le subio al avatar para que sepa mas. Aqui se confirma uno recien leido, se cambia quien lo
// usa, se sincroniza con lo editado en Drive o se deja de usar. Los archivos de Drive no se borran desde aqui.
async function knowAct(id, body, msg) {
  $('know-msg').textContent = 'Un momento…';
  const r = await api(`conocimiento/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({}));
  await loadKnow();
  $('know-msg').textContent = r.ok ? [msg, d.note].filter(Boolean).join(' ') : `No se pudo: ${d.message || r.status}.`;
}
async function loadKnow() {
  const d = await json('conocimiento'), docs = d.docs || [], waiting = docs.filter((x) => x.status === 'por_confirmar').length;
  $('know-count').textContent = `(${docs.length} de ${d.max})`; badge('conocimiento', waiting);
  $('know-sync').hidden = !docs.some((x) => x.doc_id);
  $('know-note').textContent = !d.enabled ? `No disponible: ${d.problem}.`
    : !docs.length ? 'Todavía no hay documentos. En modo dueño dile al avatar «quiero subir un documento»: te muestra un código QR, lo lee y te cuenta de qué trata.'
    : `Lo que el avatar sabe por documentos tuyos. Público = lo usa con visitantes y en el chat de WhatsApp; privado = solo contigo. ${d.google && d.canCreate ? `Cada uno tiene en tu Drive («minijavi / Conocimiento») un documento de Google con su texto: si lo editas ahí, el avatar se actualiza solo${d.syncMin ? ` (revisa cada ${d.syncMin} min)` : ''}; si lo mandas a la papelera, deja de usarlo.` : 'Google no está conectado o le falta el permiso de crear: los documentos nuevos quedan sin copia en Drive.'}`;
  $('know-list').replaceChildren(...docs.map((k) => {
    const pending = k.status === 'por_confirmar';
    const chip = el('span', { className: `chip ${pending ? 'warn' : k.scope === 'publico' ? 'ok' : ''}`, textContent: pending ? 'Espera tu confirmación' : k.scope === 'publico' ? 'Público' : 'Privado' });
    const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
    const sure = (text, fn) => btn(text, (b) => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }, 'small danger');
    const actions = pending
      ? [btn('Guardar como privado', () => knowAct(k.id, { accion: 'guardar', alcance: 'privado' }, 'Guardado como privado.'), 'small primary'), btn('Guardar como público', () => knowAct(k.id, { accion: 'guardar', alcance: 'publico' }, 'Guardado como público.')), sure('Descartar', () => knowAct(k.id, { accion: 'quitar' }, 'Descartado.'))]
      : [k.link ? el('a', { className: 'button small primary', href: k.link, target: '_blank', rel: 'noopener', textContent: 'Editar en Google' }) : null, k.original ? el('a', { className: 'button small', href: k.original, target: '_blank', rel: 'noopener', textContent: 'Ver el original' }) : null,
        btn(k.scope === 'publico' ? 'Pasar a privado' : 'Pasar a público', () => knowAct(k.id, { accion: 'alcance', alcance: k.scope === 'publico' ? 'privado' : 'publico' }, 'Cambiado.')),
        k.doc_id ? btn('Sincronizar', () => knowAct(k.id, { accion: 'sincronizar' }, 'Revisado en Drive.')) : null, sure('Dejar de usar', () => knowAct(k.id, { accion: 'quitar' }, 'El avatar ya no lo usa. Los archivos siguen en tu Drive.'))];
    return el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: `${k.title} ` }), chip),
      el('p', { className: 'muted', textContent: k.summary || 'Sin resumen.' }),
      el('small', { className: 'muted', textContent: [`#${k.id}`, `subido ${fecha(k.created_at)}`, k.kind.toUpperCase(), `${k.chars} caracteres`, pending ? '' : `${k.chunks} fragmentos`, k.synced_at && !pending ? `sincronizado ${fecha(k.synced_at)}` : '', !pending && !k.doc_id ? 'sin copia en Drive' : ''].filter(Boolean).join(' · ') }),
      k.error ? el('small', { style: 'display:block;color:var(--warn)', textContent: `Nota: ${k.error}` }) : null,
      el('div', { className: 'row', style: 'margin-top:8px' }, ...actions.filter(Boolean)));
  }));
}
$('know-sync')?.addEventListener('click', async () => {
  $('know-msg').textContent = 'Revisando en Drive…';
  const r = await api('conocimiento/sincronizar', { method: 'POST' }), d = await r.json().catch(() => ({}));
  await loadKnow();
  $('know-msg').textContent = !r.ok ? 'No se pudo sincronizar.' : `Revisados: ${d.checked}. ${d.updated?.length ? `Actualizados: ${d.updated.join(', ')}.` : 'Ninguno había cambiado.'}${d.removed?.length ? ` Ya no están en Drive: ${d.removed.join(', ')}.` : ''}${d.problems?.length ? ` Con problema: ${d.problems.join('; ')}.` : ''}`;
});

// Memoria del dueño: lo que el avatar recuerda de Javier entre conversaciones. Aqui se ve todo, se agrega, se corrige,
// se aprueba lo que propuso el repaso y se borra.
async function memAct(path, body, msg) {
  const r = await api(`memoria${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({}));
  await loadMemory();
  $('mem-msg').textContent = r.ok ? `${msg}${d.moved ? ' La memoria fija estaba llena: lo más viejo pasó a las notas.' : ''}` : d.message || `No se pudo (${r.status}).`;
  return r.ok;
}
async function loadMemory() {
  const d = await json('memoria'), items = d.items || [], sections = d.sections || [], waiting = items.filter((m) => m.status === 'pendiente');
  badge('memoria', waiting.length);
  $('mem-count').textContent = d.enabled ? `(usa ${d.used} de ${d.max} caracteres)` : '';
  $('mem-form').hidden = !d.enabled;
  $('mem-note').textContent = !d.enabled ? 'La memoria está apagada.'
    : !items.length ? 'Todavía no recuerda nada. En modo dueño dile «recuerda que…», o escríbelo aquí.'
    : 'Lo que el avatar recuerda de ti de una conversación a otra. Lo de las cuatro primeras secciones lo tiene presente siempre; las notas las consulta cuando hace falta. Un cambio se nota desde la conversación siguiente.';
  const sel = $('mem-section'); if (!sel.options.length) for (const s of sections) sel.append(el('option', { value: s.id, textContent: s.label }));
  const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
  const sure = (text, fn) => btn(text, (b) => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }, 'small danger');
  const row = (m) => {
    const text = el('span', { className: 'mem-text', textContent: m.text });
    const edit = btn('Corregir', () => {
      const input = el('input', { type: 'text', value: m.text, maxLength: 240, ariaLabel: 'Texto del recuerdo' }), move = el('select', { ariaLabel: 'Sección' });
      for (const s of sections) move.append(el('option', { value: s.id, textContent: s.label, selected: s.id === m.section }));
      li.replaceChildren(el('div', { className: 'row' }, input, move, btn('Guardar cambio', () => memAct(`/${m.id}`, { accion: 'cambiar', text: input.value, section: move.value }, 'Corregido.'), 'small primary'), btn('Cancelar', () => loadMemory())));
      input.focus();
    });
    const origin = { voz: 'lo dijiste', panel: 'lo escribiste aquí', repaso: 'lo propuso el repaso' }[m.origin] || m.origin;
    const li = el('li', {}, el('div', { className: 'row between' }, text, m.status === 'pendiente' ? el('span', { className: 'chip warn', textContent: 'Por aprobar' }) : null),
      el('small', { className: 'muted', textContent: [origin, fecha(m.updated_at)].filter(Boolean).join(' · ') }),
      el('div', { className: 'row', style: 'margin-top:6px' }, m.status === 'pendiente' ? btn('Aprobar', () => memAct(`/${m.id}`, { accion: 'aprobar' }, 'Aprobado.'), 'small primary') : null, edit, sure(m.status === 'pendiente' ? 'Descartar' : 'Borrar', () => memAct(`/${m.id}`, { accion: 'borrar' }, 'Borrado.'))));
    return li;
  };
  const groups = [];
  if (waiting.length) groups.push(el('h3', { textContent: `Por aprobar (${waiting.length})` }), el('ul', { className: 'list' }, ...waiting.map(row)));
  for (const s of sections) { const rows = items.filter((m) => m.status !== 'pendiente' && m.section === s.id); if (rows.length) groups.push(el('h3', { textContent: `${s.label} (${rows.length})` }), el('ul', { className: 'list' }, ...rows.map(row))); }
  $('mem-list').replaceChildren(...groups);
}
$('mem-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await memAct('', { text: $('mem-text').value, section: $('mem-section').value }, 'Guardado.')) $('mem-text').value = '';
});

// Agentes ADK: las tareas de Plane con la etiqueta, en qué va cada una, la ficha del flujo y cómo le fue al taller.
// Construir se pide por voz (necesita el PDF y tu «sí»); aquí se descarta, se recupera y se deja el comentario en Plane.
async function adkAct(path, body, working) {
  $('adk-msg').textContent = working || 'Un momento…';
  const r = await api(`adk${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }), d = await r.json().catch(() => ({}));
  await loadAdk();
  $('adk-msg').textContent = r.ok ? d.message || (d.found !== undefined ? `Revisado: ${d.found} con la etiqueta${d.fresh ? `, ${d.fresh} nueva${d.fresh === 1 ? '' : 's'}` : ', ninguna nueva'}.` : 'Listo.') : d.message || `No se pudo (${r.status}).`;
}
async function loadAdk() {
  const d = await json('adk'), tasks = d.tasks || [], open = tasks.filter((t) => ['nueva', 'aceptada'].includes(t.status));
  badge('adk', open.length);
  $('adk-count').textContent = d.enabled ? `(${open.length} pendiente${open.length === 1 ? '' : 's'})` : '';
  $('adk-scan').hidden = !d.enabled;
  const adkIn = (d.projects || []).length ? ` en ${d.projects.length === 1 ? 'el proyecto' : 'los proyectos'} ${d.projects.join(', ')}` : '', adkWhich = d.label ? `con la etiqueta «${d.label}»${adkIn}` : `${adkIn.trim()} (todas las abiertas, sin etiqueta)`;
  $('adk-note').textContent = !d.enabled ? 'Apagado: hace falta la conexión con Plane (PLANE_MCP_URL) y ADK_TAREAS distinto de 0.'
    : [d.everyMin ? `Se revisan cada ${d.everyMin} min las tareas asignadas a ti ${adkWhich}.` : `La revisión automática está apagada; se miran las tareas asignadas a ti ${adkWhich} cuando pulsas el botón o le preguntas al avatar.`, d.lastScan ? `Última revisión: ${fecha(d.lastScan)}` : 'Todavía no se ha revisado.', d.problem ? `Problema con Plane: ${d.problem}.` : '',
      d.buildProblem ? `No se puede construir: ${d.buildProblem}.` : '', !d.canRead ? 'No se puede leer el PDF del flujo: falta el modelo capaz de OpenAI.' : '', d.buildProblem || d.canTest ? '' : 'Este servidor no tiene el entorno de Python: el taller construiría sin correr las pruebas.',
      'Para empezar una, dile al avatar «ejecuta la tarea de ADK».'].filter(Boolean).join(' ');
  const STATUS = { nueva: ['Sin empezar', 'warn'], aceptada: ['En preparación', 'warn'], en_curso: ['Construyendo', ''], hecha: ['Construido', 'ok'], descartada: ['Descartada', ''] };
  const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
  const sure = (text, fn, cls = 'small danger') => btn(text, (b) => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }, cls);
  const fold = (title, text) => { const dt = el('details', {}, el('summary', { textContent: title }), el('pre', { className: 'adk-pre', textContent: text })); return dt; };
  const row = (t) => {
    const [label, tone] = STATUS[t.status] || [t.status, ''], w = t.work;
    const next = t.status === 'nueva' ? 'Falta que digas que la ejecutas y subas el PDF del flujo.'
      : t.status === 'aceptada' ? (w ? 'El taller la dejó a medias: dile al avatar que continúe.' : t.spec ? 'Flujo leído: falta tu «sí» para construir.' : 'Falta subir el PDF del flujo.')
      : t.status === 'en_curso' ? `El taller está trabajando (hasta ${d.minutes} min).` : t.status === 'hecha' ? (t.comment_at ? `Comentario en Plane dejado el ${fecha(t.comment_at)}.` : 'Sin comentario en Plane todavía.') : '';
    const gates = w && w.gates.length ? el('div', { className: 'row' }, ...w.gates.map((g) => el('span', { className: `chip ${g.ok ? 'ok' : 'bad'}`, textContent: `${g.ok ? '✓' : '✗'} ${g.label}` }))) : null;
    const result = w && w.stop ? el('small', { className: 'muted', textContent: `Taller: ${w.stopText}${w.passes > 1 ? ` (${w.passes} pasadas)` : ''}${w.seconds ? ` · ${Math.round(w.seconds / 60)} min` : ''}${w.model ? ` · ${w.model}` : ''}` }) : null;
    const actions = [
      w ? el('a', { className: 'button small primary', href: w.download, textContent: 'Descargar el código' }) : null,
      t.comment ? sure('Dejar comentario en Plane', () => adkAct(`/${encodeURIComponent(t.id)}`, { accion: 'comentar' }, 'Escribiendo en Plane…'), 'small') : null,
      ['nueva', 'aceptada', 'hecha'].includes(t.status) ? sure('Descartar', () => adkAct(`/${encodeURIComponent(t.id)}`, { accion: 'descartar' })) : null,
      t.status === 'descartada' ? btn('Recuperar', () => adkAct(`/${encodeURIComponent(t.id)}`, { accion: 'recuperar' })) : null];
    return el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: `${t.key} · ${t.name}` }), el('span', { className: `chip ${tone}`, textContent: label })),
      el('small', { className: 'muted', textContent: [t.project, t.due ? `para el ${t.due}` : '', t.agent ? `agente ${t.agent}` : '', `vista ${fecha(t.seen_at)}`].filter(Boolean).join(' · ') }),
      next ? el('p', { className: 'muted', style: 'margin:6px 0 0', textContent: next }) : null,
      t.summary ? el('p', { style: 'margin:6px 0 0', textContent: t.summary }) : null, result, gates,
      t.spec ? fold('Ficha del flujo', t.spec) : null, w && w.summary ? fold('Informe del taller', w.summary) : null, t.comment ? fold('Comentario que se dejaría en Plane', t.comment) : null,
      el('div', { className: 'row', style: 'margin-top:8px' }, ...actions.filter(Boolean)));
  };
  const groups = [], shown = (title, list) => { if (list.length) groups.push(el('h3', { textContent: `${title} (${list.length})` }), el('ul', { className: 'list' }, ...list.map(row))); };
  shown('Pendientes', open); shown('Construyendo', tasks.filter((t) => t.status === 'en_curso')); shown('Construidos', tasks.filter((t) => t.status === 'hecha')); shown('Descartadas', tasks.filter((t) => t.status === 'descartada'));
  if (d.enabled && !tasks.length) groups.push(el('p', { className: 'muted', textContent: 'No hay tareas con la etiqueta asignadas a ti.' }));
  $('adk-list').replaceChildren(...groups);
}
$('adk-scan')?.addEventListener('click', () => adkAct('/revisar', {}, 'Revisando Plane…'));

// Ideas: lo que Javier anota o piensa con el avatar. Cada idea guarda cómo la dijo, lo conversado, lo hallado en la web
// y el borrador. Aquí se lee, se corrige, se vuelve a redactar, se pasa a Google Docs o se borra.
async function ideaAct(path, body, working) {
  $('idea-msg').textContent = working || 'Un momento…';
  const r = await api(`ideas${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }), d = await r.json().catch(() => ({}));
  await loadIdeas();
  const msg = $('idea-msg'); msg.textContent = r.ok ? d.message || 'Anotada.' : d.message || `No se pudo (${r.status}).`;
  if (r.ok && d.link) msg.append(' ', el('a', { href: d.link, target: '_blank', rel: 'noopener', textContent: 'Abrir en Google' }));
  return r.ok;
}
async function loadIdeas() {
  const d = await json('ideas'), ideas = d.ideas || [];
  $('idea-count').textContent = d.enabled ? `(${ideas.length})` : ''; $('idea-form').hidden = !d.enabled;
  $('idea-note').textContent = !d.enabled ? 'Las ideas están apagadas.'
    : 'Anota una idea aquí o díselo al avatar («anota esta idea»). Para desarrollarla dile «pensemos la idea de…»: la conversa contigo, busca en la web y al cerrar deja el borrador aquí.';
  const STATUS = { suelta: ['Anotada', ''], en_charla: ['En charla', 'warn'], borrador: ['Con borrador', 'ok'] };
  const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
  const sure = (text, fn) => btn(text, (b) => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }, 'small danger');
  $('idea-list').replaceChildren(...ideas.map((i) => {
    const [label, tone] = STATUS[i.status] || [i.status, ''], said = i.notes.filter((n) => n.kind === 'javier'), web = i.notes.filter((n) => n.kind === 'web');
    const draft = el('pre', { className: 'adk-pre idea-draft', textContent: i.draft });
    const li = el('li', {});
    const edit = btn('Corregir', () => {
      const t = el('input', { type: 'text', value: i.title, maxLength: 70, ariaLabel: 'Título' }), a = el('textarea', { value: i.draft || i.seed, rows: 14, ariaLabel: i.draft ? 'Borrador' : 'La idea' });
      li.replaceChildren(t, a, el('div', { className: 'row', style: 'margin-top:8px' }, btn('Guardar cambio', () => ideaAct(`/${i.id}`, { accion: 'cambiar', title: t.value, ...(i.draft ? { draft: a.value } : { seed: a.value }) }, 'Guardando…'), 'small primary'), btn('Cancelar', () => loadIdeas())));
      t.focus();
    });
    const notes = said.length || web.length ? el('details', {}, el('summary', { textContent: `Lo conversado (${said.length}) y lo hallado en la web (${web.length})` }),
      el('pre', { className: 'adk-pre', textContent: i.notes.map((n) => (n.kind === 'web' ? `🌐 [${n.source || 'web'}] ${n.text}` : `🗣 ${n.text}`)).join('\n\n') })) : null;
    li.append(el('div', { className: 'row between' }, el('strong', { textContent: i.title }), el('span', { className: `chip ${tone}`, textContent: label })),
      el('small', { className: 'muted', textContent: [i.project ? `estructura del proyecto ${i.project}` : '', `anotada ${fecha(i.created_at)}`, i.drafted_at ? `${i.project ? 'ordenada' : 'borrador'} ${fecha(i.drafted_at)} (${i.drafted_by})` : ''].filter(Boolean).join(' · ') }),
      i.draft ? el('details', { open: true }, el('summary', { textContent: 'Borrador' }), draft) : el('p', { style: 'margin:6px 0 0; white-space:pre-wrap', textContent: i.seed }),
      i.draft ? el('details', {}, el('summary', { textContent: 'La idea, como la dijiste' }), el('pre', { className: 'adk-pre', textContent: i.seed })) : null, notes,
      el('div', { className: 'row', style: 'margin-top:8px' }, btn(i.draft ? 'Volver a redactar' : 'Redactar borrador', () => ideaAct(`/${i.id}`, { accion: 'redactar' }, 'Redactando el borrador… puede tardar un minuto.'), i.draft ? 'small' : 'small primary'),
        edit, i.draft && d.canDoc ? sure('Pasar a Google Docs', () => ideaAct(`/${i.id}`, { accion: 'documento' }, 'Creando el documento…')) : null, sure('Borrar', () => ideaAct(`/${i.id}`, { accion: 'borrar' }))));
    if (i.draft && d.canDoc) li.querySelectorAll('button.danger').forEach((b) => { if (b.textContent === 'Pasar a Google Docs') b.className = 'small'; });
    return li;
  }));
}
$('idea-form')?.addEventListener('submit', async (e) => { e.preventDefault(); if (await ideaAct('', { text: $('idea-text').value }, 'Anotando…')) $('idea-text').value = ''; });

// Rutinas: consultas con horario que el avatar corre solo. Se crean por voz; aquí se ven, se pausan, se prueban y se borran.
async function loadCripto(keep) {
  const d = await json('cripto/analisis'), items = d.items || [];
  const tab = document.querySelector('[data-tab="cripto"]'); if (tab) tab.hidden = !d.enabled;
  if (!d.enabled) { $('cr-note').textContent = 'El modo cripto está apagado (CRIPTO_ENABLED).'; $('cr-list').replaceChildren(); $('cr-review').replaceChildren(); return; }
  if (!keep) $('cr-msg').textContent = '';
  const LIGHT = { verde: ['Verde', 'ok'], amarillo: ['Amarillo', 'warn'], rojo: ['Rojo', 'bad'] }, BY = { piso: 'piso de seguridad', jev: 'Jev', mayoria: 'mayoría', sin_mayoria: 'sin mayoría' };
  const usd = (v) => (v === null || v === undefined ? 'sin dato' : v >= 1 ? `${Math.round(v).toLocaleString('es-CO')} USD` : `${Number(v).toPrecision(3)} USD`);
  const pending = items.filter((a) => a.review && !a.reviewed_at);
  badge('cripto', pending.length);
  $('cr-count').textContent = `(${items.length})`;
  const row = (a) => {
    const [label, tone] = LIGHT[a.light] || [a.light, ''];
    let ballots = []; try { ballots = JSON.parse(a.ballots || '[]'); } catch { /* fila vieja */ }
    const li = el('li', {},
      el('div', { className: 'row between' }, el('strong', { textContent: `${a.name || 'Token'}${a.symbol && a.symbol.toLowerCase() !== String(a.name).toLowerCase() ? ` · ${a.symbol}` : ''}` }), el('span', { className: `chip ${tone}`, textContent: label })),
      el('small', { className: 'muted', textContent: [fecha(a.at), `decidió: ${BY[a.decided_by] || a.decided_by}`, a.jev_light && a.decided_by !== 'jev' ? `Jev: ${a.jev_light} (${a.jev_conf ?? '–'}), no se usó` : '', `liquidez ${usd(a.liquidity_usd)}`, `${a.seconds} s`].filter(Boolean).join(' · ') }),
      el('small', { className: 'muted', textContent: ballots.map((b) => `${b.label}: ${b.vote ? `${b.vote.light} ${Math.round(b.vote.confidence * 100)} %` : 'se abstuvo'}`).join(' · ') }),
      el('small', { className: 'muted mono', textContent: a.mint }), el('small', { className: a.outcome?.rug ? '' : 'muted', textContent: a._out }));
    if (a.reason) li.append(el('small', { textContent: a.reason }));
    if (a.reviewed_at) li.append(el('small', { className: 'muted', textContent: `Revisado ${fecha(a.reviewed_at)}${a.review_note ? `: ${a.review_note}` : ''}` }));
    if (a.review && !a.reviewed_at) {
      const note = el('input', { type: 'text', maxLength: 300, placeholder: 'Nota (opcional)' }); note.setAttribute('aria-label', 'Nota de la revisión');
      const b = el('button', { type: 'button', className: 'small primary', textContent: 'Marcar revisado' });
      b.addEventListener('click', async () => { $('cr-msg').textContent = 'Un momento…'; const r = await api(`cripto/analisis/${a.id}/revisado`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nota: note.value }) }); await loadCripto(true); $('cr-msg').textContent = r.ok ? 'Revisado. El semáforo no cambia: queda tu nota.' : `No se pudo (${r.status}).`; });
      li.append(el('div', { className: 'row' }, note, b));
    }
    return li;
  };
  // Lo que pasó después: rug, cambio de precio y de liquidez a las 24 h o 7 días.
  const outcomeText = (o) => !o?.known ? 'resultado: a las 24 h' : `a ${o.when === '7d' ? 'los 7 días' : 'las 24 h'}: ${o.gone ? 'el pool ya no existe' : [o.priceChange !== undefined ? `precio ${Math.round(o.priceChange * 100)} %` : '', o.liqChange !== undefined ? `liquidez ${Math.round(o.liqChange * 100)} %` : ''].filter(Boolean).join(', ')}${o.rug ? ' → RUG' : ''}`;
  for (const a of items) a._out = outcomeText(a.outcome);
  // Bandeja y posiciones en papel.
  const p = await json('cripto/papel').catch(() => ({ items: [] })), paper = p.items || [];
  const tray = paper.filter((x) => x.status === 'pendiente' || x.status === 'cierre_pendiente');
  badge('cripto', pending.length + tray.length);
  const decide = async (id, decision) => { $('cr-msg').textContent = 'Un momento…'; const r = await api(`cripto/papel/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision }) }); const x = await r.json().catch(() => ({})); await loadCripto(true); $('cr-msg').textContent = r.ok ? (decision === 'aprobar' ? `Anotada en papel al precio ${x.price} USD.` : decision === 'cerrar' ? 'La solicitud de cierre quedó en la bandeja.' : 'Descartada.') : (x.message || `No se pudo (${r.status}).`); };
  const money = (v) => (v === null || v === undefined ? '—' : `${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('es-CO', { maximumFractionDigits: 2 })} USD`);
  const prow = (x, buttons) => el('li', {},
    el('div', { className: 'row between' }, el('strong', { textContent: `#${x.id} ${x.name}${x.symbol && x.symbol.toLowerCase() !== x.name.toLowerCase() ? ` · ${x.symbol}` : ''}` }), el('span', { className: `chip ${x.pnl ? (x.pnl.pnl >= 0 ? 'ok' : 'bad') : ''}`, textContent: x.pnl ? `${money(x.pnl.pnl)} (${x.pnl.pct} %)` : { pendiente: 'Por aprobar', cierre_pendiente: 'Cierre por aprobar', abierta: 'Abierta', cerrada: 'Cerrada', descartada: 'Descartada' }[x.status] || x.status })),
    el('small', { className: 'muted', textContent: [`${money(Number(x.usd))} en papel`, x.origin === 'auto' ? `automática${x.exit_reason ? ` · cerró por ${({ perdida: 'pérdida', ganancia: 'ganancia', tiempo: 'tiempo', desaparecio: 'pool desaparecido' })[x.exit_reason] || x.exit_reason}` : ''}` : '', x.status === 'pendiente' ? `pedida ${fecha(x.at)} (${x.via})` : '', x.price_in ? `entrada ${x.price_in} USD` : '', x.price_out ? `salida ${x.price_out} USD` : x.priceNow ? `ahora ${x.priceNow} USD` : ''].filter(Boolean).join(' · ') }),
    ...(buttons.length ? [el('div', { className: 'row' }, ...buttons)] : []));
  const b = (t, fn, cls = 'small') => { const x = el('button', { type: 'button', className: cls, textContent: t }); x.addEventListener('click', fn); return x; };
  $('cr-tray-title').hidden = $('cr-tray-note').hidden = !tray.length;
  $('cr-tray').replaceChildren(...tray.map((x) => prow(x, [b(x.status === 'pendiente' ? 'Aprobar (anotar en papel)' : 'Aprobar cierre', () => decide(x.id, 'aprobar'), 'small primary'), b('Descartar', () => decide(x.id, 'descartar'))])));
  const rest = paper.filter((x) => !tray.includes(x));
  $('cr-paper').replaceChildren(...(rest.length ? rest.map((x) => prow(x, x.status === 'abierta' && x.origin !== 'auto' ? [b('Pedir cierre', () => decide(x.id, 'cerrar'))] : [])) : [el('li', { className: 'muted', textContent: 'Sin posiciones en papel. Pídelas aquí o al avatar («anota en papel 100 dólares en este token…»); quedan en la bandeja hasta que las apruebes.' })]));
  const form = $('cr-paper-form');
  form.onsubmit = async (e) => { e.preventDefault(); $('cr-msg').textContent = 'Un momento…'; const r = await api('cripto/papel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mint: $('cr-paper-mint').value.trim(), usd: Number($('cr-paper-usd').value) }) }); const x = await r.json().catch(() => ({})); if (r.ok) form.reset(); await loadCripto(true); $('cr-msg').textContent = r.ok ? `Quedó en la bandeja como #${x.id}.` : (x.message || `No se pudo (${r.status}).`); };
  // Fusible: límites que rigen (solo lectura) y sus últimas decisiones.
  const FZ = await json('cripto/limites').catch(() => null);
  if (FZ) {
    const LBL = { bank_usd: 'Banco', ticket_pct: 'Ticket (% del banco por posición)', max_abiertas: 'Máximo de posiciones abiertas', stop_diario_pct: 'Pérdida máxima del día (% del banco)', stop_semanal_pct: 'Pérdida máxima de 7 días (% del banco)', perdidas_seguidas: 'Pérdidas seguidas (24 h de pausa y 10 a media talla)', tope_costos_pct: 'Costo máximo de entrar y salir', tope_pool_pct: 'Máximo de la liquidez del pool', horario: 'Horario', zona: 'Zona horaria' };
    const unit = (k, v) => (k === 'bank_usd' ? `${v} USD` : /_pct$/.test(k) ? `${v} %` : String(v));
    const st = FZ.state || {}, eff = (st.effective || {})[FZ.strategy], file = (st.file || {})[FZ.strategy] || {};
    const halt = FZ.stop?.kill ? 'KILL ACTIVO: no se abre nada. Para quitarlo, borra el archivo KILL en la carpeta cripto del servidor. ' : FZ.stop?.paused ? 'EN PAUSA: no hay posiciones nuevas; las salidas siguen. Se quita diciendo «sigue cripto» en la página del avatar. ' : '';
    $('cr-fuse-note').textContent = halt + (!st.ok || !eff
      ? `SIN LÍMITES VÁLIDOS: ${st.error || 'la estrategia no tiene límites vigentes hoy'}. No se abre ninguna posición nueva; las salidas siguen funcionando.`
      : `El fusible es código: corre después del comité y decide si se abre una posición y de qué tamaño. Techos fijos: un token ${FZ.ceil.tokenPct} % del banco, todo lo abierto ${FZ.ceil.totalPct} %. Endurecer: por voz o chat, aplica ya. Aflojar: solo editando limits.json en el servidor, y cuenta desde mañana.`);
    const ul = $('cr-fuse-limits'); ul.replaceChildren();
    if (eff) for (const k of Object.keys(LBL)) {
      const li = document.createElement('li'), row = document.createElement('div'), a = document.createElement('span'), b = document.createElement('strong');
      a.textContent = `${LBL[k]}: `; b.textContent = unit(k, eff[k]); row.append(a, b);
      if (file[k] !== undefined && file[k] !== eff[k]) { const m = document.createElement('small'); m.className = 'muted'; m.textContent = ` · desde mañana: ${unit(k, file[k])}`; row.append(m); }
      li.append(row); ul.append(li);
    }
    const lg = $('cr-fuse-log'); lg.replaceChildren(); $('cr-fuse-log-title').hidden = !(FZ.log || []).length;
    for (const d of FZ.log || []) {
      const li = document.createElement('li'), chip = document.createElement('span'), t = document.createElement('span'), nums = document.createElement('details'), sm = document.createElement('summary'), pre = document.createElement('small');
      chip.className = `chip ${d.verdict === 'PASS' ? 'ok' : 'bad'}`; chip.textContent = d.verdict === 'PASS' ? 'Pasa' : 'Bloqueada';
      t.textContent = ` ${new Date(d.at).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })} · ${d.name || String(d.mint).slice(0, 6) + '…'}${d.origin === 'manual' ? ' · tuya' : ''} · ${d.verdict === 'PASS' ? `${d.size_usd} USD` : d.reason}`;
      sm.textContent = 'Números'; pre.className = 'muted'; pre.textContent = Object.entries(d.numbers || {}).map(([k, v]) => `${k}: ${v}`).join(' · '); nums.append(sm, pre);
      li.append(chip, t, nums); lg.append(li);
    }
  }
  // Escucha (X1) y papel automático (X2).
  const L = await json('cripto/escucha').catch(() => null);
  if (L) {
    const t = L.today || {}, ps = L.paper || {}, r = L.rules || {}, pr = L.paperRules || {};
    const state = !L.on ? 'Apagada (CRIPTO_ESCUCHA=0).' : L.paused ? 'En pausa.' : `Encendida: mira cada ${L.everyMin} min los tokens de Solana en tendencia, hasta ${L.perDay} análisis al día.`;
    $('cr-listen-note').textContent = `${state} ${L.fast?.everyS ? `Salidas vigiladas cada ${L.fast.everyS} s con la cotización en vivo${L.fast.at ? ` (última vuelta: ${L.fast.positions} abierta${L.fast.positions === 1 ? '' : 's'} en ${L.fast.ms} ms)` : ''}. ` : ''}Filtro: liquidez de ${Number(r.minLiq).toLocaleString('es-CO')} USD o más, entre ${r.minHours} horas y ${r.maxDays} días de vida, autoridades cerradas y los 10 mayores con menos de ${r.maxTop10} %. `
      + `Hoy: ${t.rounds || 0} vueltas, ${t.filtered || 0} descartados al revisar su ficha${Object.keys(t.why || {}).length ? ` (${Object.entries(t.why).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${v} por ${k}`).join(', ')})` : ''}, ${t.analyzed || 0} analizados${Object.keys(t.lights || {}).length ? ` (${Object.entries(t.lights).map(([k, v]) => `${v} ${k}`).join(', ')})` : ''}, ${t.opened || 0} abiertas y ${t.closed || 0} cerradas en papel.${t.capped ? ' Ya se llegó al tope de análisis de hoy.' : ''} `
      + (t.last ? `Última vuelta: ${t.last.list} en tendencia: ${t.last.seen} ya vistos antes${Object.entries(t.last.pre || {}).sort((x, y) => y[1] - x[1]).map(([k, v]) => `, ${v} fuera porque ${k}`).join('')}; ${t.last.checked ? `${t.last.checked} con la ficha revisada` : 'ninguno nuevo por revisar'}${t.last.waiting ? `, ${t.last.waiting} en espera` : ''}. ` : '')
      + (L.paperAuto ? `Papel automático: con verde abre ${pr.usd} USD de prueba (máximo ${pr.maxOpen} a la vez) y cierra sola con −${pr.stopPct} %, +${pr.takePct} % o a las ${pr.hours} h. ${ps.closed || 0} cerradas, ganancia neta en papel ${money(ps.net || 0)}${ps.winRate !== null && ps.winRate !== undefined ? `, ${ps.winRate} % con ganancia` : ''}, peor racha ${ps.worstStreak || 0}. ${ps.ready ? 'Ya cumple la condición para conversar el dinero real (necesita su propio plan).' : `Condición para pensar en dinero real: ${ps.need} cerradas con ganancia neta positiva.`}` : 'Papel automático apagado.')
      + (L.lastError ? ` Último error: ${L.lastError}` : '');
    const tog = async (accion) => { $('cr-msg').textContent = 'Un momento…'; const x = await api('cripto/escucha', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion }) }); await loadCripto(true); $('cr-msg').textContent = x.ok ? (accion === 'pausar' ? 'Escucha en pausa. Las posiciones abiertas se siguen vigilando.' : 'Escucha reanudada.') : `No se pudo (${x.status}).`; };
    $('cr-listen-actions').replaceChildren(...(L.on ? [b(L.paused ? 'Reanudar la escucha' : 'Pausar la escucha', () => tog(L.paused ? 'reanudar' : 'pausar'), L.paused ? 'small primary' : 'small')] : []));
    const STAGE = { analizado: 'analizado', filtrado: 'descartado', sin_dato: 'sin dato, se reintenta' };
    $('cr-listen-recent').replaceChildren(...(L.recent || []).slice(0, 8).map((x) => el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: x.name || `${x.mint.slice(0, 6)}…` }), el('span', { className: `chip ${x.reason === 'verde' ? 'ok' : x.reason === 'amarillo' ? 'warn' : x.reason === 'rojo' ? 'bad' : ''}`, textContent: x.stage === 'analizado' ? x.reason : STAGE[x.stage] || x.stage })),
      el('small', { className: 'muted', textContent: [fecha(x.at), x.stage !== 'analizado' ? x.reason : ''].filter(Boolean).join(' · ') }))));
  }
  // X3b: billetera del bot. La llave está en el firmante; aquí solo se ve y se manda apagar, encender, retirar o probar.
  const W = await json('cripto/billetera').catch(() => null);
  if (W) {
    const box = $('cr-w-box');
    if (!W.configured) { $('cr-w-note').textContent = 'Todavía no hay billetera: falta montar el servicio firmante (ver docs/firmante.md).'; box.hidden = true; $('cr-w-actions').replaceChildren(); $('cr-w-ops').replaceChildren(); }
    else if (W.error) { $('cr-w-note').textContent = `El firmante no respondió: ${W.error}`; box.hidden = true; }
    else {
      const L = W.limits || {}, pos = Object.entries(W.positions || {});
      $('cr-w-note').textContent = `${W.locked ? 'BLOQUEADO por pérdida total: solo se desbloquea en el firmante. ' : W.off ? `APAGADO${W.offReason ? ` (${W.offReason})` : ''}. ` : 'Encendido. '}Saldo: ${W.sol === null ? 'sin dato' : `${Number(W.sol).toFixed(4)} SOL${W.usd !== undefined ? ` (≈ ${money(W.usd)})` : ''}`}. Posiciones abiertas: ${pos.length}. Realizado: ${money(W.net || 0)} (hoy ${money(W.today?.net || 0)}). Topes: ${L.perTrade} USD por operación, pérdida máxima ${L.dayLoss} USD al día y ${L.totalLoss} en total; la compra no puede mover el precio más de ${L.maxImpactPct} %. En esta etapa el bot no compra con las señales.`;
      box.hidden = false; $('cr-w-qr').src = W.qr || ''; $('cr-w-bal').textContent = W.sol === null ? 'Saldo: sin dato' : `${W.usd !== undefined ? `${money(W.usd)} · ` : ''}${Number(W.sol).toFixed(4)} SOL`; $('cr-w-addr').textContent = W.address || '';
      $('cr-w-help').textContent = `Para cargarla: en Binance retira SOL por la red Solana a esta dirección (primero una prueba pequeña). Retiros del bot: solo a ${W.withdrawTo ? `${W.withdrawTo.slice(0, 6)}…${W.withdrawTo.slice(-4)}` : '(sin configurar: FIRMANTE_RETIRO_A)'}.`;
      const act = async (accion, extra = {}) => { if (window.__crBusy) return; window.__crBusy = true; for (const x of document.querySelectorAll('#cr-w-actions button')) x.disabled = true; $('cr-msg').textContent = accion === 'prueba' ? 'Comprando y vendiendo 1 USD… (unos 10 segundos)' : 'Un momento…'; try { const r = await api('cripto/billetera', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, ...extra }) }); const x = await r.json().catch(() => ({})); await loadCripto(true); $('cr-msg').textContent = r.ok ? (accion === 'prueba' ? `Prueba hecha: compró 1 USD${x.buy?.ms ? ` en ${(x.buy.ms.total / 1000).toFixed(1)} s` : ''} y vendió por ${x.sell?.receivedUsd} USD${x.sell?.ms ? ` en ${(x.sell.ms.total / 1000).toFixed(1)} s` : ''}.${x.spentSol !== undefined ? ` Costo real con comisiones: ${x.spentSol} SOL${x.spentUsd !== undefined ? ` (≈ ${x.spentUsd} USD)` : ''}.` : ''}` : accion === 'retirar' ? `Retiro de ${x.sol} SOL ${x.ok ? 'confirmado' : 'enviado'}.` : 'Hecho.') : (x.message || `No se pudo (${r.status}).`); } finally { window.__crBusy = false; } };
      const sure = (t, fn, cls = 'small') => { const x = el('button', { type: 'button', className: cls, textContent: t }); x.addEventListener('click', () => { if (x.dataset.sure) fn(); else { x.dataset.sure = '1'; x.textContent = `${t}: ¿seguro? Toca otra vez`; } }); return x; };
      $('cr-w-actions').replaceChildren(...[
        W.off || W.locked ? (W.locked ? null : sure('Encender el bot', () => act('encender'), 'small primary')) : b('Apagar el bot', () => act('apagar'), 'small danger'),
        !W.off && !W.locked ? sure('Prueba con 1 USD de BONK (compra y vende)', () => act('prueba')) : null,
        W.withdrawTo ? sure('Retirar todo a Binance', () => act('retirar')) : null,
      ].filter(Boolean));
      const KIND = { compra: 'Compra', venta: 'Venta', retiro: 'Retiro', apagado: 'Apagado', encendido: 'Encendido', bloqueo: 'Bloqueo', desbloqueo: 'Desbloqueo', rechazo: 'Rechazada' };
      $('cr-w-ops').replaceChildren(...(W.ops || []).slice(0, 10).map((o) => el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: `${KIND[o.kind] || o.kind}${o.mint ? ` · ${(W.positions?.[o.mint]?.name) || o.mint.slice(0, 6) + '…'}` : ''}` }), el('span', { className: `chip ${o.ok ? (o.pnl < 0 ? 'bad' : 'ok') : 'warn'}`, textContent: o.pnl !== undefined ? money(o.pnl) : o.usd !== undefined ? money(o.usd) : o.ok ? 'ok' : 'no' })),
        el('small', { className: 'muted', textContent: [fecha(o.at), o.note || '', o.by ? `por ${o.by}` : '', o.sig ? `firma ${String(o.sig).slice(0, 8)}…` : ''].filter(Boolean).join(' · ') }))));
    }
  }
  // Ranking.
  const k = await json('cripto/ranking').catch(() => ({ rows: [], evaluated: 0, pending: 0 }));
  $('cr-rank-note').textContent = k.evaluated ? `${k.evaluated} análisis con resultado${k.enough ? '' : ' (son pocos: con menos de 20 el ranking todavía no dice mucho)'}. Rojo acierta si hubo rug; verde si no lo hubo; amarillo no se cuenta. Rug = precio o liquidez −80 % o más, o el pool desapareció.` : `Aún no hay resultados: la primera revisión llega 24 horas después de cada análisis${k.pending ? ` (${k.pending} esperando)` : ''}.`;
  $('cr-rank').replaceChildren(...(k.rows || []).map((r, i) => el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: `${i + 1}. ${r.who}` }), el('span', { className: 'chip', textContent: `${r.rate === null ? 'sin votos verde o rojo' : `${r.rate} % de aciertos`}${r.brier === null || r.brier === undefined ? '' : ` · Brier ${r.brier}`}` })),
    el('small', { className: 'muted', textContent: `${r.evaluated} evaluados · ${r.hits} aciertos · ${r.falseGreen} falsos verdes · ${r.falseAlarm} falsas alarmas · ${r.yellow} amarillos` }))));
  // Estrategias versionadas: cada versión corre en papel junto a las demás y no se juzga antes de 30 cerradas.
  const TR = await json('cripto/estrategias').catch(() => null);
  if (TR) {
    $('cr-trials-note').textContent = `Cada versión corre en papel junto a las demás, con su propia cuenta. Cambiar un número es una versión nueva (se agrega en strategies/<nombre>.json y se despliega); una versión ya vista nunca cambia. Ninguna se juzga antes de 30 cerradas: promedio mayor que cero después de costos, y también sin la mejor operación. Escalera: «activa real <estrategia> v<n>» y «sube nivel» solo valen en la página del avatar; en real minijavi no ejecuta nada, te manda el ticket para operarlo a mano (25 % de la talla por 20 operaciones, 50 % por 20 más, luego 100 %) y baja sola si va mal.${(TR.errors || []).length ? ` OJO: ${TR.errors.join(' ')}` : ''}`;
    const tone = { pasa: 'ok', no_pasa: 'bad', pronto: '' }, word = { papel: 'En papel', retirada: 'Retirada', conflicto: 'En conflicto' };
    $('cr-trials').replaceChildren(...(TR.trials || []).map((t) => el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: `${t.strategy} v${t.version}` }), el('span', { className: `chip ${t.conflict ? 'bad' : tone[t.judge.verdict] || ''}`, textContent: t.conflict ? 'En conflicto: no abre' : t.judge.text })),
      el('small', { className: 'muted', textContent: `${t.ladder && t.ladder.mode === 'real' ? `REAL, escalón ${t.ladder.level} % de la talla (el ticket lo operas tú a mano) · ` : ''}${word[t.status] || t.status} · stop −${t.exit.stopPct} %, ganancia +${t.exit.takePct} %, ${t.exit.hours} h · ${t.open} abiertas · ${t.judge.closed} cerradas, neto ${money(t.judge.net)} · desde ${new Date(t.startedAt).toLocaleDateString('es-CO')}${t.note ? ` · ${t.note}` : ''}` }))));
  }
  // Libro sombra: lo que se vetó o bloqueó y cómo habría terminado, y lo que abriste contra el comité.
  const sh = k.shadow || { missed: [], saved: [], contra: [], pending: 0, resolved: 0 };
  $('cr-shadow-note').textContent = `Cuenta hipotética con el mismo plan del papel (stop, ganancia y tiempo): nada de esto se abrió. ${sh.resolved} con resultado y ${sh.pending} esperando su plazo. El Brier del ranking mide la calibración de la confianza: más bajo es mejor.`;
  const WHYX = { perdida: 'tocó el stop', ganancia: 'llegó a la ganancia', tiempo: 'se acabó el tiempo' };
  const srow = (x) => el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: x.name }), el('span', { className: `chip ${x.pnl_usd > 0 ? 'ok' : 'bad'}`, textContent: money(x.pnl_usd) })),
    el('small', { className: 'muted', textContent: `${new Date(x.at).toLocaleDateString('es-CO')} · ${x.why === 'fusible' ? `fusible (${x.detail})` : `comité: ${x.detail}`} · ${WHYX[x.exit_reason] || x.exit_reason} (${x.exit_pct} %) · con ${money(Number(x.size_usd))}` }));
  const crow = (x) => el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: `#${x.id} ${x.name}` }), el('span', { className: `chip ${x.pnl > 0 ? 'ok' : x.pnl < 0 ? 'bad' : ''}`, textContent: x.pnl === null ? 'abierta' : money(x.pnl) })), el('small', { className: 'muted', textContent: `${money(Number(x.usd))} en papel` }));
  const block = (title, items, row, total) => { const h = el('h4', { textContent: `${title} (${items.length})${items.length ? ` · ${money(total)}` : ''}` }); const ul = el('ul', { className: 'list' }); ul.replaceChildren(...(items.length ? items.map(row) : [el('li', {}, el('small', { className: 'muted', textContent: 'Nada todavía.' }))])); return [h, ul]; };
  const colorRow = (c) => el('li', {}, el('div', { className: 'row between' }, el('strong', { textContent: c.label }), el('span', { className: `chip ${!c.resolved ? '' : c.netUsd > 0 ? 'ok' : 'bad'}`, textContent: c.resolved ? money(c.netUsd) : 'esperando' })),
    el('small', { className: 'muted', textContent: c.resolved ? `${c.resolved} con resultado: ${c.won} habrían ganado y ${c.lost} perdido · promedio ${money(c.avgUsd)} por operación${c.avgPct === null ? '' : ` (${c.avgPct} %)`} · salidas: ${c.takes} por ganancia, ${c.stops} por stop, ${c.timeouts} por tiempo${c.pending ? ` · ${c.pending} esperando` : ''}${c.resolved < 30 ? ' · son pocos: todavía no dice mucho' : ''}` : `${c.pending} esperando su plazo de 48 h` }));
  const colorBlock = (sh.colors || []).length ? [el('h4', { textContent: 'Si se hubiera entrado, por color (hipotético, sin costos)' }), (() => { const ul = el('ul', { className: 'list' }); ul.dataset.page = '0'; ul.replaceChildren(...sh.colors.map(colorRow)); return ul; })()] : [];
  $('cr-shadow').replaceChildren(...colorBlock, ...block('Dijo que no y habría ganado', sh.missed, srow, sh.missedUsd), ...block('Dijo que no y habría perdido', sh.saved, srow, sh.savedUsd), ...block('Actuaste contra el comité', sh.contra, crow, sh.contraUsd));
  $('cr-review-title').hidden = !pending.length;
  $('cr-review').replaceChildren(...pending.map(row));
  $('cr-list').replaceChildren(...items.filter((a) => !pending.includes(a)).map(row));
  if (!items.length) $('cr-list').replaceChildren(el('li', { className: 'muted', textContent: 'Aún no hay análisis. Pega la dirección de un token en el chat o en Telegram y pide analizarlo.' }));
}

async function loadRoutines(keep) {
  const d = await json('rutinas'), list = d.routines || [], alive = list.filter((r) => r.status !== 'terminada');
  $('rut-count').textContent = d.enabled ? `(${alive.length} de ${d.max})` : '';
  $('rut-note').textContent = !d.enabled ? 'Las rutinas están apagadas.'
    : `Se crean hablando con el avatar: «todos los lunes a las 8 dime los interesados calientes», «a las 5 dime cómo va la batería del carro». Solo consultan: no cambian ni envían nada. Te llegan por Telegram y a tu placa; de noche esperan a la mañana, salvo las urgentes. Hoy van ${d.today} de ${d.daily} ejecuciones.`;
  if (!keep) $('rut-msg').textContent = '';
  const STATUS = { activa: ['Activa', 'ok'], pausada: ['En pausa', 'warn'], terminada: ['Terminada', ''] };
  const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
  const sure = (text, fn) => btn(text, (b) => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }, 'small danger');
  const act = async (id, body, working, out) => {
    $('rut-msg').textContent = working || 'Un momento…';
    const r = await api(`rutinas/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), x = await r.json().catch(() => ({}));
    await loadRoutines(true); $('rut-msg').textContent = x.message || (r.ok ? 'Hecho.' : `No se pudo (${r.status}).`);
    if (out && x.result) { const box = $(`rut-out-${id}`); if (box) { box.textContent = x.result; box.hidden = false; } }
  };
  $('rut-list').replaceChildren(...list.map((r) => {
    const [label, tone] = STATUS[r.status] || [r.status, ''];
    return el('li', {},
      el('div', { className: 'row between' }, el('strong', { textContent: r.title }), el('span', {}, r.urgent ? el('span', { className: 'chip warn', textContent: 'Urgente' }) : null, ' ', el('span', { className: `chip ${tone}`, textContent: label }))),
      el('small', { className: 'muted', textContent: [r.when, r.status === 'activa' && r.next_at ? `próxima ${fecha(r.next_at)}` : '', `${r.runs} ejecuci${r.runs === 1 ? 'ón' : 'ones'}`, r.fails ? `${r.fails} fallo${r.fails === 1 ? '' : 's'} seguido${r.fails === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') }),
      el('p', { style: 'margin:6px 0 0', textContent: r.prompt }),
      r.last_at ? el('details', {}, el('summary', { textContent: `Último resultado (${fecha(r.last_at)}${r.last_ok ? '' : ', falló'})` }), el('pre', { className: 'adk-pre', textContent: r.last_result })) : null,
      el('pre', { className: 'adk-pre', hidden: true, id: `rut-out-${r.id}` }),
      el('div', { className: 'row', style: 'margin-top:8px' },
        btn('Probar ahora', () => act(r.id, { accion: 'probar' }, 'Corriendo la rutina… puede tardar hasta un minuto.', true), 'small primary'),
        r.status === 'activa' ? btn('Pausar', () => act(r.id, { accion: 'pausar' })) : r.status === 'pausada' ? btn('Reanudar', () => act(r.id, { accion: 'reanudar' })) : null,
        r.status !== 'terminada' ? btn(r.urgent ? 'Quitar urgente' : 'Marcar urgente', () => act(r.id, { accion: 'urgente', urgente: !r.urgent })) : null,
        sure('Borrar', () => act(r.id, { accion: 'borrar' }))));
  }));
  const runs = d.runs || []; $('rut-runs-title').hidden = !runs.length;
  $('rut-runs').replaceChildren(...runs.map((x) => el('li', {},
    el('div', { className: 'row between' }, el('strong', { textContent: x.title }), el('span', { className: `chip ${!x.ok ? 'bad' : x.silent ? '' : 'ok'}`, textContent: !x.ok ? 'Falló' : x.silent ? 'Sin novedades' : x.delivered === 'pendiente' ? 'Esperando entrega' : x.delivered === 'descartada' ? 'No se entregó' : 'Entregada' })),
    el('small', { className: 'muted', textContent: [fecha(x.at), `${(x.ms / 1000).toFixed(1)} s`, x.untrusted ? 'incluye texto de terceros' : ''].filter(Boolean).join(' · ') }),
    x.silent ? null : el('p', { style: 'margin:6px 0 0; white-space:pre-wrap', textContent: x.result }))));
}

// Misiones: objetivos que el avatar sigue en segundo plano. Verlas con su actividad, pausar, reanudar, despertar, responder
// y eliminar, y el interruptor general. Se crean hablando (el avatar repite cómo la entendió y Javier confirma).
async function loadMissions(keep) {
  const d = await json('misiones'), list = d.missions || [], open = list.filter((m) => m.status !== 'completada' && m.status !== 'fallida');
  const tab = document.querySelector('[data-tab="misiones"]'); if (tab) tab.hidden = !d.enabled;
  $('mis-count').textContent = d.enabled ? `(${open.length} abierta${open.length === 1 ? '' : 's'})` : '';
  $('mis-note').textContent = !d.enabled ? 'Las misiones están apagadas (se encienden con MISIONES=1 en el servidor).'
    : 'Se crean hablando con el avatar: «vigila si sale la versión nueva de tal cosa y avísame». Cada una despierta sola, solo consulta (no envía ni cambia nada) y te avisa por Telegram cuando hay un resultado o necesita una decisión tuya.';
  if (!keep) $('mis-msg').textContent = '';
  const reqs = d.requests || [], pend = reqs.filter((r) => r.status === 'pendiente'), old = reqs.filter((r) => r.status !== 'pendiente').slice(0, 15);
  badge('misiones', list.filter((m) => m.status === 'esperando_usuario').length);
  const hold = $('mis-hold'); hold.hidden = !d.enabled || d.held === 'variable';
  hold.textContent = d.held ? 'Reanudar todas las misiones' : 'Pausar todas las misiones';
  hold.onclick = async () => { const r = await api('misiones/pausa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pausa: !d.held }) }), x = await r.json().catch(() => ({})); await loadMissions(true); $('mis-msg').textContent = x.message || (r.ok ? 'Hecho.' : `No se pudo (${r.status}).`); };
  if (d.held && !keep) $('mis-msg').textContent = d.held === 'variable' ? 'Pausa general por la variable MISIONES_PAUSA del servidor: ninguna despierta.' : 'Pausa general: ninguna misión despierta.';
  const STATUS = { activa: ['Activa', 'ok'], pausada: ['En pausa', 'warn'], esperando_usuario: ['Te espera', 'warn'], completada: ['Completada', ''], fallida: ['Detenida', 'bad'] };
  const btn = (text, fn, cls = 'small') => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
  const sure = (text, fn) => btn(text, (b) => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }, 'small danger');
  const act = async (id, body) => {
    $('mis-msg').textContent = 'Un momento…';
    const r = await api(`misiones/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), x = await r.json().catch(() => ({}));
    await loadMissions(true); $('mis-msg').textContent = x.message || (r.ok ? 'Hecho.' : `No se pudo (${r.status}).`);
  };
  const more = async (id, box) => {
    if (box.dataset.done) return; box.dataset.done = '1'; box.textContent = 'Cargando…';
    const r = await api(`misiones/${id}`), x = r.ok ? await r.json() : null;
    if (!x) { box.textContent = 'No se pudo cargar.'; return; }
    const notes = (x.notes || [])[0];
    box.textContent = [`NOTAS${notes ? ` (${fecha(notes.at)})` : ''}:`, notes ? notes.text : '(sin notas todavía)', '', 'DESPERTARES:', ...(x.wakes || []).map((w) => `${fecha(w.started_at)} · ${w.reason} · ${w.result || 'en curso'} · ${w.steps} pasos · ${w.tokens_in + w.tokens_out} tokens${w.cost_usd ? ` · ${w.cost_usd.toFixed(4)} USD` : ''}${w.detail ? ` · ${w.detail}` : ''}`), '', 'BITÁCORA:', ...(x.activity || []).map((l) => `${fecha(l.at)} · ${l.kind}: ${l.text}`)].join('\n');
  };
  // Solicitudes: lo que una misión propone. Aquí se ve COMPLETO lo que se haría; sí o no, una sola vez.
  const settle = async (id, body) => {
    $('mis-msg').textContent = 'Un momento…';
    const r = await api(`misiones/solicitudes/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), x = await r.json().catch(() => ({}));
    await loadMissions(true); $('mis-msg').textContent = x.message || (r.ok ? 'Hecho.' : `No se pudo (${r.status}).`);
  };
  const RQ = { pendiente: ['Pendiente', 'warn'], ejecutando: ['Ejecutando', 'warn'], ejecutada: ['Hecha', 'ok'], fallo: ['No se pudo', 'bad'], rechazada: ['Rechazada', ''], vencida: ['Venció', ''], cancelada: ['Cancelada', ''] };
  const reqRow = (r) => {
    const [label, tone] = RQ[r.status] || [r.status, ''], why = el('input', { type: 'text', placeholder: 'Motivo (opcional)', ariaLabel: 'Motivo del rechazo', maxLength: 200 });
    return el('li', {},
      el('div', { className: 'row between' }, el('strong', { textContent: `Solicitud #${r.id} · ${r.title}` }), el('span', { className: `chip ${tone}`, textContent: label })),
      r.tainted ? el('p', { style: 'margin:6px 0 0', textContent: '⚠️ Salió después de leer contenido de terceros (correos, páginas, noticias): revísala con cuidado.' }) : null,
      el('p', { style: 'margin:6px 0 0', textContent: `Quiere: ${r.summary}.` }),
      el('p', { className: 'muted', style: 'margin:4px 0 0', textContent: `Para qué: ${r.why}` }),
      r.detail ? el('pre', { className: 'adk-pre', textContent: r.detail }) : null,
      el('small', { className: 'muted', textContent: r.status === 'pendiente' ? `Pedida ${fecha(r.created)} · vence ${fecha(r.expires)} · no se ha hecho nada` : [`Pedida ${fecha(r.created)}`, r.decidedAt ? `decidida ${fecha(r.decidedAt)}${r.decidedBy ? ` (${r.decidedBy})` : ''}` : '', r.reason ? `motivo: ${r.reason}` : '', r.result].filter(Boolean).join(' · ') }),
      r.status === 'pendiente' ? el('div', { className: 'row', style: 'margin-top:8px' }, btn('Sí, hazlo', (b) => { if (b.dataset.sure) void settle(r.id, { decision: 'si' }); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }, 'small primary'), why, btn('No', () => settle(r.id, { decision: 'no', motivo: why.value.trim() }))) : null);
  };
  $('mis-req-title').hidden = !pend.length; $('mis-req').replaceChildren(...pend.map(reqRow));
  $('mis-old-title').hidden = !old.length; $('mis-old').replaceChildren(...old.map(reqRow));
  $('mis-list-title').hidden = !(pend.length || old.length);
  $('mis-list').replaceChildren(...list.map((m) => {
    const [label, tone] = STATUS[m.status] || [m.status, ''], det = el('pre', { className: 'adk-pre' });
    const reply = el('input', { type: 'text', placeholder: 'Tu respuesta a la misión', ariaLabel: 'Tu respuesta a la misión', maxLength: 600 });
    const details = el('details', {}, el('summary', { textContent: 'Notas, despertares y bitácora' }), det);
    details.addEventListener('toggle', () => { if (details.open) void more(m.id, det); });
    return el('li', {},
      el('div', { className: 'row between' }, el('strong', { textContent: `#${m.id} ${m.title}` }), el('span', { className: `chip ${tone}`, textContent: label })),
      el('small', { className: 'muted', textContent: [m.status === 'activa' && m.next ? `despierta ${fecha(m.next)}${m.nextWhy ? ` (${m.nextWhy})` : ''}` : m.why, `${m.wakes} despertar${m.wakes === 1 ? '' : 'es'} (hoy ${m.wakesToday} de ${m.wakesDay})`, `${m.tokens.toLocaleString('es-CO')} de ${m.budget.toLocaleString('es-CO')} tokens`, m.cost ? `${m.cost.toFixed(4)} USD` : '', `${m.steps} pasos por despertar`, m.hours].filter(Boolean).join(' · ') }),
      el('p', { style: 'margin:6px 0 0', textContent: m.instruction }),
      el('p', { className: 'muted', style: 'margin:4px 0 0', textContent: `Terminada cuando: ${m.doneWhen}` }),
      m.lastResult ? el('p', { style: 'margin:6px 0 0', textContent: `Lo último${m.lastAt ? ` (${fecha(m.lastAt)})` : ''}: ${m.lastResult}` }) : null,
      details,
      m.status === 'esperando_usuario' ? el('div', { className: 'row', style: 'margin-top:8px' }, reply, btn('Responder', () => { if (reply.value.trim()) void act(m.id, { accion: 'responder', respuesta: reply.value.trim() }); }, 'small primary')) : null,
      el('div', { className: 'row', style: 'margin-top:8px' },
        m.status === 'activa' ? btn('Revisar ahora', () => act(m.id, { accion: 'despertar' }), 'small primary') : null,
        m.status === 'activa' || m.status === 'esperando_usuario' ? btn('Pausar', () => act(m.id, { accion: 'pausar' })) : m.status === 'pausada' || m.status === 'fallida' ? btn('Reanudar', () => act(m.id, { accion: 'reanudar' })) : null,
        sure('Eliminar', () => act(m.id, { accion: 'eliminar' }))));
  }));
  if (!list.length && d.enabled) $('mis-list').replaceChildren(el('li', { className: 'muted', textContent: 'Aún no hay misiones.' }));
}

// Mis conversaciones: lo que Javier habló con el avatar (resumen y texto). Buscar, ver una completa y borrar una o todas.
async function loadTalks(keep) {
  const q = $('talk-q').value.trim(), when = $('talk-when').value;
  const d = await json(`mis-conversaciones?q=${encodeURIComponent(q)}&cuando=${encodeURIComponent(when)}`), list = d.talks || [];
  $('talk-count').textContent = d.enabled ? `(${d.total})` : '';
  $('talk-note').textContent = !d.enabled ? 'Guardar tus conversaciones está apagado.'
    : `Al cerrar cada conversación tuya (por voz, en el carro, en la placa o por Telegram) queda un resumen y lo que dijeron tú y el avatar. No se guarda lo que leyó de tus correos, archivos o páginas. ${d.days ? `El texto se borra a los ${d.days} días` : 'El texto no se borra'}${d.summaryDays ? ` y el resumen a los ${d.summaryDays}` : ''}. También puedes preguntarle al avatar: «¿qué hablamos de…?».`;
  if (!keep) $('talk-msg').textContent = !d.enabled ? '' : !list.length ? (q || when ? 'No hay conversaciones con eso.' : 'Todavía no hay ninguna guardada. Aparecerán aquí al cerrar tu próxima conversación.') : (q || when ? `${list.length} encontrada${list.length === 1 ? '' : 's'}.` : '');
  const sure = (text, fn) => { const b = el('button', { type: 'button', className: 'small danger', textContent: text }); b.addEventListener('click', () => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '¿Seguro? Toca otra vez'; } }); return b; };
  const done = async (r) => { const x = await r.json().catch(() => ({})); await loadTalks(true); $('talk-msg').textContent = x.message || (r.ok ? 'Hecho.' : `No se pudo (${r.status}).`); };
  $('talk-list').replaceChildren(...list.map((t) => {
    const full = el('pre', { className: 'adk-pre', textContent: 'Cargando…' }), det = el('details', {}, el('summary', { textContent: 'Ver la conversación completa' }), full);
    det.addEventListener('toggle', async () => { if (!det.open || det.dataset.got) return; det.dataset.got = '1'; const r = await api(`mis-conversaciones/${t.id}`), x = await r.json().catch(() => ({})); full.textContent = r.ok ? (x.body || 'El texto ya se borró por antigüedad; queda solo el resumen.') : 'No se pudo cargar.'; });
    return el('li', {},
      el('div', { className: 'row between' }, el('strong', { textContent: fecha(t.at) }), el('span', { className: 'chip', textContent: t.channel })),
      el('p', { style: 'margin:6px 0 0', textContent: t.summary || 'Sin resumen todavía (se hace a los pocos segundos de cerrar; por Telegram, tras 30 minutos sin escribir).' }),
      ...(t.snippets || []).map((s) => el('pre', { className: 'adk-pre', textContent: s })),
      el('small', { className: 'muted', textContent: `${t.turns} intervenci${t.turns === 1 ? 'ón tuya' : 'ones tuyas'}${t.gone ? ' · el texto ya se borró' : ''}` }),
      t.gone ? null : det,
      el('div', { className: 'row', style: 'margin-top:8px' }, sure('Borrar', async () => done(await api(`mis-conversaciones/${t.id}`, { method: 'DELETE' })))));
  }));
  $('talk-all').hidden = !d.total;
  $('talk-all').replaceChildren(sure(`Borrar todas (${d.total})`, async () => done(await api('mis-conversaciones/borrar-todo', { method: 'POST' }))));
}
$('talk-form')?.addEventListener('submit', (e) => { e.preventDefault(); loadTalks(); });
$('talk-when')?.addEventListener('change', () => loadTalks());

async function loadImages() {
  const { enabled, images } = await json('images');
  $('image-count').textContent = `(${images.length})`;
  $('image-note').textContent = images.length ? 'Todas las que le pides al avatar quedan aquí guardadas, con la descripción que diste. Toca una para verla completa.'
    : enabled ? 'Todavía no hay ninguna. Pídele al avatar, en modo dueño, que genere una imagen y quedará aquí.' : 'La generación de imágenes no está configurada en el servidor (falta su clave).';
  $('image-grid').replaceChildren(...images.map((i) => {
    const pic = el('a', { className: 'pic', href: i.url, target: '_blank', rel: 'noopener' }, el('img', { src: i.url, alt: i.prompt || 'Imagen generada', loading: 'lazy' }));
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Borrar' });
    del.addEventListener('click', async () => { if (del.dataset.sure) { await api(`images/${i.id}`, { method: 'DELETE' }); loadImages(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro? Toca otra vez'; } });
    return el('figure', {}, pic, el('figcaption', { textContent: i.prompt || 'Sin descripción guardada (generada antes de este cambio)' }),
      el('small', { textContent: `${fecha(i.at)}${i.format ? ` · ${i.format}` : ''} · ${Math.round(i.bytes / 1024)} KB` }),
      el('div', { className: 'row' }, el('a', { href: i.url, download: `imagen-${i.id}.${i.name.split('.').pop()}`, textContent: 'Descargar' }), del));
  }));
}

const STOPS = { verificado: 'Verificado: todas las comprobaciones pasaron', sin_comprobar: 'Terminó sin nada que comprobar (no hay sitio ni pruebas)', pasos: 'Se detuvo: llegó al límite de pasos y espera tu decisión', compuerta: 'Se detuvo: un paso de la tubería no dejó lo que debía', rondas: 'Pasó las comprobaciones, pero se acabaron las rondas sin cumplir la meta', sin_mejora: 'Pasó las comprobaciones, pero la última ronda no mejoró la meta', aprobacion: 'Plan listo: espera tu aprobación (no ha cambiado nada)', eleccion: 'Variantes listas: falta que elijas una (el proyecto no ha cambiado)', ramas: 'Ninguna variante pasó las comprobaciones (el proyecto no cambió)', pasadas: 'Se detuvo: máximo de pasadas y aún hay fallos',
  sin_progreso: 'Se detuvo: la última pasada no cambió nada', tiempo: 'Se detuvo: se acabó el tiempo', bloqueado: 'Se detuvo: necesita una decisión tuya', cancelado: 'Cancelado', fallo: 'Claude Code no pudo terminar' };
/** Resultado del ciclo del último encargo: por qué se detuvo y qué dijo cada comprobación del servidor (salida literal). */
function runBox(p) {
  const r = p.run;
  if (!r) return !p.check ? null : el('div', { style: `color:${p.check.ok ? 'var(--ok)' : 'var(--warn)'};white-space:pre-wrap`, textContent: p.check.ok
    ? `✓ Sitio revisado: ${p.check.pages} páginas, ${p.check.files} archivos, sin enlaces rotos` : `⚠ La revisión encontró ${p.check.issues.length} problemas:\n- ${p.check.issues.join('\n- ')}` });
  const good = r.stop === 'verificado';
  const head = el('div', { style: `color:${good ? 'var(--ok)' : 'var(--warn)'}`, textContent: `${good ? '✓' : '⚠'} ${STOPS[r.stop] || r.stop} · ${r.passes} ${r.passes === 1 ? 'pasada' : 'pasadas'} · ${Math.round(r.seconds / 60) || 1} min` });
  const gates = r.gates.map((g) => el('details', {}, el('summary', { style: `color:${g.ok ? 'var(--ok)' : 'var(--warn)'}`, textContent: `${g.ok ? '✓ pasa' : '✗ falla'} · ${g.label}${g.exit === null ? '' : ` · salida ${g.exit}`}${g.seconds ? ` · ${g.seconds} s` : ''}` }),
    el('pre', { textContent: g.output || '(sin salida)' })));
  const rv = r.review, review = !rv ? null : rv.verdict
    ? el('details', {}, el('summary', { style: `color:${rv.verdict === 'aprobar' ? 'var(--ok)' : 'var(--warn)'}`, textContent: `Revisor independiente: recomienda ${rv.verdict} (opinión, no decide)` }),
      el('pre', { textContent: `${rv.summary}\n${rv.checks.map((c) => `${c.pass ? '✓' : '✗'} ${c.check}: ${c.reason}`).join('\n')}` }))
    : el('small', { textContent: `Revisor independiente: no hubo revisión (${rv.error})` });
  const bkp = r.backup ? el('small', { style: 'color:var(--warn)', textContent: `Lo terminó el modelo de respaldo (${r.backup.model}) porque ${r.backup.reason}.` }) : null;
  const den = r.denied?.length ? el('details', {}, el('summary', { textContent: `El taller negó ${r.denied.reduce((n, x) => n + x.n, 0)} acciones y siguió sin ellas` }), el('pre', { textContent: r.denied.map((x) => `${x.tool}${x.n > 1 ? ` ×${x.n}` : ''}: ${x.why}`).join('\n') })) : null;
  const QUIEN = { regla: 'una regla fija', selector: 'el selector', javier: 'tú, en el encargo', proyecto: 'el patrón fijo del proyecto', defecto: 'nadie (por defecto)' };
  const pt = r.pattern, pat = !pt ? null : el('small', { textContent: `Forma de trabajo: ${PATRONES[pt.key] || pt.key}${pt.forced ? ' (forzado)' : ''} · lo eligió ${QUIEN[pt.by] || pt.by} · tamaño ${['pequeño', 'normal', 'exigente'][pt.size] || pt.size}${r.steps ? ` · ${r.steps} pasos${r.stepLimit ? ` (límite ${r.stepLimit} por pasada)` : ''}` : ''}. ${pt.reason}` });
  const gl = r.goal, goal = !gl ? null : el('small', { textContent: `Meta: ${gl.label} · ${gl.met ? 'cumplida' : 'NO cumplida'}${gl.rounds.length ? ` · ${gl.text} (${gl.rounds.length} de ${gl.max} rondas)` : ' · no se alcanzó a medir'}.` });
  const pp = r.pipe, pipe = !pp ? null : el('small', { textContent: `Tubería «${pp.label}»: ${pp.steps.map((x) => `${x.ok ? '✓' : '✗'} ${x.label} (${x.why || 'sin detalle'}; ${x.seconds} s)`).join(' → ') || 'no terminó ningún paso previo'}.` });
  return el('div', {}, head, pat, goal, pipe, bkp, den, ...gates, review);
}
const PATRONES = {};

/** Contrato del proyecto (H3): reglas tuyas para todos sus encargos; las que se comprueban mirando los archivos son una comprobación más. */
const CHECKS = { existe: 'debe existir', no_existe: 'no debe existir', contiene: 'debe contener', no_contiene: 'no debe contener' };
function contractBox(p) {
  const list = p.contract || [], msg = el('small', { textContent: '' });
  const rows = list.map((c) => {
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Quitar' });
    del.addEventListener('click', async () => {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = '¿Seguro? Quitar'; setTimeout(() => { del.dataset.sure = ''; del.textContent = 'Quitar'; }, 5000); return; }
      del.disabled = true; await api(`projects/${p.slug}/contrato`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'quitar', numero: c.id }) }); loadProjects();
    });
    const chk = c.check ? ` · lo comprueba el servidor: ${c.check.path || 'todo el proyecto'} ${CHECKS[c.check.cls] || c.check.cls}${c.check.text ? ` «${c.check.text}»` : ''}` : '';
    return el('div', { className: 'row between' }, el('div', {}, el('span', { className: 'tag', textContent: c.kind === 'listo' ? 'Listo cuando' : 'Nunca' }), ' ', el('span', { textContent: `#${c.id} ${c.text}` }), el('small', { style: 'display:block', textContent: `${fecha(c.at)} · ${c.origin}${chk}` })), del);
  });
  const kind = el('select', {}, el('option', { value: 'nunca', textContent: 'Nunca' }), el('option', { value: 'listo', textContent: 'Listo cuando' }));
  const text = el('input', { type: 'text', placeholder: 'La regla, por ejemplo: no usar Google Fonts', maxLength: 240, style: 'flex:1;min-width:12rem' });
  const cls = el('select', {}, el('option', { value: '', textContent: 'Sin comprobación automática' }), ...Object.entries(CHECKS).map(([v, t]) => el('option', { value: v, textContent: `La ruta ${t}…` })));
  const path = el('input', { type: 'text', placeholder: 'Ruta, por ejemplo sitio', maxLength: 120 }), find = el('input', { type: 'text', placeholder: 'Texto, por ejemplo fonts.googleapis.com', maxLength: 120 });
  const add = el('button', { type: 'button', className: 'small primary', textContent: 'Agregar regla' });
  add.addEventListener('click', async () => {
    add.disabled = true; msg.textContent = '';
    const r = await api(`projects/${p.slug}/contrato`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'agregar', tipo: kind.value, texto: text.value, clase: cls.value, ruta: path.value, buscar: find.value }) });
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { msg.textContent = `No se agregó: ${j.error || 'error'}`; add.disabled = false; return; }
    loadProjects();
  });
  return el('details', {}, el('summary', { textContent: list.length ? `Contrato del proyecto (${list.length} ${list.length === 1 ? 'regla' : 'reglas'})` : 'Contrato del proyecto (sin reglas)' }),
    el('small', { style: 'display:block', textContent: 'Reglas tuyas para TODOS los encargos de este proyecto. Las que tienen comprobación las revisa el servidor en cada encargo y, si no se cumplen, el taller las corrige.' }),
    ...rows, el('div', { className: 'row' }, kind, text), el('div', { className: 'row' }, cls, path, find), el('div', { className: 'row' }, add, msg));
}

/** Callejones sin salida (H2): lo que ya se probó en este proyecto y no funcionó; el taller lo recibe en cada encargo. */
const CALLEJON = { persiste: 'siguió fallando', parada: 'encargo detenido', negado: 'negado por el servidor', descartado: 'descartado por el taller' };
function deadEndsBox(p, working) {
  const list = p.deadEnds || []; if (!list.length) return null;
  const clear = el('button', { type: 'button', className: 'small', textContent: 'Olvidar la lista', disabled: working });
  clear.addEventListener('click', async () => {
    if (clear.dataset.sure !== '1') { clear.dataset.sure = '1'; clear.textContent = '¿Seguro? El taller podría repetir esos caminos. Toca otra vez'; setTimeout(() => { clear.dataset.sure = ''; clear.textContent = 'Olvidar la lista'; }, 6000); return; }
    clear.disabled = true; await api(`projects/${p.slug}/callejones`, { method: 'DELETE' }); loadProjects();
  });
  return el('details', {}, el('summary', { textContent: `Callejones sin salida (${list.length}): lo que ya no se repite` }),
    el('pre', { textContent: list.map((e) => `${fecha(e.at)} · ${CALLEJON[e.kind] || e.kind}${e.n > 1 ? ` ×${e.n}` : ''}\n  ${e.text}${e.task ? `\n  encargo: ${e.task}` : ''}`).join('\n') }), clear);
}

/** Patrón fijo del proyecto: sus encargos siguientes van con ese; "lo elige el selector" lo quita. */
/** Variantes en paralelo: cómo le fue a cada una y, mientras esperen, verlas y elegir (doble toque). */
function variantsBox(p, working) {
  const bs = p.run && p.run.branches; if (!bs || !bs.length) return null;
  const waiting = p.run.stop === 'eleccion' && (p.variants || []).length, msg = el('small', { textContent: '' });
  const rows = bs.map((b) => {
    const open = waiting && b.ok && p.variants.includes(b.n);
    const pick = open ? el('button', { type: 'button', className: 'small', textContent: 'Elegir esta', disabled: working }) : null;
    if (pick) { let armed = 0; pick.addEventListener('click', async () => {
      if (Date.now() - armed > 6000) { armed = Date.now(); pick.textContent = '¿Segura? Las demás se borran'; return; }
      pick.disabled = true; const r = await api(`projects/${p.slug}/variante`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n: b.n }) }); const data = r ? await r.json().catch(() => ({})) : {};
      msg.style.color = r && r.ok ? 'var(--ok)' : 'var(--warn)'; msg.textContent = data.text || data.error || 'No se pudo elegir.'; if (r && r.ok) loadProjects(); else pick.disabled = false; }); }
    return el('li', {}, el('div', { className: 'row' }, el('strong', { textContent: `Variante ${b.n}${p.run.picked === b.n ? ' · elegida' : ''}` }), el('span', { className: `chip ${b.ok ? 'ok' : 'bad'}`, textContent: b.ok ? 'Pasó' : 'Descartada' }),
      open && b.site ? el('a', { href: `./p/${p.slug}--v${b.n}/`, target: '_blank', rel: 'noopener', textContent: 'Verla' }) : null, pick),
      el('small', { textContent: `${b.ok ? b.note : b.why} · ${b.seconds} s · ${b.steps} pasos${b.gates.length ? ` · ${b.gates.map((g) => `${g.label} ${g.ok ? '✓' : '✗'}`).join(', ')}` : ''}` }));
  });
  return el('details', { open: !!waiting }, el('summary', { textContent: `Variantes (${bs.filter((b) => b.ok).length} de ${bs.length} pasaron)${waiting ? ' · falta elegir' : ''}` }), el('ul', { className: 'list' }, ...rows), msg);
}
function patternBox(p, patterns, working) {
  if (!patterns || !patterns.length) return null;
  const sel = el('select', { ariaLabel: `Forma de trabajo de ${p.name}`, disabled: working },
    el('option', { value: '', textContent: 'La elige el selector' }), ...patterns.map((x) => el('option', { value: x.key, textContent: `${x.label}${x.ready ? '' : ` (etapa ${x.stage}, aún no)`}`, selected: p.pattern === x.key })));
  const msg = el('small', { textContent: '' });
  sel.addEventListener('change', async () => {
    const r = await api(`projects/${p.slug}/patron`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ patron: sel.value }) });
    const chosen = patterns.find((x) => x.key === sel.value);
    msg.style.color = r && r.ok ? 'var(--ok)' : 'var(--warn)';
    msg.textContent = !(r && r.ok) ? 'No se pudo guardar.' : !chosen ? 'Guardado: lo decide el selector en cada encargo.' : chosen.ready ? `Guardado: los encargos siguientes van con ${chosen.label}.` : `Guardado, pero ${chosen.label} aún no existe: mientras tanto se trabaja con un solo agente y queda anotado.`;
  });
  return el('label', { className: 'row' }, el('small', { textContent: 'Forma de trabajo' }), sel, msg);
}

/** Publicar en GitHub: es un clic del dueño (con confirmación) y solo a un repositorio privado que ya exista. */
function publishBox(p, canPublish, working) {
  if (!p.versions.length) return null;
  const last = p.github ? `Publicado en ${p.github.repo} (rama ${p.github.branch}) el ${fecha(p.github.at)}, versión ${p.github.commit.slice(0, 7)}.` : '';
  if (!canPublish) return el('small', { textContent: last || 'Para publicar en GitHub falta TALLER_GITHUB_TOKEN en el servidor.' });
  const input = el('input', { type: 'text', placeholder: 'dueño/repositorio (privado y ya creado)', value: p.github ? p.github.repo : '', size: 34, ariaLabel: `Repositorio de GitHub para ${p.name}` });
  const btn = el('button', { type: 'button', className: 'small', textContent: 'Publicar en GitHub', disabled: working });
  const msg = el('small', { textContent: last });
  btn.addEventListener('click', async () => {
    const repo = input.value.trim();
    if (!repo) { msg.textContent = 'Escribe el repositorio como dueño/nombre.'; return; }
    if (btn.dataset.sure !== repo) { btn.dataset.sure = repo; btn.textContent = `¿Subir todas las versiones a ${repo}? Toca otra vez`; return; }
    btn.disabled = true; btn.textContent = 'Publicando…'; delete btn.dataset.sure;
    const r = await api(`projects/${p.slug}/publicar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repo }) });
    const data = r ? await r.json().catch(() => ({})) : {};
    btn.disabled = false; btn.textContent = 'Publicar en GitHub';
    if (r && r.ok) { msg.style.color = 'var(--ok)'; msg.textContent = `Publicado en ${data.published.repo}, rama ${data.published.branch}, versión ${data.published.commit.slice(0, 7)}.`; }
    else { msg.style.color = 'var(--warn)'; msg.textContent = `${data.error || 'No se pudo publicar.'}${data.files && data.files.length ? ` Archivos: ${data.files.join(', ')}` : ''}`; }
  });
  return el('div', {}, el('div', { className: 'row' }, input, btn), msg);
}

/** Cifras del taller en los últimos días: salen del registro de ciclos, sin ningún modelo. */
function showMetrics(m) {
  const box = $('project-metrics'), note = $('project-metrics-note').firstChild;
  if (!m || !m.runs) { box.replaceChildren(); note.textContent = m ? `Aún no hay encargos cerrados en los últimos ${m.days} días para calcular cifras.` : ''; return; }
  const tile = (value, label) => el('div', { className: 'tile' }, el('b', { textContent: value }), el('span', { textContent: label }));
  const top = m.blocking[0], gateName = { sitio: 'la revisión del sitio', pruebas: 'npm test', lint: 'npm run lint' };
  box.replaceChildren(
    tile(`${Math.round(m.rate * 100)} %`, `Encargos verificados (${m.verified} de ${m.runs})`),
    tile(m.avgPasses.toFixed(1).replace('.', ','), `Pasadas por encargo (9 de cada 10 en ${m.p90Passes} o menos)`),
    tile(m.usdPerVerified === null ? '—' : `US$ ${m.usdPerVerified.toFixed(2).replace('.', ',')}`, 'Por encargo verificado (equivalente de API)'),
    tile(top ? gateName[top.gate] || top.gate : 'Ninguna', top ? `Lo que más quedó fallando (${top.n} ${top.n === 1 ? 'vez' : 'veces'})` : 'Comprobación que quede fallando'));
  const rv = m.reviews, parts = [`Últimos ${m.days} días`];
  if (m.unchecked) parts.push(`${m.unchecked} sin nada que comprobar`);
  if (rv.aprobar || rv.rechazar) parts.push(`revisor: ${rv.aprobar || 0} aprobar, ${rv.rechazar || 0} rechazar`);
  if (m.cancelled) parts.push(`${m.cancelled} cancelados (no cuentan)`);
  note.textContent = `${parts.join(' · ')}. El costo es el equivalente a precio de API que informa Claude Code; con la suscripción no se cobra aparte.`;
  showPatterns(m);
}
/** Cifras por forma de trabajo: cuántos encargos, cuántos verificados, pasos y costo; y qué tan seguido se choca con el límite. */
function showPatterns(m) {
  const box = $('pattern-metrics'); if (!box) return;
  if (!m.tagged) { box.replaceChildren(el('small', { textContent: 'Las cifras por forma de trabajo aparecen con el primer encargo cerrado desde que existe el selector.' })); return; }
  const num = (v, d = 1) => (v === null || v === undefined ? '—' : Number(v).toFixed(d).replace('.', ','));
  const head = el('tr', {}, ...['Forma de trabajo', 'Encargos', 'Verificados', 'Tiempo', 'Tokens', 'Pasos (promedio)', 'Por verificado', 'Pararon por límite', 'Forzados'].map((t) => el('th', { textContent: t, scope: 'col' })));
  const rows = m.patterns.map((x) => el('tr', {}, el('th', { textContent: x.label, scope: 'row' }), el('td', { textContent: String(x.runs) }), el('td', { textContent: `${x.verified} (${Math.round(x.rate * 100)} %)` }),
    el('td', { textContent: x.avgSeconds == null ? '—' : `${Math.round(x.avgSeconds)} s` }), el('td', { textContent: x.avgTokens ? `${Math.round(x.avgTokens / 1000)} mil` : '—' }),
    el('td', { textContent: num(x.avgSteps) }), el('td', { textContent: x.usdPerVerified === null ? '—' : `US$ ${num(x.usdPerVerified, 2)}` }), el('td', { textContent: String(x.limited) }), el('td', { textContent: String(x.forced) })));
  const NOMBRE = ['pequeño', 'normal', 'exigente'], sz = m.sizes.filter((s) => s.runs).map((s) => `${s.runs} ${NOMBRE[s.size]}${s.runs === 1 ? '' : s.size === 1 ? 'es' : 's'} (límite ${s.limit || 'sin tope'}${s.limited ? `; ${s.limited} lo ${s.limited === 1 ? 'alcanzó' : 'alcanzaron'}` : ''})`);
  const sug = Object.entries(m.suggested || {}).map(([k, n]) => `${PATRONES[k] || k} ${n}`);
  const tub = (m.pipes || []).map((x) => `«${x.label}»: ${x.runs} ${x.runs === 1 ? 'terminado' : 'terminados'} (${x.verified} ${x.verified === 1 ? 'verificado' : 'verificados'})${x.plans ? `, ${x.plans} ${x.plans === 1 ? 'plan presentado' : 'planes presentados'}` : ''}${x.gate ? `, ${x.gate} ${x.gate === 1 ? 'detenido' : 'detenidos'} en un paso` : ''}`);
  box.replaceChildren(el('h3', { textContent: 'Por forma de trabajo' }), el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows))),
    ...((m.goals || []).length ? [el('small', { textContent: `Metas (evaluador-optimizador): ${m.goals.map((x) => `«${x.goal}» ${x.runs} ${x.runs === 1 ? 'encargo' : 'encargos'}, ${x.met} con la meta cumplida (${x.first} a la primera)${x.avgRounds ? `, ${num(x.avgRounds)} rondas en promedio` : ''}${x.capped ? `, ${x.capped} sin llegar tras el tope de rondas` : ''}${x.stalled ? `, ${x.stalled} sin mejora` : ''}${x.unmeasured ? `, ${x.unmeasured} sin poder medirse` : ''}`).join(' · ')}.` }), el('br')] : []),
    ...(m.variants && m.variants.runs ? [el('small', { textContent: `Variantes en paralelo: ${m.variants.runs} ${m.variants.runs === 1 ? 'encargo' : 'encargos'} · ${m.variants.picked} con variante elegida · ${m.variants.waiting} esperando tu elección · ${m.variants.none} sin ninguna variante buena. Cada variante gasta como un encargo entero.` }), el('br')] : []),
    ...(tub.length ? [el('small', { textContent: `Tuberías: ${tub.join(' · ')}. Tiempo y tokens son el promedio por encargo terminado (tokens = entrada nueva + salida de todas sus tandas, lectores y revisor incluidos).` }), el('br')] : []),
    el('small', { textContent: `Por tamaño: ${sz.join(' · ') || 'sin datos'}.${sug.length ? ` El selector (o tú) habría preferido otro patrón en: ${sug.join(', ')} ${sug.length === 1 && Object.values(m.suggested)[0] === 1 ? 'encargo' : 'encargos'}; todos se hicieron con un solo agente.` : ' Ningún encargo pidió otro patrón.'}` }));
}

/** Huellas de fallos (H4): qué tipo de fallo se repite en el taller, en cuántos encargos y proyectos, y si lo arregla solo. */
const GATE_NAME = { sitio: 'Sitio', diseno: 'Diseño', pruebas: 'Pruebas', lint: 'Lint', guardia: 'Pruebas protegidas', contrato: 'Contrato' };
async function showPrints() {
  const box = $('fail-prints'); if (!box) return;
  const { days = 30, failures = 0, prints = [] } = await json('taller/huellas').catch(() => ({}));
  if (!prints.length) { box.replaceChildren(el('small', { textContent: `Ningún fallo de las comprobaciones en los últimos ${days} días.` })); return; }
  const shown = (sig) => sig.replace(/^(<ruta>|<archivo>):?\s*/, '');
  const rows = prints.map((p) => el('li', {}, el('div', { className: 'row' }, el('span', { className: 'tag', textContent: GATE_NAME[p.gate] || p.gate }), el('strong', { textContent: shown(p.sig) }), p.fresh ? el('span', { className: 'tag', textContent: 'nuevo' }) : null),
    el('small', { style: 'display:block', textContent: `${p.runs} ${p.runs === 1 ? 'encargo' : 'encargos'} · ${p.count} ${p.count === 1 ? 'vez' : 'veces'} · lo arregló solo en ${p.fixed} de ${p.runs} · ${p.projects.join(', ')} · última ${fecha(p.last)}` }),
    el('details', {}, el('summary', { textContent: 'Ejemplo' }), el('pre', { textContent: p.example }))));
  box.replaceChildren(el('h3', { textContent: `Fallos por tipo (${days} días)` }),
    el('small', { style: 'display:block', textContent: `${failures} ${failures === 1 ? 'comprobación falló' : 'comprobaciones fallaron'} en ${days} días. Cada fila agrupa el mismo tipo de fallo sin importar el archivo o el valor concreto; «lo arregló solo» cuenta los encargos en que el taller lo corrigió en una pasada siguiente. Lo que más se repite es lo que conviene atacar con una regla del contrato o un cambio al taller.` }),
    el('ul', { className: 'list' }, ...rows));
}

/** Síntoma → pieza (H5): qué pieza del arnés conviene ajustar según lo que pasó. Solo informa; no cambia nada. */
async function showSymptoms() {
  const box = $('symptoms'); if (!box) return;
  const { days = 30, runs = 0, symptoms = [] } = await json('taller/sintomas').catch(() => ({}));
  box.replaceChildren(el('h3', { textContent: `Qué ajustar del taller (${days} días)` }),
    el('small', { style: 'display:block', textContent: symptoms.length ? `Con ${runs} encargos cerrados, esto es lo que se repite y la pieza del taller que lo atiende. Solo es una recomendación: no cambia nada solo.` : `Con ${runs} encargos cerrados no hay nada que se repita lo suficiente como para recomendar un ajuste.` }),
    ...(symptoms.length ? [el('ul', { className: 'list' }, ...symptoms.map((x) => el('li', {}, el('div', {}, el('span', { className: 'tag', textContent: x.piece_label }), ' ', el('span', { className: 'tag', textContent: `×${x.count}` })), el('strong', { style: 'display:block;overflow-wrap:anywhere', textContent: x.symptom }),
      el('small', { style: 'display:block', textContent: x.detail }), el('small', { style: 'display:block', textContent: `Qué hacer: ${x.action}` }))))] : []));
}

/** Cola del taller (H6): lo que el taller propone y lo que tú dejas en espera. Nada corre sin tu «sí» (aprobar es ese «sí»). */
const COLA = { propuesta: 'Propuesta', aprobada: 'Aprobada', en_curso: 'Corriendo', hecha: 'Hecha', fallida: 'Falló', descartada: 'Descartada', vencida: 'Vencida' };
async function showQueue() {
  const box = $('queue-box'); if (!box) return;
  const { enabled = false, busy = null, items = [], projects = [] } = await json('taller/cola').catch(() => ({}));
  if (!enabled) { box.replaceChildren(); return; }
  const act = async (body, btn) => { if (btn) btn.disabled = true; const r = await api('taller/cola', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r || !r.ok) { const j = r ? await r.json().catch(() => ({})) : {}; msg.textContent = `No se pudo: ${j.error || 'error'}`; if (btn) btn.disabled = false; return; } loadProjects(); };
  const msg = el('small', { textContent: '' }), open = items.filter((i) => ['propuesta', 'aprobada', 'en_curso'].includes(i.status)), closed = items.filter((i) => !open.includes(i)).slice(0, 8);
  const row = (i) => {
    const ok = i.status === 'propuesta' ? el('button', { type: 'button', className: 'small primary', textContent: 'Aprobar' }) : null, no = ['propuesta', 'aprobada'].includes(i.status) ? el('button', { type: 'button', className: 'small danger', textContent: 'Descartar' }) : null;
    if (ok) ok.addEventListener('click', () => act({ accion: 'aprobar', id: i.id }, ok));
    if (no) no.addEventListener('click', () => { if (no.dataset.sure !== '1') { no.dataset.sure = '1'; no.textContent = '¿Seguro?'; setTimeout(() => { no.dataset.sure = ''; no.textContent = 'Descartar'; }, 5000); return; } act({ accion: 'descartar', id: i.id }, no); });
    return el('li', {}, el('div', {}, el('span', { className: 'tag', textContent: COLA[i.status] || i.status }), ' ', el('span', { className: 'tag', textContent: i.origin === 'taller' ? 'la propuso el taller' : 'tuya' }), ' ', el('small', { textContent: `#${i.id} · ${i.project} · ${fecha(i.at)}` })),
      el('div', { style: 'overflow-wrap:anywhere', textContent: i.text }), i.result ? el('small', { style: 'display:block', textContent: i.result }) : null, ok || no ? el('div', { className: 'row' }, ok, no) : null);
  };
  const proj = el('select', {}, ...projects.map((n) => el('option', { value: n, textContent: n }))), text = el('input', { type: 'text', placeholder: 'Qué debe hacer, con los detalles', maxLength: 1500, style: 'flex:1;min-width:12rem' });
  const add = el('button', { type: 'button', className: 'small', textContent: 'Agregar a la cola' }); add.addEventListener('click', () => act({ accion: 'agregar', proyecto: proj.value, texto: text.value }, add));
  box.replaceChildren(el('h3', { textContent: `Cola del taller${open.length ? ` (${open.length})` : ''}` }),
    el('small', { style: 'display:block', textContent: `Al terminar un encargo, el taller puede proponer tareas siguientes; ninguna corre sin tu «sí». Las aprobadas corren una tras otra cuando el taller queda libre${busy ? ' (ahora está trabajando)' : ''}.` }),
    el('ul', { className: 'list' }, ...(open.length ? open.map(row) : [el('li', {}, el('small', { textContent: 'No hay nada pendiente.' }))])),
    ...(projects.length ? [el('div', { className: 'row' }, proj, text, add)] : []), msg,
    ...(closed.length ? [el('details', {}, el('summary', { textContent: `Ya cerradas (${closed.length})` }), el('ul', { className: 'list' }, ...closed.map(row)))] : []));
}

let projectTimer = null;
async function loadProjects() {
  const { enabled, busy, progress, projects, metrics, canPublish, backup, patterns } = await json('projects');
  for (const x of patterns || []) PATRONES[x.key] = x.label;
  const bk = $('project-backup');
  if (bk && backup) bk.textContent = backup.available
    ? `Respaldo si la suscripción de Claude no puede: ${backup.model} (se cobra por uso; hoy ${backup.usedToday} de ${backup.dailyMax || 'sin tope'}).`
    : `Sin modelo de respaldo para el taller: ${backup.problem}.`;
  showMetrics(metrics); showPrints(); showSymptoms(); showQueue();
  $('project-count').textContent = `(${projects.length})`;
  $('project-progress').textContent = !enabled ? 'El taller no está configurado en el servidor.' : busy ? progress : 'Sin encargos en curso.';
  $('project-list').replaceChildren(...projects.map((p) => {
    const sum = el('pre', { textContent: p.lastSummary || 'Sin resultado todavía.' });
    const chk = runBox(p);
    const a = p.audit, audit = !a ? null : el('details', {}, el('summary', { textContent: `Auditoría del ${fecha(a.at)} (${a.model}): ${a.findings.length} ${a.findings.length === 1 ? 'hallazgo' : 'hallazgos'}${a.failed.length ? ` · sin resultado de: ${a.failed.join(', ')}` : ''}` }),
      el('pre', { textContent: [...a.summaries.map((x) => `${x.focus}: ${x.text}`), '', ...a.findings.map((f) => `[${f.severity}] ${f.focus} · ${f.file || 'general'}\n  ${f.problem}${f.fix ? `\n  Arreglo: ${f.fix}` : ''}`)].join('\n') || 'Sin hallazgos.' }));
    const hist = !p.versions.length ? null : el('details', {}, el('summary', { textContent: `Versiones guardadas (${p.versions.length})` }), el('pre', { textContent: p.versions.map((v) => `${fecha(v.at)}  ${v.hash.slice(0, 7)}  ${v.message}`).join('\n') }));
    const pub = publishBox(p, canPublish, busy === p.slug);
    const ends = deadEndsBox(p, busy === p.slug), contract = contractBox(p);
    const del = el('button', { type: 'button', className: 'small danger', textContent: 'Eliminar proyecto', disabled: busy === p.slug, title: busy === p.slug ? 'Tiene un encargo en curso' : '' });
    del.addEventListener('click', async () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = '¿Seguro? Se borran el código y el sitio. Toca otra vez'; return; }
      del.disabled = true;
      const r = await api(`projects/${p.slug}`, { method: 'DELETE' });
      if (r && r.ok === false) { const e = (await r.json().catch(() => ({}))).error; del.textContent = e === 'ocupado' ? 'Tiene un encargo en curso' : 'No se pudo borrar'; return; }
      loadProjects();
    });
    const links = el('div', { className: 'row' }, p.url ? el('a', { href: p.url, target: '_blank', rel: 'noopener', textContent: 'Abrir sitio' }) : null, el('a', { href: `./owner/projects/${p.slug}/descargar`, textContent: 'Descargar código' }), del);
    const files = el('details', {}, el('summary', { textContent: `Archivos (${p.files.length})` }), el('pre', { textContent: p.files.join('\n') }));
    return el('li', {}, el('div', { className: 'row' }, el('strong', { textContent: p.name }), el('span', { className: 'tag', textContent: p.status })),
      el('small', { textContent: `${fecha(p.updatedAt)} · ${p.jobs} ${p.jobs === 1 ? 'encargo' : 'encargos'} · último: ${p.lastTask || 'ninguno'}` }), sum, chk, variantsBox(p, !!busy), patternBox(p, patterns, busy === p.slug), contract, ends, audit, hist, pub, links,
      p.qr ? el('img', { src: p.qr, alt: `Código QR de ${p.name}`, width: 160, height: 160 }) : null, files);
  }));
  const { jobs, passes = [], promptDays = 0, hooks = '' } = await json('jobs');
  // Casos de evaluación: encargos guardados para repetirlos con `npm run evaluar` (se corren aparte, nunca desde aquí).
  const { cases = [], min: minCases = 20 } = await json('evaluacion/casos').catch(() => ({}));
  const saved = new Set(cases.map((c) => `${c.slug}|${c.runAt}`));
  $('eval-count').textContent = cases.length ? `(${cases.length})` : '';
  $('eval-note').textContent = `Un caso guarda el encargo y cómo estaba el proyecto antes, para repetirlo y saber si un cambio al taller lo mejora. Se guardan con el botón «Guardar como caso» del registro de ejecuciones y se corren en tu computador con «npm run evaluar -- --casos casos-minijavi.json»; aquí no se ejecuta nada.${cases.length < minCases ? ` Con menos de ${minCases} casos el resultado es solo una tendencia (llevas ${cases.length}, más los 6 de ejemplo).` : ''}`;
  $('eval-download').hidden = !cases.length;
  $('eval-list').replaceChildren(...(cases.length ? cases.map((c) => {
    const del = el('button', { className: 'small danger', type: 'button', textContent: 'Quitar' });
    del.onclick = async () => { if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = '¿Seguro? Quitar'; setTimeout(() => { del.dataset.sure = ''; del.textContent = 'Quitar'; }, 5000); return; } del.disabled = true; await api(`evaluacion/casos/${c.id}`, { method: 'DELETE' }); loadProjects(); };
    const b = c.baseline;
    return el('li', {}, el('div', { className: 'row between' }, el('div', {}, el('strong', { textContent: c.name }), el('small', { style: 'display:block', textContent: `${c.hasBase ? `Parte del proyecto como estaba (${c.baseKb} KB)` : 'Parte de un proyecto vacío'}${b ? ` · esa vez: ${b.verified ? 'verificado' : b.stop} en ${b.seconds} s con ${b.model}` : ''} · guardado ${fecha(c.at)}` })), del));
  }) : [el('li', {}, el('small', { textContent: 'Aún no has guardado ningún caso.' }))]));
  // Resultados subidos: el archivo se lee aquí y solo viaja su resumen (bloque «panel»). Nada de él se ejecuta ni se inserta como HTML.
  const { runs = [] } = await json('evaluacion/corridas').catch(() => ({}));
  const dec = (v) => String(Math.round(Number(v) * 10) / 10).replace('.', ',');
  const pct = (x) => `${Math.round(x * 100)} %`, sideLine = (s) => `${s.verified} de ${s.started} verificados (${pct(s.rate)}) · ${s.seconds} s típico · US$ ${Number(s.usd).toFixed(2)}${s.design === null ? '' : ` · ${dec(s.design)} obs. de diseño`}`;
  $('eval-runs').replaceChildren(...(runs.length ? runs.map((r) => {
    const del = el('button', { className: 'small danger', type: 'button', textContent: 'Quitar' });
    del.onclick = async () => { if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = '¿Seguro? Quitar'; setTimeout(() => { del.dataset.sure = ''; del.textContent = 'Quitar'; }, 5000); return; } del.disabled = true; await api(`evaluacion/corridas/${r.id}`, { method: 'DELETE' }); loadProjects(); };
    const head = `${r.kind === 'comparacion' ? 'Comparación' : r.kind === 'posiciones' ? 'Tabla de posiciones' : 'Corrida'} · ${fecha(r.at)} · ${r.cases.length} ${r.cases.length === 1 ? 'caso' : 'casos'}${r.reps > 1 ? ` × ${r.reps}` : ''}${r.version ? ` · versión ${r.version}` : ''} · ${dec(r.minutes)} min`;
    const body = r.kind === 'posiciones'
      ? r.sides.map((x, i) => el('small', { style: 'display:block', textContent: `${i + 1}. ${x.config}: ${sideLine(x)}` }))
      : r.kind === 'comparacion'
      ? [el('small', { style: 'display:block', textContent: `A (${r.sides[0].config}): ${sideLine(r.sides[0])}` }), el('small', { style: 'display:block', textContent: `B (${r.sides[1].config}): ${sideLine(r.sides[1])}` }), el('small', { style: 'display:block', textContent: `Por casos: A mejor en ${r.wins.a}, B mejor en ${r.wins.b}, empate en ${r.wins.ties}.` })]
      : [el('small', { style: 'display:block', textContent: `${r.sides[0].config}: ${sideLine(r.sides[0])}` })];
    const d = r.delta, chip = d ? el('span', { className: `chip ${d.worse.length ? 'bad' : d.better.length ? 'ok' : ''}`, textContent: d.worse.length ? `Bajó en ${d.worse.length}` : d.better.length ? `Subió en ${d.better.length}` : 'Igual que la anterior' }) : null;
    const change = d ? el('small', { style: 'display:block', textContent: `Frente a la del ${fecha(d.previousAt)} (misma configuración): ${d.rate === 0 ? 'mismo porcentaje' : `${d.rate > 0 ? '+' : '−'}${Math.abs(Math.round(d.rate * 100))} puntos`}${d.worse.length ? ` · peor en: ${d.worse.join(', ')}` : ''}${d.better.length ? ` · mejor en: ${d.better.join(', ')}` : ''}.` }) : null;
    const failed = r.cases.filter((c) => c.ok.some((v) => v < c.n)), detail = failed.length ? el('details', {}, el('summary', { textContent: `Casos que no pasaron siempre (${failed.length})` }), ...failed.map((c) => el('small', { style: 'display:block', textContent: `${c.name}: ${c.ok.map((v, i) => `${r.kind === 'comparacion' ? (i ? 'B ' : 'A ') : r.kind === 'posiciones' ? `${r.sides[i].config.split(' · ')[0]} ` : ''}${v} de ${c.n}`).join(' · ')}` }))) : null;
    return el('li', {}, el('div', { className: 'row between' }, el('div', {}, el('strong', { textContent: head }), chip ? document.createTextNode(' ') : null, chip, ...body, change, detail), del));
  }) : [el('li', {}, el('small', { textContent: 'Aún no has subido ningún resultado.' }))]));
  $('eval-pick').onclick = () => $('eval-file').click();
  $('eval-file').onchange = async (ev) => {
    const f = ev.target.files[0], msg = $('eval-msg'); ev.target.value = ''; if (!f) return;
    if (f.size > 20 * 1024 * 1024) { msg.textContent = 'Ese archivo es demasiado grande para ser un resultado.'; return; }
    let panel; try { panel = JSON.parse(await f.text()).panel; } catch { panel = null; }
    if (!panel) { msg.textContent = 'Ese archivo no es un resultado de «npm run evaluar» (o es de una versión anterior, sin resumen).'; return; }
    const r = await api('evaluacion/corridas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(panel) });
    if (r.ok) { msg.textContent = 'Subido.'; return loadProjects(); }
    msg.textContent = (await r.json().catch(() => ({}))).message || 'No se pudo subir.';
  };
  const caseBtn = (p) => {
    if (Number(p.pass) !== 1 || p.stage || ['revisor', 'auditor'].includes(p.pattern)) return '';
    if (saved.has(`${p.slug}|${p.run_at}`)) return 'Guardado';
    const b = el('button', { className: 'small', type: 'button', textContent: 'Guardar como caso' });
    b.onclick = async () => { b.disabled = true; const r = await api('evaluacion/casos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: p.slug, runAt: p.run_at }) }); if (r.ok) return loadProjects(); const e = await r.json().catch(() => ({})); b.replaceWith(el('small', { textContent: e.message || 'No se pudo guardar.' })); };
    return b;
  };
  const row = (cells, tag) => el('tr', {}, ...cells.map((c) => el(tag, c instanceof Node ? {} : { textContent: c }, ...(c instanceof Node ? [c] : []))));
  const dur = (s) => (s < 90 ? `${s} s` : `${min(s)} min`), kilo = (t) => (t >= 1000 ? `${(t / 1000).toFixed(t >= 10000 ? 0 : 1)} mil` : String(t));
  const PATRON = { agente_unico: 'Agente único', revisor: 'Revisor', auditor: 'Auditor' };
  const hooksOf = (p) => { try { const h = JSON.parse(p.hooks || '{}'); const t = [h.blocked ? `${h.blocked} ${h.blocked === 1 ? 'bloqueo' : 'bloqueos'}` : '', h.capped ? `${h.capped} por tope` : '', h.limited ? 'límite de pasos' : '', h.fixed ? `${h.fixed} ${h.fixed === 1 ? 'aviso' : 'avisos'}` : ''].filter(Boolean).join(' · '); if (!t) return '—'; const s = el('span', { textContent: t }); s.title = (h.items || []).map((i) => `${i.k} (${i.tool}): ${i.why}`).join('\n'); return s; } catch { return '—'; } };
  // Registro de ejecuciones: una fila por pasada, con lo necesario para repetir una falla.
  const toolsOf = (p) => { try { return Object.entries(JSON.parse(p.tools || '{}')).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ×${v}`).join(', '); } catch { return ''; } };
  const promptBtn = (p) => { const b = el('button', { className: 'small', type: 'button', textContent: 'Ver' }); b.onclick = async () => { b.disabled = true; try { const r = await json(`jobs/pasada/${p.id}`); const pre = el('pre', { className: 'prompt', textContent: r.prompt || 'Ya se borró.' }); b.replaceWith(pre); } catch { b.textContent = 'No se pudo'; } }; return b; };
  $('passes-table').replaceChildren(row(['Fecha', 'Proyecto', 'Patrón', 'Modelo', 'Duración', 'Pasos', 'Turnos', 'Tokens (entrada / salida / caché)', 'USD equiv.', 'Resultado', 'Herramientas', 'Ganchos', 'Prompt', 'Evaluación'], 'th'), ...(passes.length ? passes.map((p) => row([
    fecha(p.at), `${p.slug}${Number(p.pass) > 1 ? ` (pasada ${p.pass})` : ''}`, (PATRON[p.pattern] || p.pattern) + (p.stage ? ` · ${p.stage}` : ''), p.model + (Number(p.backup) ? ' (respaldo)' : ''), dur(Number(p.seconds)), n(p.steps), n(p.turns),
    `${kilo(Number(p.tokens_in))} / ${kilo(Number(p.tokens_out))} / ${kilo(Number(p.tokens_cache))}`, Number(p.usd).toFixed(2), Number(p.ok) ? 'Terminó' : `No terminó (${p.result})`, toolsOf(p) || '—', hooksOf(p), Number(p.has_prompt) ? promptBtn(p) : '—', caseBtn(p)], 'td')) : [row(['Aún no hay ejecuciones registradas (se guardan desde esta versión).'], 'td')]));
  $('passes-note').textContent = `${promptDays ? `El prompt de cada pasada se guarda ${promptDays} días.` : 'El prompt de cada pasada no se guarda (TALLER_PROMPT_DIAS=0).'} Ganchos del taller: ${hooks || 'sin dato'}.`;
  $('jobs-table').replaceChildren(row(['Fecha', 'Proyecto', 'Modelo', 'Duración', 'Pasos', 'USD equiv.', 'Resultado', 'Revisión'], 'th'), ...(jobs.length ? jobs.map((j) => row([
    fecha(j.at), j.slug + (Number(j.repair) ? ' (corrección)' : ''), j.model, j.seconds < 90 ? `${j.seconds} s` : `${min(j.seconds)} min`, n(j.turns), Number(j.usd).toFixed(2),
    Number(j.ok) ? 'Terminó' : 'No terminó', j.issues === null ? 'Sin sitio' : Number(j.issues) ? `${j.issues} fallos` : 'Sin fallos'], 'td')) : [row(['Aún no hay encargos registrados (se guardan desde esta versión).'], 'td')]));
  clearTimeout(projectTimer); if (busy && !document.querySelector('[data-view="taller"]').hidden) projectTimer = setTimeout(loadProjects, 5000); // mientras trabaja, se actualiza solo
}

// ---------- dispositivos ----------
async function loadDevices() {
  loadSpotify(); loadTesla(); loadGoogle();
  const devices = await json('devices');
  $('list').replaceChildren(...devices.map((d) => {
    const btn = el('button', { type: 'button', className: 'small danger', textContent: 'Revocar' });
    btn.addEventListener('click', async () => { await api(`devices/${d.id}`, { method: 'DELETE' }); refresh(); });
    return el('li', {}, el('div', { className: 'row between' }, el('div', {}, el('strong', { textContent: d.name + (d.current ? ' (este)' : '') + (d.gadget ? ' · de bolsillo' : '') }), el('small', { style: 'display:block', textContent: `Registrado ${fecha(d.createdAt)} · último uso ${fecha(d.lastSeen)}` })), btn));
  }));
}

// Javi de bolsillo: el pase se muestra una sola vez (el servidor no lo guarda en claro).
$('gadget-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const r = await api('gadgets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: $('gadget-name').value }) });
  if (!r.ok) return;
  const out = await r.json();
  $('gadget-token').value = out.token; $('gadget-out').hidden = false; $('gadget-name').value = '';
  $('gadget-note').textContent = `Pase de «${out.name}» creado${out.expires ? `; vence el ${fecha(out.expires)}` : '; no vence'}. Cópialo ahora: no se vuelve a mostrar.`;
  loadDevices();
});
$('gadget-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('gadget-token').value); $('gadget-copy').textContent = 'Copiado'; } catch { $('gadget-token').select(); } });

// Spotify: la cuenta se conecta aqui (el avatar pone la musica por Spotify y, si no puede, por YouTube).
const SPOTIFY_BACK = { ok: 'Cuenta de Spotify conectada.', cancelado: 'No se conectó: la autorización se canceló en Spotify.', error: 'No se pudo conectar con Spotify. Inténtalo de nuevo.' };
let spotifyBack = new URLSearchParams(location.search).get('spotify') || '';
if (spotifyBack) history.replaceState(null, '', location.pathname + location.hash); // la marca de vuelta no se queda en la dirección
async function loadSpotify() {
  let st; try { st = await json('spotify'); } catch { return; }
  $('spotify-card').hidden = !st.configured;
  if (!st.configured) return;
  $('spotify-state').textContent = st.connected ? `Conectado${st.name ? ` como ${st.name}` : ''} desde ${fecha(st.since)}.` : 'Sin conectar: la música sale solo por YouTube.';
  $('spotify-state').className = st.connected ? 'ok' : '';
  $('spotify-note').textContent = [SPOTIFY_BACK[spotifyBack] || '', st.error || '', st.connected ? `Spotify pide volver a conectar cada 6 meses (hacia ${fecha(st.expires)}). Necesita cuenta Premium.` : 'Te lleva a Spotify para autorizar y vuelve aquí. Necesita cuenta Premium.'].filter(Boolean).join(' ');
  $('spotify-connect').textContent = st.connected ? 'Volver a conectar' : 'Conectar Spotify';
  if (st.connected && !st.remote) $('spotify-note').textContent += ' Para controlarlo desde el Javi de bolsillo falta un permiso: pulsa «Volver a conectar».';
  $('spotify-disconnect').hidden = !st.connected;
}
$('spotify-connect').addEventListener('click', async () => {
  const r = await api('spotify/connect', { method: 'POST' });
  const d = await r.json().catch(() => ({}));
  if (r.ok && typeof d.url === 'string' && d.url.startsWith('https://accounts.spotify.com/')) location.href = d.url;
  else $('spotify-note').textContent = 'No se pudo iniciar la conexión con Spotify.';
});
$('spotify-disconnect').addEventListener('click', async () => { await api('spotify', { method: 'DELETE' }); spotifyBack = ''; loadSpotify(); });

// Google: solo lectura (por ahora, la agenda). El permiso que se pide no deja crear ni cambiar nada.
const GOOGLE_BACK = { ok: 'Cuenta de Google conectada.', cancelado: 'No se conectó: cancelaste la autorización en Google.', error: 'No se pudo conectar con Google.' };
const GOOGLE_PARTS = { agenda: 'la agenda', correo: 'el correo', drive: 'Drive', crear: 'crear documentos' };
let googleBack = new URLSearchParams(location.search).get('google') || '', googleWhy = new URLSearchParams(location.search).get('motivo') || '';
if (googleBack) history.replaceState(null, '', location.pathname + location.hash);
async function loadGoogle() {
  let st; try { st = await json('google'); } catch { return; }
  const off = !st.configured && /apagado|modo negocio|modo dueño/.test(st.problem || '');
  $('google-card').hidden = off; if (off) return;
  const parts = (st.parts || []).map((p) => GOOGLE_PARTS[p] || p).join(', ');
  $('google-state').textContent = !st.configured ? `Sin configurar: ${st.problem}.` : st.connected ? `Conectado${st.account ? ` como ${st.account}` : ''} desde ${fecha(st.since)}. Puede: ${parts || 'nada todavía'}.` : 'Sin conectar: el avatar no puede ver tu agenda.';
  $('google-state').className = st.connected ? 'ok' : '';
  $('google-note').textContent = [GOOGLE_BACK[googleBack] ? `${GOOGLE_BACK[googleBack]}${googleBack === 'error' && googleWhy ? ` (${googleWhy})` : ''}` : '', st.error || '', (st.missing || []).length ? `Falta permiso para ${st.missing.map((p) => GOOGLE_PARTS[p] || p).join(', ')}: vuelve a conectar.` : '',
    st.connected ? `Lee tu agenda, tu correo y tu Drive; solo puede crear archivos nuevos en la carpeta «minijavi» y no puede cambiar, compartir ni borrar los tuyos. Al pedirle un correo o un archivo, su texto se le entrega al modelo de lenguaje para que te lo cuente; no se guarda. Consultas de hoy: ${st.usedToday} de ${st.dailyLimit}.` : st.configured ? 'Te lleva a Google para autorizar y vuelve aquí. Solo se pide permiso de LECTURA: el avatar no puede crear, cambiar ni borrar nada.' : `Dirección de retorno para registrar en Google Cloud: ${st.redirect || '(falta PUBLIC_URL)'}`].filter(Boolean).join(' ');
  // Lo que el avatar ha creado en tu Drive (solo puede tocar esos archivos).
  $('google-made').replaceChildren(...(st.created || []).map((f) => el('li', {}, el('a', { href: `https://docs.google.com/${{ hoja: 'spreadsheets', presentacion: 'presentation' }[String(f.kind).replace('agregado:', '')] || 'document'}/d/${encodeURIComponent(f.file_id)}/edit`, target: '_blank', rel: 'noopener', textContent: `${f.title || 'Archivo'} (${String(f.kind).replace('agregado:', 'se le agregó a ')})` }), el('small', { className: 'muted', textContent: ` · ${fecha(f.at)} · ${f.chars} caracteres · ${f.source}` }))));
  $('google-made-title').hidden = !(st.created || []).length; if (st.createdToday) $('google-made-title').textContent = `Creados por el avatar (hoy ${st.createdToday.n} de ${st.createdToday.limit})`;
  $('google-connect').hidden = !st.configured; $('google-connect').textContent = st.connected ? 'Volver a conectar' : 'Conectar Google';
  $('google-disconnect').hidden = !st.connected;
}
$('google-connect').addEventListener('click', async () => {
  const r = await api('google/connect', { method: 'POST' });
  const d = await r.json().catch(() => ({}));
  if (r.ok && typeof d.url === 'string' && d.url.startsWith('https://accounts.google.com/')) location.href = d.url;
  else $('google-note').textContent = d.message ? `No se pudo iniciar: ${d.message}.` : 'No se pudo iniciar la conexión con Google.';
});
$('google-disconnect').addEventListener('click', async () => { await api('google', { method: 'DELETE' }); googleBack = ''; loadGoogle(); });

// Tesla: solo lectura (batería, carga, seguros, clima). El avatar no puede enviarle órdenes al carro.
const TESLA_BACK = { ok: 'Cuenta de Tesla conectada.', cancelado: 'No se conectó: la autorización se canceló en Tesla.', error: 'No se pudo conectar con Tesla. Inténtalo de nuevo.' };
let teslaBack = new URLSearchParams(location.search).get('tesla') || '';
if (teslaBack) history.replaceState(null, '', location.pathname + location.hash);
async function loadTesla() {
  let st; try { st = await json('tesla'); } catch { return; }
  $('tesla-card').hidden = !st.configured;
  if (!st.configured) return;
  $('tesla-state').textContent = st.connected ? `Conectado desde ${fecha(st.since)}${st.vehicles.length ? ` · ${st.vehicles.join(', ')}` : ''}.` : 'Sin conectar: el avatar no puede consultar el carro.';
  $('tesla-state').className = st.connected ? 'ok' : '';
  $('tesla-note').textContent = [TESLA_BACK[teslaBack] || '', st.error || '', st.connected && !st.location ? 'Falta el permiso de ubicación (sirve para trayectos y cargadores cuando el navegador del carro no la entrega): pulsa «Volver a conectar».' : '', st.connected ? `Solo lectura${st.location ? ' (datos del carro y su ubicación)' : ''}. Consultas de hoy: ${st.usedToday} de ${st.dailyLimit} (Tesla cobra por uso). Hay que volver a conectar cada 3 meses (hacia ${fecha(st.expires)}).` : 'Te lleva a Tesla para autorizar y vuelve aquí. Solo se pide permiso para leer datos del vehículo y su ubicación, no para enviarle órdenes.'].filter(Boolean).join(' ');
  $('tesla-connect').textContent = st.connected ? 'Volver a conectar' : 'Conectar Tesla';
  $('tesla-disconnect').hidden = !st.connected;
}
$('tesla-connect').addEventListener('click', async () => {
  const r = await api('tesla/connect', { method: 'POST' });
  const d = await r.json().catch(() => ({}));
  if (r.ok && typeof d.url === 'string' && d.url.startsWith('https://auth.tesla.com/')) location.href = d.url;
  else $('tesla-note').textContent = 'No se pudo iniciar la conexión con Tesla.';
});
$('tesla-disconnect').addEventListener('click', async () => { await api('tesla', { method: 'DELETE' }); teslaBack = ''; loadTesla(); });

$('form').addEventListener('submit', async (ev) => {
  ev.preventDefault(); $('msg').textContent = '';
  const res = await api('register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: $('secret').value, name: $('name').value }) });
  $('secret').value = '';
  if (res.ok) { refresh(); return; }
  const err = await res.json().catch(() => ({}));
  $('msg').textContent = err.error === 'bloqueado' ? `Demasiados intentos. Espera ${Math.ceil(err.seconds / 60)} minutos.` : 'Clave incorrecta.';
});
refresh();
