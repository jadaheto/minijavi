import { Body, Controller, Delete, Get, HttpException, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { OwnerService } from '../owner/owner.service';
import { HealthService } from './health.service';

/**
 * Entrada de los datos de salud. `POST /api/salud` NO usa la cookie del panel (lo llama un atajo del iPhone): lleva su
 * propia clave en `Authorization: Bearer <SALUD_CLAVE>`. La clave solo sirve para ENVIAR datos: no lee nada ni da acceso
 * al modo dueño. Sin clave buena responde 401 sin decir si la salud existe.
 */
@Controller()
export class SaludController {
  constructor(private readonly health: HealthService, private readonly owner: OwnerService) {}

  @Post('api/salud')
  async ingest(@Req() req: Request, @Body() body: unknown) {
    const auth = String(req.headers.authorization ?? ''), key = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() ?? '';
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0].trim();
    const st = this.health.checkKey(key, ip);
    if (st === 'bloqueada') throw new HttpException({ error: 'espera' }, 429);
    if (st !== 'ok') throw new HttpException({ error: 'no_autorizado' }, 401);
    const r = await this.health.ingest(body);
    if (!r.ok) throw new HttpException({ error: 'sin_datos', message: r.text }, 400);
    return { ok: true, dia: r.day, guardado: r.saved, no_reconocido: r.rejected, por_que: r.why }; // nunca devuelve valores
  }

  private require(req: Request) { if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401); }
  @Get('owner/salud')
  async status(@Req() req: Request) { this.require(req); const st = await this.health.status(); return { ...st, days: st.enabled ? await this.health.days(14) : [], total: st.days }; }
  @Delete('owner/salud')
  async erase(@Req() req: Request) { this.require(req); await this.health.erase(); return { ok: true }; }
}
