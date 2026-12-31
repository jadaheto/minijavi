import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';

/** Lo que se mide. La unidad va en el nombre: _s segundos, _in/_out/_cache tokens, _chars caracteres, _usd dolares. */
export const USAGE_KEYS = [
  'misiones_creadas', 'misiones_despertares', 'misiones_avisos', 'misiones_rechazos', 'misiones_pausadas', 'misiones_tokens', 'misiones_solicitudes', 'misiones_aprobadas', 'misiones_rechazadas', 'misiones_vencidas',
  'sesiones', 'sesiones_dueno', 'sesiones_bolsillo', 'avisos', 'demos',
  'deepgram_s', 'deepgram_susp_s', 'deepgram_pre_s', 'openai_stt_s', 'openai_stt_sesiones', 'openai_stt_pre_s', 'escucha_descartado_alfabeto', 'escucha_descartado_confianza',
  'deepseek_calls', 'deepseek_in', 'deepseek_cache', 'deepseek_out', 'deepseek_sin_dato',
  'eleven_calls', 'eleven_chars',
  'jev_calls', 'jev_in', 'capaz_calls', 'capaz_in', 'capaz_out', 'decisiones', 'decisiones_defecto',
  'chat_visitantes',
  'eleven_stt_s', 'eleven_stt_sesiones', 'eleven_stt_pre_s',
  'voz_pausas', 'voz_cortes', 'voz_corte_ms', 'voz_consultas_canceladas', 'voz_turnos', 'voz_primer_audio_ms', 'voz_anticipo_lanzado', 'voz_anticipo_reutilizado', 'voz_anticipo_mismo_sentido', 'voz_consultas_adelantadas', 'voz_consultas_reutilizadas', 'voz_respuestas_adelantadas',
  'nvidia_calls', 'cripto_parada', 'cripto_tickets_reales', 'cripto_escalera', 'cripto_sombra', 'cripto_sombra_resueltos', 'cripto_fusible_pass', 'cripto_fusible_block', 'cripto_limites_endurecidos', 'salud_envios', 'salud_consultas', 'n8n_plantillas_busquedas', 'n8n_plantillas_abiertas', 'n8n_importar_fallos', 'n8n_flujos_creados', 'n8n_flujos_encargados', 'whatsapp_dueno_mensajes', 'whatsapp_dueno_botones', 'whatsapp_dueno_avisos', 'whatsapp_dueno_avisos_voz', 'mac_acciones', 'plane_modulos_consultas', 'plane_modulos_avisos', 'plane_modulos_vistas', 'trabajo_sesiones', 'reuniones', 'vision_pantallas', 'mac_atajos', 'mac_negadas', 'whatsapp_dueno_recordatorios', 'n8n_actualizar_fallos', 'n8n_flujos_actualizados', 'n8n_cambios_encargados', 'cripto_analisis', 'cripto_votos', 'cripto_abstenciones', 'cripto_revisiones', 'cripto_papel', 'cripto_papel_auto', 'cripto_cotizaciones', 'vision_miradas', 'ideas_anotadas', 'rutinas_creadas', 'conversaciones_guardadas', 'historial_resumenes', 'chat_escrito', 'chat_adjuntos', 'chat_adjuntos_leidos', 'taller_adjuntos', 'taller_estructuras', 'telegram_archivos', 'telegram_corregido', 'telegram_fotos_enviadas', 'telegram_noticias_lista', 'telegram_noticias_abiertas', 'conversaciones_resumidas', 'conversaciones_busquedas', 'telegram_mensajes', 'telegram_respuestas', 'telegram_bloqueado', 'telegram_voz', 'telegram_fotos', 'rutinas_ejecutadas', 'rutinas_fallidas', 'rutinas_bloqueado', 'rutinas_tope', 'ideas_borradores', 'adk_tareas', 'adk_flujos', 'adk_encargos', 'adk_comentarios', 'memoria_guardados', 'memoria_propuestos', 'memoria_olvidados', 'memoria_repasos', 'web_tavily', 'web_brave', 'web_openai', 'web_openai_in', 'web_openai_out', 'web_paginas', 'web_bloqueado', 'negocio_pedidos', 'negocio_citas', 'negocio_humano', 'demo_page_sesiones', 'demo_page_s', 'demo_docs', 'conocimiento_docs', 'conocimiento_guardados', 'conocimiento_sincronizados', 'avatar_solicitudes', 'avatar_comprobantes', 'avatar_pagos_aprobados', 'avatar_pagos_rechazados', 'avatar_retratos', 'avatar_completados', 'avatar_errores', 'avatar_whatsapp', 'conexion_calls', 'conexion_bloqueadas', 'conexion_voz', 'conexion_segundo_plano', 'conexion_inyeccion', 'conexion_fuga_bloqueada', 'resumen_enviado', 'youtube_searches', 'spotify_searches', 'spotify_remote', 'tesla_calls', 'google_calls', 'google_fondo', 'google_creados', 'google_doc_capaz', 'google_drive_lista', 'google_drive_leido', 'google_drive_bloqueado', 'google_correo_lista', 'google_correo_leido', 'google_correo_bloqueado', 'news_fetches', 'news_articles', 'polymarket_calls', 'maps_calls', 'charger_searches', 'wa_in', 'wa_out', 'image_searches', 'image_generations', 'image_openai', 'image_magnific',
  'claude_jobs', 'claude_s', 'claude_turns', 'claude_usd', 'claude_tokens_in', 'claude_tokens_out', 'taller_variantes', 'taller_variantes_elegidas', 'taller_ganchos_bloqueos', 'taller_ganchos_avisos', 'taller_limite_pasos', 'taller_callejones', 'taller_sesion_perdida', 'taller_cola_propuestas', 'taller_cola_aprobadas', 'taller_cola_lanzadas', 'taller_contrato', 'taller_contrato_fallos', 'taller_guardia_fallos', 'respaldo_jobs', 'respaldo_calls', 'respaldo_in', 'respaldo_out',
] as const;
export type UsageKey = (typeof USAGE_KEYS)[number];
export type UsageDay = { day: string } & Partial<Record<UsageKey, number>> & { estimado_usd?: number };

