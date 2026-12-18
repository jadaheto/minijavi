/**
 * Aviso interno: cambió una posición en papel por decisión de Javier en el panel (aprobó, descartó o cerró). La sesión del
 * avatar lo escucha y, si Javier tiene la página abierta en modo dueño, le muestra el panel «Posiciones en papel».
 * Va por aquí (y no inyectando CriptoService en la sesión) para no crear una importación circular.
 */
import { EventEmitter } from 'node:events';

const bus = new EventEmitter();
bus.setMaxListeners(5);
export function emitPaperPanel(panel: Record<string, unknown>): void { try { bus.emit('panel', panel); } catch { /* sin pantalla abierta: nada */ } }
export function onPaperPanel(fn: (panel: Record<string, unknown>) => void): () => void { bus.on('panel', fn); return () => bus.off('panel', fn); }
