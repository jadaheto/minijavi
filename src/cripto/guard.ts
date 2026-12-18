/**
 * Seguridad del modo cripto (obligatoria): este servicio NUNCA firma ni envía transacciones. Si el modo cripto está encendido
 * y en el entorno hay algo con nombre de llave privada, el servidor NO arranca. Lista tomada de PumpGrok
 * (src/pumpgrok/config/settings.py) más las del pedido de Javier. Solo actúa con CRIPTO_ENABLED, para no tumbar el avatar
 * entero por un nombre de variable cuando el modo cripto está apagado (decisión de Javier, 2026-12-18).
 */
export const KEY_NAMES = ['PRIVATE_KEY', 'SECRET_KEY', 'MNEMONIC', 'SEED', 'KEYPAIR', 'PHANTOM', 'WALLET_SECRET', 'FIRMANTE_CLAVE'];
// FIRMANTE_CLAVE (X3b) abre la llave del firmante: vive SOLO en el contenedor del firmante; si aparece en el avatar, no arranca.

export function keyLikeEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return Object.keys(env).filter((k) => env[k] && KEY_NAMES.some((n) => k.toUpperCase().includes(n))).sort();
}

/** Lanza un error (y el servidor no arranca) si el modo cripto está encendido y hay variables con forma de llave. */
export function assertNoKeys(enabled: boolean, env: NodeJS.ProcessEnv = process.env): void {
  if (!enabled) return;
  const bad = keyLikeEnv(env);
  if (bad.length) throw new Error(`Modo cripto: el servidor no arranca porque hay variables con nombre de llave (${bad.join(', ')}). minijavi nunca firma transacciones: quítalas del entorno.`);
}
