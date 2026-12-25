import { Controller, Get, HttpException, Req } from '@nestjs/common';
import type { Request } from 'express';
import { OwnerService } from '../owner/owner.service';
import { WorkSessionsService } from './work-sessions.service';

/** El reloj de la sesión de trabajo, para la página del dueño (solo un dispositivo registrado). */
@Controller()
export class WorkController {
  constructor(private readonly work: WorkSessionsService, private readonly owner: OwnerService) {}
  @Get('owner/trabajo')
  status(@Req() req: Request) {
    if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401);
    return { active: this.work.enabled ? this.work.active() : null };
  }
}
