import { Body, Controller, Get, Header, HttpException, Optional, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { GoogleService } from '../google/google.service';
import { OwnerService } from '../owner/owner.service';
import { IdeasService } from './ideas.service';

/** Las ideas en el panel: verlas, anotar una, corregir, volver a redactar el borrador, pasarla a Google Docs y borrar. Solo dispositivo registrado. */
@Controller('owner/ideas')
export class IdeasController {
  constructor(private readonly ideas: IdeasService, private readonly owner: OwnerService, @Optional() private readonly google?: GoogleService) {}
  private require(req: Request) { if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401); }

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Req() req: Request) {
    this.require(req);
    return { enabled: this.ideas.enabled, canDoc: !!this.google?.has('crear'), ideas: this.ideas.list().map((i) => ({ ...i, notes: i.notes.slice(-60) })) };
  }

  @Post()
  async add(@Req() req: Request, @Body() body: { text?: unknown; title?: unknown }) {
    this.require(req);
    const r = await this.ideas.add(body?.text, body?.title);
    if ('error' in r) throw new HttpException({ ok: false, message: `No se anotó: ${r.error}.` }, 400);
    return { ok: true, id: r.id };
  }

  @Post(':id')
  async act(@Req() req: Request, @Param('id') id: string, @Body() body: { accion?: string; title?: unknown; seed?: unknown; draft?: unknown }) {
    this.require(req);
    const n = Number(id), action = String(body?.accion ?? ''), idea = Number.isInteger(n) ? this.ideas.get(n) : undefined;
    if (!idea) throw new HttpException({ ok: false, message: 'Esa idea no existe.' }, 404);
    if (action === 'borrar') { await this.ideas.remove(n); return { ok: true, message: 'Borrada.' }; }
    if (action === 'cambiar') { await this.ideas.change(n, { ...(body.title !== undefined ? { title: body.title } : {}), ...(body.seed !== undefined ? { seed: body.seed } : {}), ...(body.draft !== undefined ? { draft: body.draft } : {}) }); return { ok: true, message: 'Guardado.' }; }
    if (action === 'redactar') {
      const out = await this.ideas.draft(n);
      if (!out) throw new HttpException({ ok: false, message: 'No se pudo redactar el borrador en este momento.' }, 502);
      return { ok: true, message: `Borrador listo (lo redactó ${out.drafted_by}).` };
    }
    if (action === 'documento') {
      // El clic de Javier es su «sí»: se crea un documento privado en su Drive con el borrador tal como está.
      if (!this.google?.has('crear')) throw new HttpException({ ok: false, message: 'Google no está conectado con permiso para crear documentos.' }, 409);
      if (!idea.draft) throw new HttpException({ ok: false, message: 'Esa idea todavía no tiene borrador.' }, 409);
      try { const f = await this.google.createDoc(`Idea: ${idea.title}`, idea.draft, 'idea'); return { ok: true, message: 'Documento creado en tu Drive.', link: f.link }; }
      catch (e) { throw new HttpException({ ok: false, message: `No se pudo crear el documento: ${(e as Error).message}.` }, 502); }
    }
    throw new HttpException({ ok: false, message: 'Acción desconocida.' }, 400);
  }
}
