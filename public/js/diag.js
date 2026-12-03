// Medidor de la escucha (?diag=1): muestra en la pantalla que tan fuerte llega el microfono, el ruido del lugar, que
// reconocio la escucha y con que confianza, y cuanto tarda cada paso. Sirve para ajustar los umbrales con datos del
// telefono real. No envia nada a ningun lado: todo queda en la pantalla (para una captura).
export function createDiag(el) {
  el.hidden = false;
  let level = 0, floor = 0.01, peak = 0, lastLoud = 0, endMs = null, totalMs = null, finalAt = 0, sent = 0, frames = 0;
  let info = '', turns = 0, drops = 0, confSum = 0, confN = 0;
  const heard = [], ends = [], totals = [];
  const pct = (v) => Math.min(100, Math.round(v * 400)); // 0,25 de volumen = barra llena
  const mid = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  const ms = (v) => (v == null ? '—' : `${(v / 1000).toFixed(1)} s`);
  function draw() {
    el.innerHTML = '';
    const line = (t, cls) => { const d = document.createElement('div'); d.textContent = t; if (cls) d.className = cls; el.appendChild(d); };
    line(info || 'Medidor de la escucha');
    const bar = document.createElement('div'); bar.className = 'diag-bar';
    const fill = document.createElement('i'); fill.style.width = `${pct(level)}%`; bar.appendChild(fill);
    const mark = document.createElement('b'); mark.style.left = `${pct(floor)}%`; bar.appendChild(mark);
    el.appendChild(bar);
    line(`Voz ${level.toFixed(3)} · ruido del lugar ${floor.toFixed(3)} · máximo ${peak.toFixed(3)}`);
    line(`Audio enviado: ${frames ? Math.round((sent / frames) * 100) : 0} %`);
    line(`Fin de frase: ${ms(endMs)} (típico ${ms(mid(ends))}) · respuesta: ${ms(totalMs)} (típico ${ms(mid(totals))})`);
    line(`Frases ${turns} · descartadas ${drops} · confianza media ${confN ? Math.round(confSum / confN) : '—'}`);
    for (const h of heard) line(`${h.drop ? '✖' : '✔'} ${h.conf ?? '—'} ${h.drop ? `[${h.drop}] ` : ''}${h.text}`, h.drop ? 'diag-drop' : '');
  }
  let lastDraw = 0;
  return {
    /** Datos del microfono que entrego el navegador (frecuencia y si de verdad aplica sus filtros). */
    mic(rate, st = {}) {
      const yn = (v) => (v === true ? 'sí' : v === false ? 'no' : '?');
      info = `${rate} Hz · eco ${yn(st.echoCancellation)} · ruido ${yn(st.noiseSuppression)} · ganancia ${yn(st.autoGainControl)}`;
      draw();
    },
    /** Cada trama del microfono (~40 ms). `wasSent`: si salio hacia el servidor. */
    chunk(buffer, wasSent) {
      const pcm = new Int16Array(buffer); let sum = 0;
      for (let i = 0; i < pcm.length; i += 2) sum += pcm[i] * pcm[i];
      const rms = Math.sqrt(sum / (pcm.length / 2)) / 32768, now = performance.now();
      level = level * 0.7 + rms * 0.3; peak = Math.max(peak * 0.999, rms);
      // Ruido del lugar: baja rapido hacia lo mas callado que se oye y sube muy despacio.
      floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 0.998 + rms * 0.002;
      if (rms > Math.max(floor * 3, 0.012)) lastLoud = now;
      frames++; if (wasSent) sent++;
      if (now - lastDraw > 200) { lastDraw = now; draw(); }
    },
    /** Mensajes del servidor que interesan al medidor. */
    on(msg) {
      const now = performance.now();
      if (msg.type === 'diag') {
        heard.unshift({ text: msg.text, conf: msg.conf, drop: msg.drop }); if (heard.length > 6) heard.pop();
        if (msg.drop) drops++; else if (typeof msg.conf === 'number') { confSum += msg.conf; confN++; }
      } else if (msg.type === 'user_final') {
        turns++; finalAt = now; endMs = lastLoud ? now - lastLoud : null; totalMs = null;
        if (endMs != null && endMs < 15000) { ends.push(endMs); if (ends.length > 30) ends.shift(); }
      } else if (msg.type === 'speech_start' && finalAt) {
        totalMs = lastLoud ? now - lastLoud : null; finalAt = 0;
        if (totalMs != null && totalMs < 30000) { totals.push(totalMs); if (totals.length > 30) totals.shift(); }
      } else return;
      draw();
    },
  };
}
