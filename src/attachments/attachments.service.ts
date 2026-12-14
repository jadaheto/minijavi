import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '../config/config.service';

/**
 * Adjuntos del chat del dueño (plan aprobado por Javier el 2026-12-14): archivos de TEXTO que Javier sube desde el chat
 * (unas instrucciones en .md, una paleta en .js) para entregárselos al taller. El archivo no pasa por el modelo de
 * conversación: se guarda entero aquí y el taller lo recibe tal cual dentro del proyecto; al avatar solo le llega una
 * nota con el nombre, el tamaño y el comienzo.
 *
 * Reglas en código: solo modo dueño (lo exige el controlador y la sesión); solo texto (por contenido, no por la
 * extensión); nada con forma de clave (bloquearía después publicar el proyecto en GitHub); lo que no se usa se borra a
 * las 24 horas.
 */
export interface Attachment { id: string; name: string; bytes: number; lines: number; at: number; pasted?: boolean; }

export const ATTACH_HOURS = 24;
/** Extensiones de texto que se aceptan (además el contenido debe ser texto de verdad). */
export const ATTACH_EXT = ['md', 'markdown', 'txt', 'js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'css', 'scss', 'json', 'html', 'htm', 'csv', 'tsv', 'yaml', 'yml', 'xml', 'svg', 'py', 'sql', 'toml', 'ini'];
/** Los mismos patrones de claves que revisa el taller antes de publicar en GitHub (`git.ts`), más el token de Telegram. */
const SECRETS = new RegExp(['-----BEGIN [A-Z ]*PRIVATE KEY-----', 'ghp_[A-Za-z0-9]{30,}', 'github_pat_[A-Za-z0-9_]{40,}', 'gh[ousr]_[A-Za-z0-9]{30,}', 'sk-ant-[A-Za-z0-9_-]{20,}', 'sk-[A-Za-z0-9]{32,}',
  'AKIA[0-9A-Z]{16}', 'xox[baprs]-[A-Za-z0-9-]{10,}', 'AIza[0-9A-Za-z_-]{35}', 'EAA[A-Za-z0-9]{60,}', '\\b\\d{8,10}:AA[A-Za-z0-9_-]{30,}'].join('|'));

/** Nombre de archivo seguro: sin carpetas, sin puntos al inicio, solo letras, números, guion, guion bajo y punto. */
export function attachName(raw: unknown): string {
  const base = String(raw ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[\\/]/).pop() ?? '';
  const clean = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '').replace(/-+/g, '-').slice(0, 80);
  return clean;
}

/** ¿Es texto? UTF-8 válido, sin bytes nulos y casi sin caracteres de control. Devuelve el texto o el motivo del rechazo. */
export function attachText(buf: Buffer): { text: string } | { error: string } {
  if (!buf.length) return { error: 'el archivo está vacío' };
  if (buf.includes(0)) return { error: 'no es un archivo de texto (parece un binario)' };
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return { error: 'no es texto en UTF-8 (guárdalo como UTF-8 y vuelve a subirlo)' }; }
  let odd = 0; for (let i = 0; i < text.length && i < 200_000; i++) { const c = text.charCodeAt(i); if (c < 32 && c !== 9 && c !== 10 && c !== 13) odd++; }
  if (odd > Math.max(8, Math.min(text.length, 200_000) / 200)) return { error: 'no es un archivo de texto (trae demasiados caracteres de control)' };
  return { text: text.replace(/^﻿/, '') };
}

@Injectable()
export class AttachmentsService implements OnModuleDestroy {
  private readonly log = new Logger(AttachmentsService.name);
  private readonly dir: string;
  private readonly items = new Map<string, Attachment>();
  private timer?: NodeJS.Timeout;
  readonly enabled: boolean;
  readonly maxBytes: number;
  readonly maxFiles: number;
  /** Para las pruebas: la hora "de ahora". */
  now: () => number = () => Date.now();

