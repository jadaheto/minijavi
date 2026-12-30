/**
 * Consultas de SOLO LECTURA de la voz (lista cerrada, aprobada por Javier el 2026-12-30). Son las únicas que:
 *  - se pueden ejecutar por adelantado con una frase que aún no terminó (VOZ_ANTICIPADO), y
 *  - se dejan de esperar si Javier interrumpe (VOZ_INTERRUPCION): su resultado se descarta.
 * No envían, no borran, no pagan ni cambian nada, ni dependen de lo que haya en pantalla. Fuera a propósito: correo,
 * Drive, web, noticias y conexiones (traen texto largo de terceros o guardan estado de la conversación) y el Tesla
 * (cada consulta se cobra). La agenda y el tablero traen títulos escritos por otros: al USAR su resultado el turno queda
 * marcado como siempre. Una herramienta nueva no entra aquí sola: hay que agregarla a mano.
 */
const READ_TOOLS: Record<string, (args: Record<string, unknown>) => boolean> = {
  hora_actual: () => true,
  clima: () => true,
  precio_dolar: () => true,
  dolar_bitcoin: () => true,
  agenda: () => true,
  tablero_tareas: () => true,
  modulos_plane: () => true,
  estado_servicios: () => true,
  salud: () => true,
  consumo: () => true,
};

/** ¿Esta llamada es una consulta de la lista? Argumentos que no se pueden leer = no. */
export function isReadTool(name: string, rawArgs = '{}'): boolean {
  const ok = Object.prototype.hasOwnProperty.call(READ_TOOLS, name) ? READ_TOOLS[name] : undefined;
  if (!ok) return false;
  try { const a = JSON.parse(rawArgs || '{}'); return !!a && typeof a === 'object' && !Array.isArray(a) && ok(a as Record<string, unknown>); } catch { return false; }
}
export const READ_TOOL_NAMES = Object.keys(READ_TOOLS);
