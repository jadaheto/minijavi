// Prepara el modelo pequeño de español de Vosk (Apache 2.0, ~39 MB) para la prueba del oído en el carro:
// lo baja de alphacephei.com, y lo deja como public/vendor/vosk/model.tar.gz (una carpeta «model», como pide vosk-browser).
// No entra al repositorio. Si falla (sin red), solo avisa: la página de prueba dirá que falta el modelo.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'public', 'vendor', 'vosk', 'model.tar.gz');
const NAME = 'vosk-model-small-es-0.42', URL_ = process.env.VOSK_MODELO_URL || `https://alphacephei.com/vosk/models/${NAME}.zip`;
if (existsSync(out) && statSync(out).size > 10_000_000) { console.log('vosk: el modelo ya está'); process.exit(0); }
const tmp = mkdtempSync(join(tmpdir(), 'vosk-'));
try {
  const r = await fetch(URL_, { signal: AbortSignal.timeout(180_000) });
  if (!r.ok) throw new Error(`el servidor del modelo respondió ${r.status}`);
  const zip = Buffer.from(await r.arrayBuffer());
  if (zip.length < 20_000_000 || zip.length > 120_000_000 || zip.readUInt32LE(0) !== 0x04034b50) throw new Error('lo que llegó no parece el modelo');
  writeFileSync(join(tmp, 'm.zip'), zip);
  execFileSync('unzip', ['-q', '-o', 'm.zip'], { cwd: tmp });
  renameSync(join(tmp, NAME), join(tmp, 'model'));
  mkdirSync(dirname(out), { recursive: true });
  execFileSync('tar', ['-czf', out, 'model'], { cwd: tmp });
  console.log(`vosk: modelo listo (${Math.round(statSync(out).size / 1e6)} MB)`);
} catch (e) { console.warn(`vosk: no se pudo preparar el modelo (${e.message}); la prueba del oído en el carro no funcionará hasta correr «npm run vosk»`); }
finally { rmSync(tmp, { recursive: true, force: true }); }