  constructor(private readonly cfg: ConfigService) {
    this.enabled = cfg.attachEnabled;
    this.maxBytes = cfg.attachMb * 1024 * 1024;
    this.maxFiles = cfg.attachMax;
    this.dir = join(cfg.dataDir, 'adjuntos-chat');
    if (!this.enabled) return;
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      for (const f of readdirSync(this.dir)) {
        if (!f.endsWith('.json')) continue;
        try { const a = JSON.parse(readFileSync(join(this.dir, f), 'utf8')) as Attachment; if (/^[a-f0-9]{24}$/.test(a.id) && existsSync(this.file(a.id))) this.items.set(a.id, a); } catch { /* ficha dañada: la limpia purge */ }
      }
      this.purge();
      this.timer = setInterval(() => this.purge(), 30 * 60_000); this.timer.unref();
    } catch (e) { this.log.warn(`adjuntos: no se pudo preparar la carpeta: ${(e as Error).message}`); }
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private file(id: string) { return join(this.dir, `${id}.txt`); }
  private meta(id: string) { return join(this.dir, `${id}.json`); }

  /** Guarda un archivo subido. Rechaza lo que no sea texto, lo que pese de más y lo que traiga algo con forma de clave. */
  add(rawName: unknown, buf: Buffer, pasted = false): { ok: true; item: Attachment } | { ok: false; error: string } {
    if (!this.enabled) return { ok: false, error: 'los adjuntos están apagados' };
    const name = attachName(rawName);
    const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
    if (!name || !ext) return { ok: false, error: 'el archivo necesita un nombre con extensión (por ejemplo instrucciones.md)' };
    if (!ATTACH_EXT.includes(ext)) return { ok: false, error: `por ahora solo se aceptan archivos de texto (${ATTACH_EXT.slice(0, 9).join(', ')}…), no «.${ext}»` };
    if (buf.length > this.maxBytes) return { ok: false, error: `el archivo pesa más de ${this.cfg.attachMb} MB` };
    const t = attachText(buf);
    if ('error' in t) return { ok: false, error: t.error };
    if (SECRETS.test(t.text)) return { ok: false, error: 'el archivo trae algo con forma de clave o token; quítalo y vuelve a subirlo (no entra al taller para que no quede en el historial del proyecto)' };
    this.purge();
    if (this.items.size >= this.maxFiles * 4) return { ok: false, error: 'hay demasiados adjuntos esperando; quita alguno o espera a que venzan' };
    const item: Attachment = { id: randomBytes(12).toString('hex'), name, bytes: Buffer.byteLength(t.text), lines: t.text.split('\n').length, at: this.now(), ...(pasted ? { pasted: true } : {}) };
    try {
      writeFileSync(this.file(item.id), t.text, { mode: 0o600 });
      writeFileSync(this.meta(item.id), JSON.stringify(item), { mode: 0o600 });
    } catch (e) { return { ok: false, error: `no se pudo guardar (${(e as Error).message})` }; }
    this.items.set(item.id, item);
    return { ok: true, item };
  }

  get(id: unknown): Attachment | undefined {
    const a = this.items.get(String(id ?? ''));
    return a && this.now() - a.at < ATTACH_HOURS * 3_600_000 ? a : undefined;
  }
  /** El texto completo, o undefined si ya no está. */
  read(id: string): string | undefined {
    if (!this.get(id)) return undefined;
    try { return readFileSync(this.file(id), 'utf8'); } catch { return undefined; }
  }
  /** El comienzo, para la nota que ve el avatar. */
  head(id: string, max = 1200): string { const t = this.read(id) ?? ''; return t.length > max ? `${t.slice(0, max)}\n[… sigue; el archivo completo tiene ${t.length} caracteres]` : t; }
  list(): Attachment[] { this.purge(); return [...this.items.values()].sort((a, b) => a.at - b.at); }
  remove(id: unknown): boolean {
    const k = String(id ?? ''); if (!this.items.delete(k)) return false;
    rmSync(this.file(k), { force: true }); rmSync(this.meta(k), { force: true });
    return true;
  }
  private purge() { for (const a of [...this.items.values()]) if (this.now() - a.at >= ATTACH_HOURS * 3_600_000) this.remove(a.id); }
}
