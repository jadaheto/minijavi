import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { panelBoard, panelCompare, panelRun } from './history';
import { EvalCase, parseCases, seedCases } from './cases';
import { boardReport, boardSides, boardSummary, runMany, compareReport, compareSummary, fewCasesNote, HELP, makeRunner, parseArgs, parseSide, pickCases, report, runCompare, runEval, SideConfig, sideText, summarize } from './runner';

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
  let sides: [SideConfig, SideConfig] | undefined, board: SideConfig[] | undefined;
  if (a.board) {
    if (a.compare) { console.error('Usa --posiciones o --comparar, no los dos.'); process.exit(2); }
    const b = boardSides(a); if (typeof b === 'string') { console.error(b); process.exit(2); }
    board = b; if (!a.repsSet) a.reps = 3; // tres intentos por caso y variante, salvo que se diga otra cosa
  } else if (a.variants.length || a.without.length) { console.error('--variante y --sin solo se usan con --posiciones.'); process.exit(2); }
  if (a.compare) {
    if (!a.a.trim() && !a.b.trim()) { console.error('Para comparar hacen falta --a "<config>" y --b "<config>" (al menos una distinta). Mira --ayuda.'); process.exit(2); }
    const sa = parseSide('A', a.a, a.model), sb = parseSide('B', a.b, a.model);
    for (const x of [sa, sb]) if (typeof x === 'string') { console.error(x); process.exit(2); }
    sides = [sa as SideConfig, sb as SideConfig];
    if (sideText(sides[0]) === sideText(sides[1])) { console.error('Las dos configuraciones son iguales: no hay nada que comparar.'); process.exit(2); }
  } else if (a.a || a.b) { console.error('--a y --b solo se usan con --comparar.'); process.exit(2); }
  const total = cases.length * a.reps * (board ? board.length : sides ? 2 : 1);
  if (board) console.log(`Tabla de posiciones sobre ${cases.length} ${cases.length === 1 ? 'caso' : 'casos'} · ${a.reps} ${a.reps === 1 ? 'intento' : 'intentos'} por caso y variante · modelo base: ${a.model}\n${board.map((s) => `  ${s.label}${s.text ? ` (${sideText(s)})` : ''}`).join('\n')}`);
  else if (sides) console.log(`Comparación sobre ${cases.length} ${cases.length === 1 ? 'caso' : 'casos'} (${cases.filter((c) => c.source === 'panel').length} tuyos) · repeticiones: ${a.reps}\n  A: ${sideText(sides[0])}\n  B: ${sideText(sides[1])}`);
  else console.log(`Casos: ${cases.length} (${cases.filter((c) => c.source === 'ejemplo').length} de ejemplo, ${cases.filter((c) => c.source === 'panel').length} tuyos) · repeticiones: ${a.reps} · modelo: ${a.model} · forma: ${a.pattern || 'la que elija el selector'} · revisor: ${a.review ? 'sí' : 'no'}`);
  const few = fewCasesNote(cases.length); if (few) console.log(few);
  if (sides && a.reps < 2) console.log('Con una sola repetición, una diferencia de un caso puede ser azar.');
  console.log(`${total === 1 ? 'Es 1 encargo REAL' : `Son ${total} encargos REALES`} de Claude Code${total === 1 ? '' : ', uno tras otro'} (cada uno suele tardar de 1 a 4 minutos). ${total === 1 ? 'Gasta' : 'Gastan'} tu suscripción.`);
  if (!a.yes) {
    if (!process.stdin.isTTY) { console.error('Para correr sin preguntar agrega --si.'); process.exit(2); }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ans = await new Promise<string>((r) => rl.question('¿Empezar? (s/n) ', r)); rl.close();
    if (!/^s/i.test(ans.trim())) { console.log('No se corrió nada.'); return; }
  }
  if (existsSync('.env')) process.loadEnvFile('.env');
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) { console.error('Falta CLAUDE_CODE_OAUTH_TOKEN en el .env: sin eso el taller no puede trabajar.'); process.exit(2); }
  const { NestFactory } = await import('@nestjs/core'), { AppModule } = await import('../app.module');
  const { WorkshopService } = await import('../workshop/workshop.service'), { DbService } = await import('../db/db.service');
  const maxMin = process.env.EVALUAR_MAX_MINUTOS || '15', dirs: string[] = [], original = { ...process.env };
  /** Un taller completo con su carpeta y su base TEMPORALES. La configuración se lee al crearlo: cada lado tiene la suya. */
  const open = async (model: string, review: boolean, extra: Record<string, string> = {}) => {
    const data = realpathSync(mkdtempSync(join(tmpdir(), 'minijavi-eval-'))); dirs.push(data);
    for (const k of Object.keys(process.env)) if (!(k in original)) delete process.env[k];
    Object.assign(process.env, original, extra);
    // Nada de esta corrida sale de la máquina salvo los proveedores de modelos: base y carpeta temporales, sin Telegram, sin
    // Plane, sin tareas programadas, sin modo negocio. La base de producción nunca se usa. Esto va DESPUÉS de lo que pida cada lado.
    Object.assign(process.env, { DATA_DIR: data, DATABASE_URL: '', MODO: '', TALLER_USER: '', TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '', TELEGRAM_BUTTONS: '0', PLANE_MCP_URL: '', RESUMEN_HORA: '-1', NOTICIAS_URL: '',
      NOTICIAS_COLOMBIA: '0', CORREO_AVISOS_MIN: '0', ALERT_CHECK_MINUTES: '600', BACKUP_TELEGRAM: '0', RUTINAS: '0', ADK_TAREAS: '0', CLAUDE_MODEL: model, TALLER_REVIEW: review ? '1' : '0', TALLER_GIT: '0',
      TALLER_MAX_MINUTES: maxMin, TALLER_MAX_PROJECTS: '50' });
    const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
    return { ws: app.get(WorkshopService) as any, db: app.get(DbService) };
  };
  const t0 = Date.now(), waitMinutes = Number(maxMin) + 5, formUrl = 'http://localhost/formulario';
  const outDir = resolve(process.cwd(), 'data', 'evaluacion'); mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  // La versión del código con la que se corrió (para el historial del panel). Sin git, queda vacía.
  const rev = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }), version = rev.status === 0 ? rev.stdout.trim() : '';
  const meta = () => ({ at: new Date().toISOString(), minutes: +((Date.now() - t0) / 60_000).toFixed(1), version, reps: a.reps });
  let file: string;
  if (board) {
    const opened: { ws: any; db: any }[] = [];
    for (const s of board) opened.push(await open(s.model, s.review, s.env));
    const res = await runMany(board.map((s, i) => makeRunner(opened[i].ws, opened[i].db, { model: s.model, pattern: s.pattern || undefined, reps: a.reps, formUrl, waitMinutes }, (l) => console.log(l), s.label)), cases, a.reps);
    console.log(`\n${boardReport(cases, board, res)}`);
    file = join(outDir, `posiciones-${stamp}.json`);
    writeFileSync(file, JSON.stringify({ kind: 'posiciones', at: new Date().toISOString(), minutes: +((Date.now() - t0) / 60_000).toFixed(1), reps: a.reps, sides: board.map((s, i) => ({ label: s.label, config: sideText(s), results: res[i] })), summary: boardSummary(cases, board, res), panel: panelBoard(cases, board, res, meta()) }, null, 1));
  } else if (sides) {
    const [sa, sb] = sides, ta = await open(sa.model, sa.review, sa.env), tb = await open(sb.model, sb.review, sb.env);
    const run = (s: SideConfig, t: { ws: any; db: any }) => makeRunner(t.ws, t.db, { model: s.model, pattern: s.pattern || undefined, reps: a.reps, formUrl, waitMinutes }, (l) => console.log(l), s.label);
    const res = await runCompare(run(sa, ta), run(sb, tb), cases, a.reps);
    console.log(`\n${compareReport(cases, res, sa, sb)}`);
    file = join(outDir, `comparacion-${stamp}.json`);
    writeFileSync(file, JSON.stringify({ kind: 'comparacion', at: new Date().toISOString(), minutes: +((Date.now() - t0) / 60_000).toFixed(1), reps: a.reps, a: { config: sideText(sa), results: res.A }, b: { config: sideText(sb), results: res.B }, summary: compareSummary(cases, res), panel: panelCompare(cases, res, sa, sb, meta()) }, null, 1));
  } else {
    const t = await open(a.model, a.review);
    const results = await runEval(t.ws, t.db, cases, { model: a.model, pattern: a.pattern || undefined, reps: a.reps, formUrl, waitMinutes }, (l) => console.log(l));
    console.log(`\n${report(cases, results)}`);
    file = join(outDir, `corrida-${stamp}.json`);
    writeFileSync(file, JSON.stringify({ kind: 'corrida', at: new Date().toISOString(), minutes: +((Date.now() - t0) / 60_000).toFixed(1), options: { model: a.model, pattern: a.pattern, reps: a.reps, review: a.review }, summary: summarize(results), results,
      panel: panelRun(cases, results, [`modelo ${a.model}`, a.pattern ? `forma ${a.pattern}` : 'forma según el selector', a.review ? 'con revisor' : ''].filter(Boolean).join(' · '), meta()) }, null, 1));
  }
  console.log(`\nDetalle guardado en ${file}\nPara verlo en el panel: Taller → Casos de evaluación → Subir resultado, y elige ese archivo.`);
  if (!a.keep) for (const d of dirs) rmSync(d, { recursive: true, force: true }); else console.log(`Carpetas temporales conservadas: ${dirs.join(', ')}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
