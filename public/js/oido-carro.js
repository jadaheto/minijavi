// Oído del modo carro: reconoce el nombre del avatar DENTRO de la página con Vosk (reconocimiento de voz en WebAssembly),
// para navegadores que no traen reconocimiento en el equipo, como el del Tesla. Mientras espera el nombre no hay
// conversación abierta ni sale audio del navegador. La librería y el modelo (40 MB, se guardan en el navegador) salen de
// este mismo sitio. Solo se usa el vocabulario completo: con una lista corta de palabras todo le suena a «javi».
import { orden } from './nombre.js';

const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('sin-libreria')); document.head.append(s); });

export function createCarEar({ onCall }) {
  let model = null, rec = null, on = false, paused = false, mutedUntil = 0;
  return {
    get on() { return on; },
    /** Carga la librería y el modelo. Devuelve si quedó listo; si no, el modo carro sigue como siempre. */
    async load(timeoutMs = 45000) {
      try {
        await Promise.race([(async () => {
          if (typeof window.Vosk !== 'object') await script(new URL('vendor/vosk/vosk.js', location.href).href);
          model = await window.Vosk.createModel(new URL('vendor/vosk/model.tar.gz', location.href).href, -1);
          rec = new model.KaldiRecognizer(16000);
          rec.on('result', (m) => {
            const text = String(m?.result?.text ?? '').trim(); if (!text || paused || performance.now() < mutedUntil) return;
            const o = orden(text); if (o === null) return;
            mutedUntil = performance.now() + 3000; // un llamado a la vez
            // Con menos de dos palabras después del nombre no hay orden clara: solo se abre la conversación y se le escucha normal.
            onCall(o.split(' ').filter(Boolean).length >= 2 ? o : '');
          });
        })(), new Promise((_, no) => setTimeout(() => no(new Error('tiempo')), timeoutMs))]);
        on = true;
      } catch { on = false; try { model?.terminate(); } catch { /* ya */ } model = null; rec = null; }
      return on;
    },
    /** Una trama del micrófono de la página (PCM de 16 bits a 16 kHz). Con conversación abierta no se le pasa nada. */
    feed(buffer) {
      if (!on || paused || !rec) return;
      const pcm = new Int16Array(buffer), f = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
      try { rec.acceptWaveformFloat(f, 16000); } catch { /* una trama perdida no importa */ }
    },
    pause() { paused = true; },
    resume() { paused = false; mutedUntil = performance.now() + 1200; }, // la cola de la voz del avatar no cuenta como llamado
    stop() { on = false; try { model?.terminate(); } catch { /* ya */ } model = null; rec = null; },
  };
}
