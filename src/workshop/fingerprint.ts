import { createHash } from 'node:crypto';
import { gateLine } from './ledger';

/**
 * Huellas de fallos (H4 del arnés, aprobada por Javier el 2026-12-16): cada fallo de una comprobación se reduce a una
 * "huella" (su tipo, sin rutas, números ni valores concretos) para contar cuántas veces pasa el mismo tipo de fallo, en
 * cuántos proyectos y si el taller lo arregla solo. Se calcula al leer, de lo que ya guarda `job_gates`: no hay tabla nueva.
 */
export interface FailPrint { key: string; gate: string; sig: string; example: string }

const MAX_ISSUES = 8;

/** Una línea de problema reducida a su tipo. */
export function normalize(line: string): string {
  return String(line ?? '').toLowerCase()
    .split(' → ')[0].split(' — ')[0] // lo de después de la flecha o la raya es el caso concreto (el color, el selector, dónde aparece)
    .replace(/^\s*(?:[-*•✗×]\s*)?/, '')
    .replace(/(["'`«“])[^"'`»”]{1,120}(["'`»”])/g, '«…»') // textos citados
    .replace(/(?:[a-z]:)?(?:\.{0,2}\/)?(?:[\w@.+-]+\/)+[\w@.+-]*(?::\d+(?::\d+)?)?/g, '<ruta>') // rutas, con línea y columna
    .replace(/\b[\w-]+\.(?:html?|css|m?js|ts|tsx|jsx|json|py|md|png|jpe?g|svg|webp|gif|toml|ya?ml)(?::\d+(?::\d+)?)?\b/g, '<archivo>')
    .replace(/#[0-9a-f]{3,8}\b/g, '#color').replace(/\b0x[0-9a-f]+\b/g, 'H').replace(/\d+(?:[.,]\d+)?/g, 'N')
    .replace(/\s+/g, ' ').trim().slice(0, 140);
}

/** Las líneas de problema de una salida: las que empiezan por «- » o «✗ » (sitio, diseño, guardia, contrato); si no hay, la línea del error. */
export function issueLines(output: string): string[] {
  const lines = String(output ?? '').split('\n').map((l) => l.trim()).filter((l) => /^(?:- |✗ )/.test(l) && /[a-z]{3}/i.test(l));
  if (lines.length) return lines.slice(0, MAX_ISSUES);
  const one = gateLine({ output, label: '' });
  return one ? [one] : [];
}

/** Las huellas de un fallo (una por línea de problema, sin repetir). */
export function failPrints(gate: string, output: string): FailPrint[] {
  const seen = new Set<string>(), out: FailPrint[] = [];
  for (const raw of issueLines(output)) {
    const sig = normalize(raw);
    if (sig.length < 4) continue;
    const key = createHash('sha1').update(`${gate}|${sig}`).digest('hex').slice(0, 10);
    if (seen.has(key)) continue;
    seen.add(key); out.push({ key, gate, sig, example: raw.replace(/\s+/g, ' ').slice(0, 220) });
  }
  return out;
}

export interface GateRow { slug: string; run_at: string; pass: number; gate: string; ok: number; output: string; at: string }
export interface PrintStat { key: string; gate: string; sig: string; example: string; count: number; runs: number; fixed: number; projects: string[]; first: string; last: string; fresh: boolean }

/**
 * Agrupa los fallos por huella. `count` = pasadas en que apareció; `runs` = encargos; `fixed` = encargos en que la misma
 * comprobación terminó pasando en una pasada posterior (el taller lo arregló solo). Ordenadas por encargos y luego por veces.
 */
export function groupPrints(rows: GateRow[], now = Date.now(), freshDays = 7): PrintStat[] {
  const okLater = new Map<string, number>(); // slug|run|gate -> ultima pasada en que paso
  for (const r of rows) if (Number(r.ok) === 1) { const k = `${r.slug}|${r.run_at}|${r.gate}`; okLater.set(k, Math.max(okLater.get(k) ?? 0, Number(r.pass))); }
  const map = new Map<string, PrintStat & { runSet: Set<string>; fixSet: Set<string>; projSet: Set<string> }>();
  for (const r of rows) {
    if (Number(r.ok) === 1) continue;
    const run = `${r.slug}|${r.run_at}`, fixed = (okLater.get(`${run}|${r.gate}`) ?? 0) > Number(r.pass);
    for (const p of failPrints(r.gate, r.output)) {
      let s = map.get(p.key);
      if (!s) { s = { ...p, count: 0, runs: 0, fixed: 0, projects: [], first: r.at, last: r.at, fresh: false, runSet: new Set(), fixSet: new Set(), projSet: new Set() }; map.set(p.key, s); }
      s.count++; s.runSet.add(run); s.projSet.add(r.slug); if (fixed) s.fixSet.add(run);
      if (r.at < s.first) s.first = r.at;
      if (r.at > s.last) { s.last = r.at; s.example = p.example; }
    }
  }
  return [...map.values()].map(({ runSet, fixSet, projSet, ...s }) => ({ ...s, runs: runSet.size, fixed: fixSet.size, projects: [...projSet].slice(0, 6), fresh: now - Date.parse(s.first) < freshDays * 86_400_000 }))
    .sort((a, b) => b.runs - a.runs || b.count - a.count || (a.last < b.last ? 1 : -1));
}
