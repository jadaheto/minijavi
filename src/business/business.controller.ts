import { Controller, Get, Header, HttpException, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { ConfigService } from '../config/config.service';
import { UsageService } from '../usage/usage.service';
import { BusinessService } from './business.service';

/**
 * `GET /api/modo`: la pagina pregunta que es este servicio (minijavi de Javier, o el asistente de un negocio con su marca).
 * `GET /api/consumo?dias=30` con cabecera `X-Reporte-Secret`: Javier lee el consumo de este cliente para cobrarlo.
 */
@Controller('api')
export class BusinessController {
  constructor(private readonly biz: BusinessService, private readonly cfg: ConfigService, private readonly usage: UsageService) {}

  @Get('modo')
  @Header('Cache-Control', 'no-store')
  mode() {
    if (this.biz.on) return this.biz.info();
    // Para la pantalla de entrada: a dónde escribirle a Javier si la persona no quiere hablar, y la política de privacidad.
    return { modo: 'javier', contacto: /^https:\/\//.test(this.cfg.contactUrl) ? this.cfg.contactUrl : '', privacidad: this.cfg.privacyUrl, chat: !!this.cfg.visitorChat };
  }

  /**
   * Manifest de la app instalada (Safari → «Añadir al Dock» en Mac, «Añadir a inicio» en iPhone). Solo describe: nombre,
   * iconos y accesos directos. En modo negocio lleva el nombre del negocio y nada de Javier.
   */
  @Get('app.webmanifest')
  @Header('Content-Type', 'application/manifest+json; charset=utf-8')
  @Header('Cache-Control', 'no-cache')
  manifest() { return appManifest(this.biz.on ? this.biz.config.nombre : ''); }

  @Get('consumo')
  @Header('Cache-Control', 'no-store')
  async consumo(@Req() req: Request, @Query('dias') dias: string) {
    const given = Buffer.from(String(req.headers['x-reporte-secret'] ?? '')), want = Buffer.from(this.cfg.reportSecret);
    if (!this.cfg.reportSecret || given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpException({ error: 'no_autorizado' }, 401);
    const days = await this.usage.days(Math.min(92, Math.max(1, Number(dias) || 30)));
    return { negocio: this.biz.on ? this.biz.config.nombre : 'minijavi', dias: days };
  }
}

/** Fondo de la página del avatar (el color que toma la barra de título de la app instalada). */
export const APP_BG = '#101418';
export function appManifest(business = ''): Record<string, unknown> {
  const base = { id: '/', start_url: '/', scope: '/', display: 'standalone', lang: 'es', background_color: APP_BG, theme_color: APP_BG };
  if (business) return { ...base, name: business.slice(0, 40), short_name: business.slice(0, 12) };
  const icon = (n: number) => ({ src: `/img/app/icono-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' });
  return { ...base, name: 'Javi', short_name: 'Javi', description: 'El avatar de Javier: háblale o escríbele.', categories: ['productivity'],
    icons: [icon(512), icon(1024)],
    shortcuts: [
      { name: 'Chat escrito', short_name: 'Chat', url: '/?abrir=chat', icons: [icon(512)] },
      { name: 'Resumen del día', short_name: 'Resumen', url: '/?abrir=resumen', icons: [icon(512)] },
      { name: 'Panel del dueño', short_name: 'Panel', url: '/dueno.html', icons: [icon(512)] },
    ] };
}
