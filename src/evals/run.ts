import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { EvalCase, parseCases, seedCases } from './cases';
import { fewCasesNote, HELP, parseArgs, pickCases, report, runEval, summarize } from './runner';

/**
 * `npm run evaluar`: corre los casos de evaluación del taller en una carpeta y una base TEMPORALES. No toca los proyectos
 * reales, no publica nada y no escribe a Telegram ni a Plane. Cada caso es un encargo real de Claude Code.
 */
async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) { console.log(HELP); return; }
  if (a.bad.length) { console.error(`Opción desconocida: ${a.bad.join(' ')}\n\n${HELP}`); process.exit(2); }
  let all: EvalCase[] = a.seeds ? seedCases() : [];
  for (const f of a.files) {
    if (!existsSync(f)) { console.error(`No existe el archivo de casos: ${f}`); process.exit(2); }
    const got = parseCases(readFileSync(f, 'utf8'), 'panel');
    if (!got.length) { console.error(`El archivo ${f} no trae casos válidos.`); process.exit(2); }
    const keys = new Set(all.map((c) => c.key));
    all = all.concat(got.map((c) => (keys.has(c.key) ? { ...c, key: `${c.key}-p` } : c)));
  }
  const cases = pickCases(all, a);
  if (!cases.length) { console.error('No hay casos que correr con esas opciones.'); process.exit(2); }
  const total = cases.length * a.reps;
  console.log(`Casos: ${cases.length} (${cases.filter((c) => c.source === 'ejemplo').length} de ejemplo, ${cases.filter((c) => c.source === 'panel').length} tuyos) · repeticiones: ${a.reps} · modelo: ${a.model} · forma: ${a.pattern || 'la que elija el selector'} · revisor: ${a.review ? 'sí' : 'no'}`);
  const few = fewCasesNote(cases.length); if (few) console.log(few);
  console.log(`${total === 1 ? 'Es 1 encargo REAL' : `Son ${total} encargos REALES`} de Claude Code${total === 1 ? '' : ', uno tras otro'} (cada uno suele tardar de 1 a 4 minutos). ${total === 1 ? 'Gasta' : 'Gastan'} tu suscripción.`);
  if (!a.yes) {
    if (!process.stdin.isTTY) { console.error('Para correr sin preguntar agrega --si.'); process.exit(2); }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ans = await new Promise<string>((r) => rl.question('¿Empezar? (s/n) ', r)); rl.close();
    if (!/^s/i.test(ans.trim())) { console.log('No se corrió nada.'); return; }
  }
  if (existsSync('.env')) process.loadEnvFile('.env');
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) { console.error('Falta CLAUDE_CODE_OAUTH_TOKEN en el .env: sin eso el taller no puede trabajar.'); process.exit(2); }
  const data = realpathSync(mkdtempSync(join(tmpdir(), 'minijavi-eval-')));
  // Nada de esta corrida sale de la máquina salvo los proveedores de modelos: base y carpeta temporales, sin Telegram, sin
  // Plane, sin tareas programadas, sin modo negocio. La base de producción nunca se usa.
  Object.assign(process.env, { DATA_DIR: data, DATABASE_URL: '', MODO: '', TALLER_USER: '', TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '', TELEGRAM_BUTTONS: '0', PLANE_MCP_URL: '', RESUMEN_HORA: '-1', NOTICIAS_URL: '',
    NOTICIAS_COLOMBIA: '0', CORREO_AVISOS_MIN: '0', ALERT_CHECK_MINUTES: '600', BACKUP_TELEGRAM: '0', RUTINAS: '0', ADK_TAREAS: '0', CLAUDE_MODEL: a.model, TALLER_REVIEW: a.review ? '1' : '0', TALLER_GIT: '0',
    TALLER_MAX_MINUTES: process.env.EVALUAR_MAX_MINUTOS || '15', TALLER_MAX_PROJECTS: '50' });
  const { NestFactory } = await import('@nestjs/core'), { AppModule } = await import('../app.module');
  const { WorkshopService } = await import('../workshop/workshop.service'), { DbService } = await import('../db/db.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const ws = app.get(WorkshopService), db = app.get(DbService), t0 = Date.now();
  const results = await runEval(ws as any, db, cases, { model: a.model, pattern: a.pattern || undefined, reps: a.reps, formUrl: 'http://localhost/formulario', waitMinutes: Number(process.env.TALLER_MAX_MINUTES) + 5 }, (l) => console.log(l));
  console.log(`\n${report(cases, results)}`);
  const outDir = resolve(process.cwd(), 'data', 'evaluacion'); mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `corrida-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), minutes: +((Date.now() - t0) / 60_000).toFixed(1), options: { model: a.model, pattern: a.pattern, reps: a.reps, review: a.review }, summary: summarize(results), results }, null, 1));
  console.log(`\nDetalle guardado en ${file}`);
  if (!a.keep) rmSync(data, { recursive: true, force: true }); else console.log(`Carpeta temporal conservada: ${data}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
