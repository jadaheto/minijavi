import { Body, Controller, HttpException, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { OwnerService } from '../owner/owner.service';
import { MeetingsService } from './meetings.service';

/** La página del dueño entrega aquí la transcripción que hizo la app de Mac (solo un dispositivo registrado). */
@Controller()
export class MeetingsController {
  constructor(private readonly meetings: MeetingsService, private readonly owner: OwnerService) {}
  @Post('owner/reunion')
  async receive(@Req() req: Request, @Body() body: Record<string, unknown>) {
    if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401);
    const r = await this.meetings.receive(body ?? {});
    if (!r.ok) throw new HttpException({ error: r.error }, 400);
    return { ok: true };
  }
}
