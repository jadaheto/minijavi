import { createHash } from 'node:crypto';

/**
 * Lo mínimo de Solana que necesita el modo cripto, sin dependencias: leer y escribir base58, validar un mint y calcular la
 * cuenta de la curva de pump.fun (PDA). NADA de llaves privadas ni firmas: aquí no existe nada que pueda firmar.
 */
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const MAP = new Map([...ALPHABET].map((c, i) => [c, BigInt(i)]));

export function b58decode(s: string): Buffer | null {
  if (typeof s !== 'string' || !s || s.length > 64) return null;
  let n = 0n;
  for (const c of s) { const v = MAP.get(c); if (v === undefined) return null; n = n * 58n + v; }
  const bytes: number[] = [];
  while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const c of s) { if (c !== '1') break; bytes.unshift(0); }
  return Buffer.from(bytes);
}

export function b58encode(b: Uint8Array): string {
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  let out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const x of b) { if (x !== 0) break; out = '1' + out; }
  return out;
}

/** Un mint válido = texto base58 que decodifica a exactamente 32 bytes. Devuelve la forma canónica o null. */
export function cleanMint(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return null;
  const b = b58decode(s);
  return b && b.length === 32 && b58encode(b) === s ? s : null;
}

// ed25519: ¿estos 32 bytes son un punto de la curva? (una PDA, por definición, NO lo es)
const P = 2n ** 255n - 19n;
const D = (-121665n * inv(121666n)) % P;
function mod(a: bigint) { const r = a % P; return r >= 0n ? r : r + P; }
function pow(b: bigint, e: bigint) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
function inv(a: bigint) { return pow(a, P - 2n); }
export function onCurve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;
  const c = Uint8Array.from(bytes); c[31] &= 0x7f;
  let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(c[i]);
  if (y >= P) return false;
  const y2 = mod(y * y), u = mod(y2 - 1n), v = mod(D * y2 + 1n);
  if (v === 0n) return u === 0n;
  const x2 = mod(u * inv(v));
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n; // hay raíz cuadrada → es un punto
}

/** findProgramAddress de Solana: sha256(semillas ‖ bump ‖ programa ‖ "ProgramDerivedAddress"), del bump 255 hacia abajo. */
export function findPda(seeds: Buffer[], programId: string): { address: string; bump: number } | null {
  const prog = b58decode(programId);
  if (!prog || prog.length !== 32) return null;
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash('sha256').update(Buffer.concat([...seeds, Buffer.from([bump]), prog, Buffer.from('ProgramDerivedAddress')])).digest();
    if (!onCurve(h)) return { address: b58encode(h), bump };
  }
  return null;
}

/** Programa de pump.fun y semillas de la curva: github.com/pump-fun/pump-public-docs, PUMP_PROGRAM_README (leído el 2026-12-18). */
export const PUMP_PROGRAM = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
export function bondingCurve(mint: string): string | null {
  const m = cleanMint(mint); if (!m) return null;
  return findPda([Buffer.from('bonding-curve'), b58decode(m)!], PUMP_PROGRAM)?.address ?? null;
}
