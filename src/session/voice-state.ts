/**
 * Máquina de estados de la voz (VOZ_ESTADOS, pedido por Javier el 2026-12-30). UNA por conversación, en el servidor:
 * la sesión le pide cada cambio con su motivo y ella decide si vale; el navegador solo dibuja lo que le llega. Sin
 * dependencias: se prueba sola.
 */
export const VOICE_STATES = ['reposo', 'escuchando', 'pensando', 'trabajando', 'hablando', 'pausado', 'suspendido', 'error'] as const;
export type VoiceState = (typeof VOICE_STATES)[number];
export interface StateChange { state: VoiceState; from: VoiceState; at: number; why: string }

/** A qué estados se puede pasar desde cada uno. Lo que no está aquí se rechaza. */
export const NEXT: Record<VoiceState, readonly VoiceState[]> = {
  reposo: ['escuchando', 'error'],                                                              // se abrió la conversación
  escuchando: ['pensando', 'hablando', 'pausado', 'suspendido', 'error', 'reposo'],             // hablando directo: un saludo o un aviso
  pensando: ['trabajando', 'hablando', 'escuchando', 'pausado', 'suspendido', 'error', 'reposo'],
  trabajando: ['pensando', 'hablando', 'escuchando', 'pausado', 'suspendido', 'error', 'reposo'],
  hablando: ['escuchando', 'pensando', 'trabajando', 'pausado', 'suspendido', 'error', 'reposo'],
  pausado: ['escuchando', 'pensando', 'suspendido', 'error', 'reposo'],                         // en pausa no habla por su cuenta
  suspendido: ['escuchando', 'error', 'reposo'],                                                // solo sale al despertarlo
  error: ['escuchando', 'pensando', 'suspendido', 'reposo'],
};

export class VoiceMachine {
  state: VoiceState = 'reposo';
  at = Date.now();
  why = 'inicio';
  /** Cambios pedidos que la tabla no permite (para el registro y las pruebas). */
  rejected = 0;
  constructor(private readonly emit: (c: StateChange) => void = () => undefined) {}

  can(next: VoiceState) { return next !== this.state && NEXT[this.state].includes(next); }

  /** Pide un cambio. Devuelve si se hizo; pedir el estado en que ya está no cuenta como rechazo. */
  to(next: VoiceState, why: string): boolean {
    if (next === this.state) return false;
    if (!NEXT[this.state].includes(next)) { this.rejected++; return false; }
    const from = this.state;
    this.state = next; this.at = Date.now(); this.why = why.slice(0, 80);
    this.emit({ state: next, from, at: this.at, why: this.why });
    return true;
  }
}
