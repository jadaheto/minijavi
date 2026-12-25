// Oído del navegador: reconoce el nombre del avatar DENTRO del equipo (reconocimiento de voz del navegador con
// `processLocally`), sin enviar audio a ningún servicio. Si el navegador no puede hacerlo en el equipo, no existe:
// nunca se usa su servicio en línea. Al oír «Javi…» entrega lo que vino después, ya en texto. No guarda nada.
import { orden } from './nombre.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const LANGS = ['es-MX', 'es-US', 'es-ES', 'es-CO'];

export function createWebEar({ onCall, onChange }) {
  let lang = '', rec = null, want = false, paused = false;
  /** ¿Puede este navegador reconocer español en el equipo? (elige el idioma) */
  const check = async () => {
    if (!SR || typeof SR.available !== 'function') return false;
    for (const l of LANGS) { try { if (await SR.available({ langs: [l], processLocally: true }) === 'available') { lang = l; return true; } } catch { /* ese idioma no */ } }
    return false;
  };
  const close = () => { const r = rec; rec = null; try { r?.abort(); } catch { /* ya estaba parado */ } };
  const open = () => {
    if (rec || !want || paused || !lang) return;
    const r = new SR();
    if (!('processLocally' in r)) { want = false; onChange?.(false, 'sin-equipo'); return; } // sin esa opción el audio saldría del equipo: no se usa
    rec = r; r.lang = lang; r.continuous = true; r.interimResults = false; r.processLocally = true;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (!e.results[i].isFinal) continue;
        const o = orden(e.results[i][0].transcript); if (o !== null && rec === r) onCall(o);
      }
    };
    r.onerror = (e) => { if (['not-allowed', 'service-not-allowed', 'language-not-supported'].includes(e.error)) { want = false; onChange?.(false, e.error); } };
    r.onend = () => { if (rec === r) rec = null; setTimeout(open, 400); }; // el navegador corta cada cierto tiempo: se retoma
    try { r.start(); } catch { rec = null; }
  };
  return {
    check,
    get on() { return want; },
    get lang() { return lang; },
    start() { want = true; paused = false; open(); onChange?.(true); },
    stop() { want = false; close(); onChange?.(false); },
    /** Con conversación abierta no oye (se oiría a sí mismo); al cerrarse, vuelve. */
    pause() { paused = true; close(); },
    resume() { paused = false; open(); },
  };
}
