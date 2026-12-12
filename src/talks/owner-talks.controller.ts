import { Controller, Delete, Get, Header, HttpException, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ConfigService } from '../config/config.service';
import { OwnerService } from '../owner/owner.service';
import { CHANNEL_LABEL, OwnerTalksService, talkRange } from './owner-talks.service';

/**
 * «Mis conversaciones» en el panel: lo que Javier habló con el avatar (resumen y texto), con buscador por tema y fecha,
 * ver una completa y borrar una o todas. Solo dispositivo registrado. Solo muestra y borra: no cambia nada más.
 */
@Controller('owner/mis-conversaciones')
export class OwnerTalksController {
  constructor(private readonly talks: OwnerTalksService, private readonly owner: OwnerService, private readonly cfg: ConfigService) {}
  private require(req: Request) { if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401); }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Query('q') q?: string, @Query('cuando') cuando?: string) {
    this.require(req);
    if (!this.talks.enabled) return { enabled: false, total: 0, days: 0, summaryDays: 0, talks: [] };
    const range = talkRange({ cuando }, new Date(), this.cfg.timezone), text = String(q ?? '').slice(0, 120).trim();
    const hits = await this.talks.search(text, 'error' in range ? {} : range, 60, true);
    return { enabled: true, total: await this.talks.count(), days: this.cfg.ownerTalksDays, summaryDays: this.cfg.ownerTalksSummaryDays, searched: !!text,
      talks: hits.map((h) => ({ id: h.id, at: h.at, channel: CHANNEL_LABEL[h.channel] ?? h.channel, turns: h.turns, summary: h.summary, snippets: h.snippets, gone: h.gone })) };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async one(@Req() req: Request, @Param('id') id: string) {
    this.require(req);
    const t = Number.isInteger(Number(id)) ? await this.talks.get(Number(id)) : undefined;
    if (!t) throw new HttpException({ ok: false, message: 'Esa conversación no existe.' }, 404);
    return { id: t.id, at: t.at, channel: CHANNEL_LABEL[t.channel] ?? t.channel, turns: t.turns, summary: t.summary, body: t.body };
  }

  @Post('borrar-todo')
  async wipe(@Req() req: Request) { this.require(req); const n = await this.talks.removeAll(); return { ok: true, message: n ? `Se borraron ${n} conversaciones.` : 'No había nada que borrar.' }; }

  @Delete(':id')
  async remove(@Req() req: Request, @Param('id') id: string) {
    this.require(req);
    if (!Number.isInteger(Number(id)) || !(await this.talks.remove(Number(id)))) throw new HttpException({ ok: false, message: 'Esa conversación no existe.' }, 404);
    return { ok: true, message: 'Borrada.' };
  }
}
