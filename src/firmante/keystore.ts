/**
 * Llave de la billetera del bot (X3b, aprobada el 2026-12-18). La genera el propio firmante la primera vez y la guarda
 * CIFRADA (AES-256-GCM, clave derivada de FIRMANTE_CLAVE con scrypt) en su volumen. No sale de este proceso: ningún
 * endpoint la devuelve y no se escribe en registros. Formato Solana: 64 bytes = semilla Ed25519 (32) + llave pública (32).
 */
import { createCipheriv, createDecipheriv, generateKeyPairSync, randomBytes, scryptSync } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const FILE_VERSION = 'mjf1';

function derive(pass: string, salt: Buffer) { return scryptSync(pass, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }); }

/** 64 bytes de una llave Ed25519 nueva (semilla + pública), generada con node:crypto. */
export function newSecret(): Buffer {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return Buffer.concat([seed, pub]);
}

export function seal(secret: Buffer, pass: string): string {
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', derive(pass, salt), iv);
  const body = Buffer.concat([c.update(secret), c.final()]);
  return [FILE_VERSION, salt.toString('base64'), iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join('.');
}

export function open(sealed: string, pass: string): Buffer {
  const [v, salt, iv, tag, body] = sealed.trim().split('.');
  if (v !== FILE_VERSION || !body) throw new Error('archivo de llave con formato desconocido');
  const d = createDecipheriv('aes-256-gcm', derive(pass, Buffer.from(salt, 'base64')), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  try { return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]); }
  catch { throw new Error('no se pudo abrir la llave: FIRMANTE_CLAVE no es la misma con la que se creó'); }
}

/** Abre la llave del archivo o, si no existe, crea una nueva. Devuelve los 64 bytes y si es nueva. */
export function loadOrCreate(file: string, pass: string): { secret: Buffer; created: boolean } {
  if (pass.length < 24) throw new Error('FIRMANTE_CLAVE debe tener al menos 24 caracteres');
  if (existsSync(file)) return { secret: open(readFileSync(file, 'utf8'), pass), created: false };
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const secret = newSecret();
  writeFileSync(file, seal(secret, pass), { mode: 0o600, flag: 'wx' }); // wx: nunca pisa una llave que ya existía
  chmodSync(file, 0o600);
  return { secret, created: true };
}
