import { Body, Controller, Get, Header, HttpException, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ConfigService } from '../config/config.service';
import { OwnerService } from '../owner/owner.service';
import { ROUTINE_TOOLS, RoutinesService } from './routines.service';

/**
 * Las rutinas en el panel: verlas con su próxima ejecución y su último resultado, pausar, reanudar, marcar urgente,
 * probar ahora y borrar. Se crean por voz (el horario lo arma el avatar con lo que dice Javier). Solo dispositivo registrado.
 */
@Controller('owner/rutinas')
export class RoutinesController {
  constructor(private readonly routines: RoutinesService, private readonly owner: OwnerService, private readonly cfg: ConfigService) {}
  private require(req: Request) { if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401); }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request) {
    this.require(req);
    if (!this.routines.enabled) return { enabled: false, routines: [], runs: [], today: 0, daily: 0, max: 0, tools: [] };
    const all = this.routines.list(), runs = await this.routines.runs(40), name = new Map(all.map((r) => [r.id, r.title]));
    return { enabled: true, today: await this.routines.today(), daily: this.cfg.routinesDaily, max: this.cfg.routinesMax, tools: Object.keys(ROUTINE_TOOLS),
      routines: all.map((r) => ({ id: r.id, title: r.title, prompt: r.prompt, when: this.routines.describe(r), status: r.status, urgent: r.urgent, next_at: r.next_at, last_at: r.last_at, last_ok: r.last_ok, last_result: r.last_result, fails: r.fails, runs: r.runs, created_at: r.created_at })),
      runs: runs.map((x) => ({ id: x.id, title: name.get(x.routine_id) ?? 'Rutina borrada', at: x.at, ok: x.ok, silent: x.silent, untrusted: x.untrusted, ms: x.ms, result: x.result, delivered: x.delivered_at === 'descartada' ? 'descartada' : x.delivered_at ? 'sí' : x.ok && !x.silent ? 'pendiente' : '' })) };
  }

  @Post(':id')
  async act(@Req() req: Request, @Param('id') id: string, @Body() body: { accion?: string; urgente?: unknown }) {
    this.require(req);
    const n = Number(id), action = String(body?.accion ?? ''), r = Number.isInteger(n) ? this.routines.get(n) : undefined;
    if (!r) throw new HttpException({ ok: false, message: 'Esa rutina no existe.' }, 404);
    if (action === 'borrar') { await this.routines.remove(n); return { ok: true, message: 'Borrada.' }; }
    if (action === 'pausar') { if (!(await this.routines.pause(n))) throw new HttpException({ ok: false, message: 'Esa rutina ya terminó.' }, 409); return { ok: true, message: 'En pausa.' }; }
    if (action === 'reanudar') { const out = await this.routines.resume(n); if (!out) throw new HttpException({ ok: false, message: 'Esa rutina ya no tiene una próxima ejecución.' }, 409); return { ok: true, message: `Reanudada: la próxima vez será ${this.routines.whenText(out.next_at)}.` }; }
    if (action === 'urgente') { await this.routines.setUrgent(n, body?.urgente === true); return { ok: true, message: body?.urgente === true ? 'Urgente: Telegram te la entrega también de noche.' : 'Ya no es urgente: de noche espera a la mañana.' }; }
    if (action === 'probar') {
      // El clic de Javier la corre ya. No cambia su horario ni envía nada: el resultado se ve aquí.
      const out = await this.routines.test(n);
      if ('error' in out) throw new HttpException({ ok: false, message: `No se probó: ${out.error}.` }, 409);
      return { ok: out.ok, message: !out.ok ? `Falló: ${out.text}` : out.silent ? 'Respondió «sin novedades»: con este resultado no te habría llegado ningún aviso.' : 'Esto es lo que te habría llegado:', result: out.ok && !out.silent ? out.text : '' };
    }
    throw new HttpException({ ok: false, message: 'Acción desconocida.' }, 400);
  }
}
