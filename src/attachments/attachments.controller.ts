import { Controller, Delete, Get, Header, HttpException, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { OwnerService } from '../owner/owner.service';
import { AttachmentsService } from './attachments.service';

/** Adjuntos del chat del dueño: subir (el cuerpo de la petición es el archivo), ver los que esperan y quitar. Solo dispositivo registrado. */
@Controller('owner/adjuntos')
export class AttachmentsController {
  constructor(private readonly files: AttachmentsService, private readonly owner: OwnerService) {}
  private require(req: Request) { if (!this.owner.verify(req.headers.cookie)) throw new HttpException({ error: 'no_autorizado' }, 401); }
  private out(a: { id: string; name: string; bytes: number; lines: number }) { return { id: a.id, name: a.name, bytes: a.bytes, lines: a.lines }; }

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Req() req: Request) { this.require(req); return { enabled: this.files.enabled, maxMb: Math.round(this.files.maxBytes / 1048576), max: this.files.maxFiles, items: this.files.list().map((a) => this.out(a)) }; }

  @Post()
  async add(@Req() req: Request, @Query('nombre') nombre: string) {
    this.require(req);
    if (!this.files.enabled) throw new HttpException({ error: 'apagado', message: 'Los adjuntos están apagados.' }, 404);
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > this.files.maxBytes) throw new HttpException({ error: 'invalido', message: `El archivo pesa más de ${Math.round(this.files.maxBytes / 1048576)} MB.` }, 413);
      chunks.push(chunk);
    }
    const r = this.files.add(nombre, Buffer.concat(chunks));
    if (!r.ok) throw new HttpException({ error: 'invalido', message: `No se adjuntó: ${r.error}.` }, 400);
    return this.out(r.item);
  }

  @Delete(':id')
  remove(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: this.files.remove(id) }; }
}
