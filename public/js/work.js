// Franja de trabajo: arriba, el avatar en pequeño haciendo lo que el servidor está haciendo (planear, programar,
// corregir, revisar, terminar, pintar una imagen). Reemplaza la barra de texto del taller. Tocarla abre el detalle.
// Los dibujos son fijos (no llevan datos); todo texto que viene del servidor se pone con textContent.

const FACE = 'bolsillo/mini/base.png';
const body = (x = 4) => `<path class="ws-cuerpo" d="M${x} 104c0-20 12-30 30-30s30 10 30 30z"/><image class="ws-cabeza" href="${FACE}" x="${x}" y="14" width="62" height="62"/>`;

const SCENES = {
  planear: `<rect x="74" y="14" width="64" height="62" rx="5" fill="#132a55" stroke="#2c4f93"/>
    <path class="ws-trazo" d="M82 26h30"/><rect class="ws-trazo t2" x="82" y="34" width="20" height="14" rx="2"/>
    <rect class="ws-trazo t3" x="108" y="34" width="22" height="14" rx="2"/><path class="ws-trazo t4" d="M92 48v8h27v-8M82 66h48"/>
    <g class="ws-bombillo"><circle cx="60" cy="14" r="7" fill="#ffd45e"/><rect x="57" y="20" width="6" height="4" rx="1" fill="#c9a23c"/>
      <path d="M60 3v-3M49 7l-2-2M71 7l2-2" stroke="#ffd45e" stroke-width="1.6" stroke-linecap="round"/></g>
    ${body(6)}<circle class="ws-mano" cx="66" cy="70" r="5"/><rect x="66" y="58" width="3" height="14" rx="1.5" fill="#ffd45e" transform="rotate(28 67 65)"/>`,
  programar: `<rect x="80" y="10" width="62" height="46" rx="5" fill="#0a1020" stroke="#2c4f93"/>
    <rect class="ws-brillo" x="80" y="10" width="62" height="46" rx="5" fill="#3987e5" opacity=".12"/>
    <path class="ws-codigo" d="M87 20h22" stroke="#7fb2ff"/><path class="ws-codigo c2" d="M93 27h34" stroke="#63d2a8"/>
    <path class="ws-codigo c3" d="M93 34h20" stroke="#e8b04a"/><path class="ws-codigo c4" d="M99 41h28" stroke="#7fb2ff"/>
    <path class="ws-codigo c5" d="M87 48h16" stroke="#d98ab0"/><rect class="ws-cursor" x="106" y="45" width="3" height="6" fill="#e8eefb"/>
    ${body()}<path d="M44 84h62l6 14H38z" fill="#c9d3e6"/><rect x="50" y="62" width="50" height="24" rx="3" fill="#1b2740" stroke="#c9d3e6" stroke-width="2"/>
    <circle cx="75" cy="74" r="3" fill="#c9d3e6" opacity=".7"/><circle class="ws-mano ws-m1" cx="60" cy="92" r="5"/><circle class="ws-mano ws-m2" cx="88" cy="92" r="5"/>`,
  corregir: `<rect x="80" y="10" width="62" height="46" rx="5" fill="#0a1020" stroke="#2c4f93"/>
    <path d="M87 20h22M93 27h34" stroke="#7fb2ff" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>
    <path class="ws-mal" d="M93 35q4-4 8 0t8 0 8 0 8 0" fill="none" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M99 43h28M87 49h16" stroke="#7fb2ff" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>
    ${body()}<g class="ws-llave"><path d="M66 74l22-26" stroke="#c9d3e6" stroke-width="5" stroke-linecap="round"/>
      <path d="M84 50a8 8 0 1 0 10-10l-4 6-5-1z" fill="#c9d3e6"/><circle class="ws-mano" cx="66" cy="74" r="5"/></g>`,
  revisar: `<rect x="82" y="8" width="56" height="84" rx="5" fill="#f1f4fa"/>
    <path d="M104 22h26M104 42h26M104 62h20M90 80h40" stroke="#9aa8c2" stroke-width="3" stroke-linecap="round"/>
    <path class="ws-visto" d="M89 22l3.5 3.5 6-7"/><path class="ws-visto v2" d="M89 42l3.5 3.5 6-7"/><path class="ws-visto v3" d="M89 62l3.5 3.5 6-7"/>
    ${body()}<g class="ws-lupa"><circle cx="86" cy="24" r="11" fill="rgba(57,135,229,.18)" stroke="#3987e5" stroke-width="3"/>
      <path d="M78 33l-12 14" stroke="#3987e5" stroke-width="5" stroke-linecap="round"/><circle class="ws-mano" cx="65" cy="49" r="5"/></g>`,
  listo: `<path d="M78 76h58l5 12H73z" fill="#c9d3e6"/><rect x="84" y="40" width="46" height="36" rx="4" fill="#12301f" stroke="#c9d3e6" stroke-width="2"/>
    <g class="ws-sello"><circle cx="107" cy="58" r="12" fill="#199e70"/><path d="M100 58l5 5 9-10" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g>
    <path class="ws-destello" d="M132 22l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" fill="#ffd45e"/>
    <path class="ws-destello d2" d="M88 16l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2z" fill="#7fb2ff"/>
    <path class="ws-destello d3" d="M140 52l1.6 3.6 3.6 1.6-3.6 1.6-1.6 3.6-1.6-3.6-3.6-1.6 3.6-1.6z" fill="#63d2a8"/>
    ${body()}<g class="ws-pulgar"><rect x="58" y="66" width="13" height="12" rx="4" class="ws-mano"/><rect x="60" y="54" width="6" height="15" rx="3" class="ws-mano"/></g>`,
  fallos: `<path d="M78 76h58l5 12H73z" fill="#c9d3e6"/><rect x="84" y="40" width="46" height="36" rx="4" fill="#2e2410" stroke="#c9d3e6" stroke-width="2"/>
    <g class="ws-sello"><circle class="ws-aviso" cx="107" cy="58" r="12"/><path d="M107 51v8" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><circle cx="107" cy="64.5" r="1.9" fill="#fff"/></g>
    ${body()}<circle class="ws-mano" cx="64" cy="60" r="5"/>`,
  esperar: `<rect x="84" y="46" width="54" height="42" rx="5" fill="#0a1020" stroke="#2c4f93"/>
    <path d="M92 58h22M92 66h34M92 74h16" stroke="#7fb2ff" stroke-width="2.4" stroke-linecap="round" opacity=".45"/>
    <g class="ws-pausa"><rect x="118" y="70" width="4" height="12" rx="1.5" fill="#e8b04a"/><rect x="126" y="70" width="4" height="12" rx="1.5" fill="#e8b04a"/></g>
    <g class="ws-globo"><path d="M82 6h50a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H98l-10 9 2-9h-8a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6z" fill="#f1f4fa"/>
      <text x="107" y="28" text-anchor="middle" font-size="17" font-weight="700" fill="#132a55" font-family="system-ui, sans-serif">¿Sigo?</text></g>
    ${body()}<g class="ws-saludo"><path d="M62 76l8-22" stroke="#e8b28a" stroke-width="6" stroke-linecap="round"/><circle class="ws-mano" cx="71" cy="51" r="6"/></g>`,
  pintar: `<path d="M92 76l-8 26M124 76l8 26M108 76v26" stroke="#8a6a45" stroke-width="3" stroke-linecap="round"/>
    <rect x="82" y="10" width="54" height="66" rx="3" fill="#f7f3ea" stroke="#8a6a45" stroke-width="2.5"/>
    <path class="ws-mancha" d="M90 26c12-8 24 6 38-2" stroke="#3987e5"/><path class="ws-mancha p2" d="M90 40c14 6 22-8 38 0" stroke="#e8b04a"/>
    <path class="ws-mancha p3" d="M90 54c10-6 26 8 38 0" stroke="#d9567f"/><path class="ws-mancha p4" d="M90 66c14 4 24-4 38 0" stroke="#199e70"/>
    <path class="ws-cuerpo" d="M4 104c0-20 12-30 30-30s30 10 30 30z"/><image class="ws-cabeza" href="${FACE}" x="4" y="16" width="62" height="62"/>
    <path d="M14 24c4-14 38-16 44-2 2 5-46 8-44 2z" fill="#b8324f"/><circle cx="37" cy="12" r="3" fill="#b8324f"/>
    <ellipse cx="22" cy="90" rx="15" ry="10" fill="#c9a06a"/><circle cx="15" cy="87" r="3" fill="#3987e5"/><circle cx="23" cy="84" r="3" fill="#e8b04a"/>
    <circle cx="30" cy="89" r="3" fill="#d9567f"/><circle cx="20" cy="94" r="2.4" fill="#199e70"/>
    <g class="ws-pincel"><circle class="ws-mano" cx="66" cy="68" r="5"/><path d="M66 68l20-22" stroke="#8a6a45" stroke-width="3" stroke-linecap="round"/>
      <path d="M85 47l6-7" stroke="#d9567f" stroke-width="5" stroke-linecap="round"/></g>`,
};

