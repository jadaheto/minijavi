// Se inyecta solo dentro de la app de Mac. Si el micrófono por defecto del sistema no trae señal (pasa con la tapa del
// MacBook cerrada, que apaga el micrófono interno), se prueba con los demás micrófonos y se usa el primero que sí traiga.
(() => {
  // Se cambia en el prototipo: una propiedad puesta sobre `navigator.mediaDevices` se pierde (visto en WKWebView).
  const P = window.MediaDevices && MediaDevices.prototype; if (!P || !P.getUserMedia || window.__javiMicListo) return; window.__javiMicListo = true;
  const nativo = P.getUserMedia, md = navigator.mediaDevices, original = (c) => nativo.call(navigator.mediaDevices, c);
  // Pico de la señal durante un momento. Un micrófono vivo siempre trae algo de ruido; uno apagado, prácticamente cero.
  const MUERTO = 2e-4;
  const pico = async (stream, ms = 800) => {
    const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return 1;
    const ctx = new Ctx(); try {
      await ctx.resume(); const an = ctx.createAnalyser(); an.fftSize = 2048; ctx.createMediaStreamSource(stream).connect(an);
      const b = new Float32Array(2048), t0 = Date.now(); let max = 0; await new Promise((r) => setTimeout(r, 250)); // el arranque trae ceros
      while (Date.now() - t0 < ms) { an.getFloatTimeDomainData(b); for (const v of b) { const a = Math.abs(v); if (a > max) max = a; } if (max >= MUERTO) break; await new Promise((r) => setTimeout(r, 60)); }
      return max;
    } catch { return 1; } finally { ctx.close().catch(() => undefined); }
  };
  // Para saber qué micrófono sirve se abre cada uno un momento SIN procesamiento de voz, y solo después se abre el elegido
  // con lo que pidió la página. Abrir primero el micrófono apagado con el procesamiento de voz y luego cambiar a otro
  // dejaba el audio mal (la página oía, pero la transcripción salía mala).
  const CRUDO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const probar = async (deviceId) => {
    const s = await original({ audio: deviceId ? { ...CRUDO, deviceId: { exact: deviceId } } : CRUDO });
    const t = s.getAudioTracks()[0], r = { id: t.getSettings().deviceId, nombre: t.label, pico: await pico(s) };
    s.getTracks().forEach((x) => x.stop()); return r;
  };
  let elegido; // se decide una vez por página
  P.getUserMedia = async function (c) {
    const audio = c && c.audio; if (!audio || (typeof audio === 'object' && audio.deviceId)) return original(c);
    try {
      if (elegido === undefined) {
        const base = await probar(), info = (window.__javiMicInfo = [{ nombre: base.nombre, pico: base.pico }]);
        elegido = '';
        if (base.pico < MUERTO) {
          const otros = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== base.id && d.deviceId !== 'default');
          for (const d of otros) { let r; try { r = await probar(d.deviceId); } catch { continue; } info.push({ nombre: r.nombre, pico: r.pico }); if (r.pico >= MUERTO) { elegido = d.deviceId; window.__javiMic = r.nombre; break; } }
        }
        await new Promise((r) => setTimeout(r, 150)); // que el sistema suelte el micrófono de prueba
      }
    } catch { elegido = ''; }
    if (!elegido) return original(c);
    return original({ ...c, audio: { ...(typeof audio === 'object' ? audio : {}), deviceId: { exact: elegido } } });
  };
})();
