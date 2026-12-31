import { Body, Controller, Get, Header, HttpException, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { OwnerService } from '../owner/owner.service';
import { MISSION_TOOLS, MissionsService } from './missions.service';
import { MissionsVoice } from './missions.tool';

/**
 * Las misiones para pintarlas en pantalla: la lista con su actividad reciente, y una con sus notas (y versiones), sus
 * despertares y su bitácora. Pausar, reanudar, despertar, responder, eliminar y el interruptor general. Se CREAN solo
 * hablando o escribiendo (el avatar repite cómo la entendió y Javier confirma). Solo dispositivo registrado.
 */
@Controller('owner/misiones')
export class MissionsController {
  constructor(private readonly missions: MissionsService, private readonly owner: OwnerService) {}
  private require(req: Request) { if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401); }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request) {
    this.require(req);
    const ms = this.missions;
    if (!ms.enabled) return { enabled: false, held: '', missions: [], tools: [] };
    const all = await ms.list(), out = [];
    for (const m of all.slice(0, 50)) out.push({ ...MissionsVoice.card(ms, m), wakesToday: await ms.wakesToday(m.id), activity: (await ms.activity(m.id, 6)).map((l) => ({ at: l.at, kind: l.kind, text: l.text })) });
    return { enabled: true, held: await ms.held(), missions: out, tools: Object.keys(MISSION_TOOLS) };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async one(@Req() req: Request, @Param('id') id: string, @Query('n') n?: string) {
    this.require(req);
    const ms = this.missions, m = ms.enabled ? await ms.get(Number(id)) : undefined;
    if (!m) throw new HttpException({ ok: false, message: 'Esa misión no existe.' }, 404);
    return { mission: MissionsVoice.card(ms, m), notes: await ms.noteVersions(m.id, 10), wakes: await ms.wakes(m.id, 20), activity: await ms.activity(m.id, Math.min(200, Number(n) || 60)) };
  }

  @Post('pausa')
  async hold(@Req() req: Request, @Body() body: { pausa?: unknown }) {
    this.require(req);
    if (!this.missions.enabled) throw new HttpException({ ok: false, message: 'Las misiones están apagadas.' }, 409);
    await this.missions.holdAll(body?.pausa === true);
    const held = await this.missions.held();
    return { ok: true, held, message: held === 'variable' ? 'Siguen detenidas por la variable MISIONES_PAUSA del servidor.' : held ? 'Todas en pausa: ninguna despierta.' : 'Las misiones vuelven a despertar a su hora.' };
  }

  @Post(':id')
  async act(@Req() req: Request, @Param('id') id: string, @Body() body: { accion?: string; respuesta?: unknown }) {
    this.require(req);
    const ms = this.missions, m = ms.enabled ? await ms.get(Number(id)) : undefined, action = String(body?.accion ?? '');
    if (!m) throw new HttpException({ ok: false, message: 'Esa misión no existe.' }, 404);
    if (action === 'eliminar') { await ms.remove(m.id); return { ok: true, message: 'Eliminada.' }; }
    if (action === 'pausar') { if (!(await ms.pause(m.id))) throw new HttpException({ ok: false, message: 'Esa misión ya está completada.' }, 409); return { ok: true, message: 'En pausa.' }; }
    if (action === 'reanudar') { const r = await ms.resume(m.id); if (!r) throw new HttpException({ ok: false, message: 'Esa misión ya está completada.' }, 409); return { ok: true, message: `Activa: despierta ${ms.whenText(r.mission.next_at)}. ${r.note}`.trim() }; }
    if (action === 'despertar') { const r = await ms.wakeNow(m.id); if ('error' in r) throw new HttpException({ ok: false, message: `No se hizo: ${r.error}.` }, 409); return { ok: true, message: 'Va a revisar en menos de un minuto.' }; }
    if (action === 'responder') { const r = await ms.answer(m.id, body?.respuesta); if ('error' in r) throw new HttpException({ ok: false, message: `No se anotó: ${r.error}.` }, 409); return { ok: true, message: 'Anotado: la misión sigue con tu respuesta.' }; }
    throw new HttpException({ ok: false, message: 'Acción desconocida.' }, 400);
  }
}