/** Qué escena, qué título y en qué paso (0 planear, 1 programar, 2 revisar, 3 listo) va cada momento. Exportada para las pruebas. */
export function workView(st) {
  if (st.paint) return { scene: 'pintar', title: 'Creando una imagen', step: -1 };
  if (st.done) {
    const d = st.done;
    if (d.wait) return { scene: 'esperar', title: d.stop === 'aprobacion' ? 'Plan listo: espera tu «sí»' : d.stop === 'eleccion' ? 'Variantes listas: elige una' : 'Esperando tu decisión', step: 1, tone: 'warn' };
    return d.tone === 'ok' ? { scene: 'listo', title: 'Terminado', step: 4 }
      : { scene: d.ok ? 'listo' : 'fallos', tone: d.tone, title: d.ok ? 'Terminado, sin comprobar' : d.stop === 'cancelado' ? 'Cancelado' : d.stop === 'bloqueado' ? 'Necesita tu decisión' : d.stop === 'compuerta' ? 'Se detuvo en un paso' : d.stop === 'rondas' || d.stop === 'sin_mejora' ? 'No llegó a la meta' : d.stop === 'tiempo' || d.stop === 'fallo' ? 'Se detuvo' : 'Terminó con fallos', step: d.ok ? 4 : 2 };
  }
  const w = st.work, p = w?.phase;
  if (p === 'corregir') return { scene: 'corregir', title: `Corrigiendo · pasada ${w.pass ?? 2}${w.passes ? ` de ${w.passes}` : ''}`, step: 1, tone: 'warn' };
  if (p === 'revisar') return { scene: 'revisar', title: 'Revisando', step: 2 };
  if (p === 'auditar') return { scene: 'revisar', title: 'Auditando', step: 2 };
  if (p === 'elegir') return { scene: 'planear', title: 'Eligiendo cómo hacerlo', step: 0 };
  if (p === 'investigar') return { scene: 'revisar', title: 'Investigando', step: 0 };
  if (p === 'variantes') return { scene: 'programar', title: w.branches ? `Haciendo ${w.branches.total} variantes` : 'Haciendo variantes', step: 1 };
  if (p === 'planear') return { scene: 'planear', title: 'Planeando', step: 0 };
  return { scene: 'programar', title: 'Programando', step: 1 };
}
const clock = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, '0')}`;

/**
 * @param root el contenedor (vacío) de la franja
 * @param opts.onCancel se llama cuando el dueño confirma (segundo toque) que cancela el encargo
 */
export function createWorkStrip(root, { onCancel } = {}) {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  root.classList.add('ws'); root.setAttribute('role', 'status'); root.setAttribute('aria-live', 'polite');
  const head = el('button', 'ws-head'); head.type = 'button'; head.setAttribute('aria-expanded', 'false');
  const scene = el('div', 'ws-escena'); scene.setAttribute('aria-hidden', 'true');
  for (const [name, svg] of Object.entries(SCENES)) scene.insertAdjacentHTML('beforeend', `<svg data-e="${name}" viewBox="0 0 150 104">${svg}</svg>`);
  const text = el('div', 'ws-texto'), title = el('div', 'ws-titulo'), detail = el('div', 'ws-detalle'), meta = el('div', 'ws-meta'), steps = el('div', 'ws-pasos');
  steps.setAttribute('aria-hidden', 'true'); for (let i = 0; i < 4; i++) steps.append(el('i'));
  const stageName = el('div', 'ws-etapa');
  text.append(title, detail, meta, steps, stageName); head.append(scene, text);
  const more = el('div', 'ws-mas'); more.hidden = true;
  root.append(head, more);

  const st = { work: null, done: null, paint: null }; let open = false, hideAt = 0, timer = 0, armed = 0;
  head.addEventListener('click', () => { open = !open; armed = 0; draw(); });

  /** La lista de pasos que mandó el servidor, saneada: hasta 12, con etiquetas cortas y solo estados conocidos. */
  function stageList(list) {
    if (!Array.isArray(list) || !list.length) return null;
    const ok = new Set(['hecho', 'ahora', 'pendiente', 'espera', 'mal']);
    return list.slice(0, 12).map((x) => ({ label: String(x?.label ?? '').slice(0, 28), state: ok.has(x?.state) ? x.state : 'pendiente' }));
  }
  function stagesBox(list) {
    const box = el('ol', 'ws-lista');
    for (const x of list) { const li = el('li', x.state); li.append(el('span', 'ws-marca', x.state === 'hecho' ? '✓' : x.state === 'ahora' ? '●' : x.state === 'espera' ? '⏸' : x.state === 'mal' ? '✗' : '○'), el('span', '', x.label)); box.append(li); }
    return box;
  }
  function row(k, v) { const r = el('div', 'ws-fila'); r.append(el('span', 'ws-k', k), el('span', 'ws-v', v)); return r; }
  function gates(list) {
    const box = el('ul', 'ws-gates');
    for (const g of list) { const li = el('li', g.ok ? 'ok' : 'mal'); li.append(el('span', 'ws-marca', g.ok ? '✓' : '✗'), el('span', '', String(g.label).slice(0, 60))); box.append(li); }
    return box;
  }
  function draw() {
    const any = st.paint || st.work || st.done;
    root.hidden = !any; if (!any) { open = false; return; }
    const v = workView(st);
    root.dataset.e = v.scene; root.dataset.tono = v.tone || '';
    title.textContent = v.title;
    const w = st.work, d = st.done;
    if (st.paint) { detail.textContent = st.paint.text || ''; meta.textContent = 'tarda unos segundos'; }
    else if (d) { detail.textContent = d.wait ? `${d.project} · ${d.ask ? String(d.ask).slice(0, 70) : 'di «sí, sigue» o déjalo así'}` : `${d.project} · ${d.text}`; meta.textContent = `${clock(d.seconds)} · ${d.passes} ${d.passes === 1 ? 'pasada' : 'pasadas'}`; }
    else { detail.textContent = `${w.project || ''} · ${w.activity || ''}`; meta.textContent = `${w.model || ''} · ${clock(w.seconds)}${w.stepLimit ? ` · paso ${Math.min(w.passSteps ?? 0, w.stepLimit)} de ${w.stepLimit}` : ''}${w.agentsTotal ? ` · ${w.agentsTotal} ${w.agentsTotal === 1 ? 'agente' : 'agentes'}` : ''}`; }
    // La lista de pasos la manda el servidor (cada patrón trae la suya); sin ella, los cuatro puntos de siempre.
    const stages = st.paint ? null : stageList(d ? d.stages : w?.stages);
    steps.hidden = stages ? false : v.step < 0;
    if (stages) {
      while (steps.children.length < stages.length) steps.append(el('i')); while (steps.children.length > stages.length) steps.lastChild.remove();
      [...steps.children].forEach((s, i) => { s.className = stages[i].state === 'pendiente' ? '' : stages[i].state; });
      const cur = stages.find((x) => x.state !== 'hecho' && x.state !== 'pendiente'), k = stages.indexOf(cur);
      stageName.textContent = cur ? `${k + 1} de ${stages.length} · ${cur.label}` : `${stages.length} de ${stages.length} · ${stages[stages.length - 1].label}`;
    } else {
      while (steps.children.length < 4) steps.append(el('i')); while (steps.children.length > 4) steps.lastChild.remove();
      [...steps.children].forEach((s, i) => { s.className = i < v.step ? 'hecho' : i === v.step ? 'ahora' : ''; });
      stageName.textContent = '';
    }
    stageName.hidden = !stageName.textContent || steps.hidden;
    head.setAttribute('aria-expanded', String(open)); more.hidden = !open;
    if (!open) return;
    more.replaceChildren();
    if (st.paint) { more.append(row('Qué', st.paint.text || 'una imagen')); return; }
    if (d) {
      more.append(row('Resultado', d.text), row('Tiempo', clock(d.seconds)), row('Pasadas', String(d.passes)));
      if (d.pattern) more.append(row('Forma', String(d.pattern).slice(0, 40)));
      if (d.wait && d.stop === 'eleccion') more.append(row('Para elegir', 'dile el número al avatar («me quedo con la dos») o elígela en el panel'));
      else if (d.wait && d.stop === 'aprobacion') more.append(row('Para aplicarlo', 'dile «sí, aplícalo» al avatar o por Telegram; el plan está en el panel'));
      else if (d.wait) more.append(row('Pasos', `${d.steps ?? 0} de ${d.stepLimit || '—'}`), row('Para seguir', 'dile «sí, sigue» al avatar o por Telegram'));
      if (stages) more.append(el('div', 'ws-sub', 'Pasos del encargo'), stagesBox(stages));
      if (d.denied) more.append(row('Negado', `${d.denied} ${d.denied === 1 ? 'acción' : 'acciones'} (el detalle está en el panel)`));
      if (d.review) more.append(row('Revisor', d.review === 'aprobar' ? 'recomienda aprobar' : d.review === 'rechazar' ? 'recomienda corregir' : String(d.review).slice(0, 40)));
      if (d.gates?.length) more.append(el('div', 'ws-sub', 'Comprobaciones'), gates(d.gates));
      return;
    }
    more.append(row('Ahora', w.activity || ''), row('Modelo', w.model || ''), row('Tiempo', clock(w.seconds)), row('Pasada', `${w.pass ?? 1}${w.passes ? ` de ${w.passes}` : ''}`), row('Pasos', w.stepLimit ? `${Math.min(w.passSteps ?? 0, w.stepLimit)} de ${w.stepLimit} en esta tanda` : String(w.steps ?? 0)));
    if (w.pattern) more.append(row('Forma', String(w.pattern).slice(0, 40)));
    if (stages) more.append(el('div', 'ws-sub', 'Pasos del encargo'), stagesBox(stages));
    if (w.agentsTotal) more.append(row('Agentes', String(w.agentsTotal)));
    if (w.gates?.length) more.append(el('div', 'ws-sub', 'Última comprobación'), gates(w.gates));
    if (onCancel) {
      const b = el('button', 'ws-cancelar', armed ? 'Toca otra vez para cancelar' : 'Cancelar el encargo'); b.type = 'button'; if (armed) b.classList.add('seguro');
      b.addEventListener('click', (ev) => { ev.stopPropagation(); if (armed && Date.now() - armed < 6000) { armed = 0; onCancel(); b.disabled = true; b.textContent = 'Cancelando…'; } else { armed = Date.now(); draw(); } });
      more.append(b);
    }
  }
  function later() { clearTimeout(timer); if (hideAt) timer = setTimeout(() => { if (Date.now() >= hideAt && !open) { st.done = null; hideAt = 0; draw(); } else if (hideAt) { hideAt = Date.now() + 4000; later(); } }, Math.max(200, hideAt - Date.now())); }

  return {
    /** Mensaje `work` del servidor: en curso, o el cierre (`done`). */
    work(msg) {
      if (msg && msg.active) { st.work = msg; st.done = null; hideAt = 0; }
      else { st.work = null; armed = 0; if (msg?.done) { st.done = msg.done; hideAt = Date.now() + (msg.done.wait ? 90000 : msg.done.tone === 'ok' ? 12000 : 20000); later(); } }
      draw();
    },
    /** Mensaje `paint`: se está generando una imagen. */
    paint(msg) { st.paint = msg && msg.on ? { text: String(msg.text || '').slice(0, 90) } : null; draw(); },
    hide() { st.work = st.done = st.paint = null; hideAt = 0; clearTimeout(timer); draw(); },
    get visible() { return !root.hidden; },
  };
}
