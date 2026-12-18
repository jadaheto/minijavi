import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { assertNoKeys } from './guard';
import { DeskGateway } from './gateway.client';
import { Gecko } from './gecko.client';

/**
 * Modo cripto (PumpGrok). Fase 1: base. Solo dueño, solo lectura, nunca firma ni envía transacciones.
 * Si CRIPTO_ENABLED está encendido y hay variables con nombre de llave, el servidor no arranca (guard.ts).
 */
@Injectable()
export class CriptoService {
  private readonly log = new Logger('Cripto');
  readonly gateway: DeskGateway;
  readonly gecko: Gecko;
  constructor(private readonly cfg: ConfigService) {
    assertNoKeys(cfg.cripto);
    this.gateway = new DeskGateway(cfg.deskGatewayUrl, cfg.deskGatewayTokens);
    this.gecko = new Gecko(cfg.geckoMinute);
    if (cfg.cripto) this.log.log(`modo cripto encendido; gateway ${this.gateway.configured ? `con ${Object.keys(cfg.deskGatewayTokens).join(', ')}` : 'SIN configurar (solo GeckoTerminal)'}`);
  }
  get enabled() { return this.cfg.cripto; }

  /** Estado para el panel: ¿responde el gateway y qué herramientas de lectura ofrece? */
  async status() {
    if (!this.enabled) return { enabled: false };
    const health = this.gateway.configured ? await this.gateway.health() : false;
    const tools = health ? (await this.gateway.list()).map((t) => `${t.seat}/${t.name}`) : [];
    return { enabled: true, gateway: { configured: this.gateway.configured, health, tools } };
  }
}
