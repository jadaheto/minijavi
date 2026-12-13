import { chmodSync, copyFileSync, lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Variantes en paralelo (etapa D1): el MISMO encargo lo hacen varias ramas a la vez, cada una en su propia copia del
 * proyecto y sin verse entre sí. El servidor comprueba cada una, descarta las que fallan y Javier elige cuál queda.
 */
export const BRANCH_PARALLEL = 3;
/** Una dirección distinta para cada rama, para que no salgan tres veces lo mismo. */
export const BRANCH_HINTS = ['la más sobria y directa', 'la más visual y atrevida', 'la más cálida y cercana', 'la más técnica y detallada'];
/** Carpeta de una rama: al lado del proyecto. `slugify` nunca produce «--», así que no choca con un proyecto real. */
export const branchSlug = (slug: string, n: number) => `${slug}--v${n}`;
export const BRANCH_SLUG = /^([a-z0-9-]{2,40})--v([1-4])$/;

export function branchPrompt(prompt: string, n: number, total: number, hasFiles: boolean): string {
  return `${prompt}

(Eres la VARIANTE ${n} de ${total}. Otras ${total - 1} personas hacen este mismo encargo a la vez, cada una en su propia copia del proyecto; no las ves ni ellas a ti. Javier va a comparar los resultados y elegirá UNO. Tu dirección: ${BRANCH_HINTS[(n - 1) % BRANCH_HINTS.length]}. Haz el encargo COMPLETO, no una muestra, y respeta todo lo que pidió: la dirección solo decide el estilo y el enfoque, no qué se entrega.${hasFiles ? ' El proyecto ya tiene archivos y no recuerdas conversaciones anteriores: lee ESTADO.md y lo que haga falta antes de cambiar nada.' : ''} Termina tu informe con una última línea que empiece por "DIRECCIÓN:" y diga en una frase corta qué distingue a tu variante.)`;
}
/** La frase con que la rama describe su variante (dato escrito por un modelo: se limpia y se recorta). */
export function branchNote(summary: string, n: number): string {
  const m = /DIRECCI[OÓ]N:\s*(.+)\s*$/im.exec(summary);
  const t = (m ? m[1] : '').replace(/[\s*_`#<>]+/g, ' ').trim().slice(0, 140);
  return t || BRANCH_HINTS[(n - 1) % BRANCH_HINTS.length];
}
const SKIP = new Set(['node_modules', '.git', '.claude']);
/** Copia el proyecto a la carpeta de una rama: sin dependencias ni enlaces simbólicos, y abierto para el usuario del taller. */
export function copyTree(src: string, dst: string, budget = { files: 0 }): void {
  mkdirSync(dst, { recursive: true, mode: 0o777 }); chmodSync(dst, 0o777);
  let names: string[] = []; try { names = readdirSync(src); } catch { return; }
  for (const name of names) {
    if (SKIP.has(name)) continue;
    const a = join(src, name), b = join(dst, name); let st; try { st = lstatSync(a); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) copyTree(a, b, budget);
    else if (st.isFile()) { if (++budget.files > 5000) throw new Error('el proyecto tiene demasiados archivos para copiarlo'); copyFileSync(a, b); chmodSync(b, 0o666 | (st.mode & 0o111)); }
  }
}