/**
 * Consumo por dia de cada proveedor (pedido por Javier el 2026-11-18: saber adonde se va el gasto antes de optimizar).
 * Se acumula en memoria y se guarda cada 20 s en la tabla `uso`; asi contar cada trama de audio no escribe en la base.
 * Son medidas propias, no la factura: sirven para comparar dias y ver que pesa mas.
 */
@Injectable()
export class UsageService implements OnModuleDestroy {
  private readonly log = new Logger(UsageService.name);
  private readonly pending = new Map<string, number>();
  private readonly timer: NodeJS.Timeout;
  private readonly dayFmt: Intl.DateTimeFormat;

  constructor(private readonly cfg: ConfigService, private readonly db: DbService) {
    this.dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.timezone });
    this.timer = setInterval(() => void this.flush(), 20_000);
    this.timer.unref();
  }
  async onModuleDestroy() { clearInterval(this.timer); await this.flush(); }

  add(key: UsageKey, n = 1) {
    if (!Number.isFinite(n) || n <= 0) return;
    const k = `${this.dayFmt.format(new Date())}|${key}`;
    this.pending.set(k, (this.pending.get(k) ?? 0) + n);
  }

  async flush() {
    if (!this.pending.size) return;
    const batch = [...this.pending]; this.pending.clear();
    for (const [k, v] of batch) {
      const [day, key] = k.split('|');
      try { await this.db.query('INSERT INTO uso (day, key, value) VALUES ($1, $2, $3) ON CONFLICT (day, key) DO UPDATE SET value = uso.value + excluded.value', [day, key, v]); }
      catch (e) { this.pending.set(k, (this.pending.get(k) ?? 0) + v); this.log.warn(`no se pudo guardar el consumo: ${(e as Error).message}`); return; } // se reintenta en el siguiente volcado
    }
  }

  /** Ultimos `days` dias con datos, del mas reciente al mas antiguo. */
  async days(days = 14): Promise<UsageDay[]> {
    await this.flush();
    const since = this.dayFmt.format(new Date(Date.now() - (Math.min(90, Math.max(1, days)) - 1) * 86_400_000));
    const rows = await this.db.query<{ day: string; key: UsageKey; value: number }>('SELECT day, key, value FROM uso WHERE day >= $1 ORDER BY day DESC', [since]);
    const out = new Map<string, UsageDay>();
    for (const r of rows) { const d = out.get(r.day) ?? { day: r.day }; d[r.key] = Math.round(Number(r.value) * 100) / 100; out.set(r.day, d); }
    const prices = this.cfg.usagePrices;
    for (const d of out.values()) {
      let usd = 0, any = false;
      for (const [key, price] of Object.entries(prices)) { const v = d[key as UsageKey]; if (v) { usd += v * price; any = true; } }
      if (any) d.estimado_usd = Math.round(usd * 1000) / 1000;
    }
    return [...out.values()];
  }

  /** Un dia contado en una frase, para que el avatar lo diga. */
  describe(d: UsageDay): string {
    const n = (v?: number) => Math.round(v ?? 0).toLocaleString('es-CO'), min = (v?: number) => ((v ?? 0) < 90 ? `${Math.round(v ?? 0)} segundos` : `${Math.round((v ?? 0) / 60)} min`);
    const parts = [`${d.day}: ${n(d.sesiones)} conversaciones`];
    if (d.deepgram_s) parts.push(`escucha (Deepgram) ${min(d.deepgram_s)}${d.deepgram_susp_s ? `, de ellos ${min(d.deepgram_susp_s)} suspendido` : ''}`);
    if (d.deepseek_calls || d.deepseek_sin_dato) {
      const cache = d.deepseek_in ? Math.round(((d.deepseek_cache ?? 0) / d.deepseek_in) * 100) : 0;
      parts.push(`modelo (DeepSeek) ${n((d.deepseek_calls ?? 0) + (d.deepseek_sin_dato ?? 0))} llamadas, ${n(d.deepseek_in)} tokens leídos (${cache} % en caché) y ${n(d.deepseek_out)} escritos` +
        (d.deepseek_sin_dato ? `; ${n(d.deepseek_sin_dato)} llamadas se cortaron sin dato de tokens` : ''));
    }
    if (d.jev_calls) parts.push(`decisiones con Jev ${n(d.jev_calls)} (${n(d.jev_in)} tokens)`);
    if (d.capaz_calls) parts.push(`modelo capaz ${n(d.capaz_calls)} llamadas (${n(d.capaz_in)} tokens leídos, ${n(d.capaz_out)} escritos)`);
    if (d.eleven_chars) parts.push(`voz (ElevenLabs) ${n(d.eleven_chars)} caracteres`);
    if (d.nvidia_calls) parts.push(`búsquedas en la base de conocimiento ${n(d.nvidia_calls)}`);
    if (d.wa_out) parts.push(`mensajes de WhatsApp respondidos ${n(d.wa_out)}`);
    if (d.tesla_calls) parts.push(`consultas al Tesla ${n(d.tesla_calls)}`);
    if (d.spotify_searches) parts.push(`búsquedas de Spotify ${n(d.spotify_searches)}`);
    if (d.youtube_searches) parts.push(`búsquedas de YouTube ${n(d.youtube_searches)}`);
    if (d.image_searches) parts.push(`búsquedas de fotos ${n(d.image_searches)}`);
    if (d.image_generations) parts.push(`imágenes generadas ${n(d.image_generations)}`);
    if (d.claude_jobs) parts.push(`Claude Code ${n(d.claude_jobs)} encargos, ${min(d.claude_s)}${d.claude_usd ? `, equivalente a ${d.claude_usd.toFixed(2)} dólares de API (va por la suscripción)` : ''}`);
    if (d.estimado_usd !== undefined) parts.push(`costo estimado con tus precios ${d.estimado_usd.toFixed(2)} dólares`);
    return parts.join('; ') + '.';
  }
}
