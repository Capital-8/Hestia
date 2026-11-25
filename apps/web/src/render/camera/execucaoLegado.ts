/**
 * Execução dos modos legados (`orbit`/`fly`) da entrada da câmera (W28-C1/W28-C3b).
 *
 * A navegação livre é a padrão; estes dois modos continuam aceitos por compatibilidade e vivem aqui
 * para o dono do roteamento (`input.ts`) caber no limite de linhas. O estado (velocidade suavizada e
 * inércias) é encapsulado — `input.ts` só entrega a câmera, as teclas e os modificadores.
 */

import type { SceneCamera } from '@hestia/plugin-api';
import { inerciaParada, type EstadoInercia } from './inercia.ts';
import { vec3 } from './orbit.ts';
import { quadroOrbitaLegado, quadroVooLegado } from './legado.ts';
import type { OpcoesPiso } from './piso.ts';

export interface ContextoLegado {
  camera(): SceneCamera;
  aoCamera(camera: SceneCamera): void;
  teclas(): ReadonlySet<string>;
  modificadores(): { shift: boolean; alt: boolean; ctrl: boolean };
  velocidade(): number;
  piso: OpcoesPiso;
  tauMs: number;
}

export class ExecucaoLegado {
  private velocidadeAtual = 0;
  private inerciaVoo = vec3();
  private inerciaOrbita: EstadoInercia = inerciaParada();

  reiniciar(): void {
    this.velocidadeAtual = 0;
    this.inerciaVoo = vec3();
    this.inerciaOrbita = inerciaParada();
  }

  /** Zera só a inércia angular da órbita (novo arrasto começa limpo). */
  reiniciarOrbita(): void {
    this.inerciaOrbita = inerciaParada();
  }

  /** Impulso angular medido no arrasto da órbita (`rad/s`). */
  definirInerciaOrbita(estado: EstadoInercia): void {
    this.inerciaOrbita = estado;
  }

  voo(ctx: ContextoLegado, dtMs: number): boolean {
    const camera = ctx.camera();
    const resultado = quadroVooLegado(
      camera,
      this.inerciaVoo,
      ctx.teclas(),
      dtMs,
      ctx.velocidade(),
      this.velocidadeAtual,
      ctx.modificadores(),
      { ...ctx.piso, tauMs: ctx.tauMs },
    );
    this.inerciaVoo = resultado.estado;
    this.velocidadeAtual = resultado.velocidadeAtual;
    if (resultado.camera !== camera) ctx.aoCamera(resultado.camera);
    return resultado.continua;
  }

  orbita(ctx: ContextoLegado, dtMs: number): boolean {
    const camera = ctx.camera();
    const resultado = quadroOrbitaLegado(camera, this.inerciaOrbita, dtMs, {
      ...ctx.piso,
      tauMs: ctx.tauMs,
    });
    this.inerciaOrbita = resultado.estado;
    if (resultado.camera !== camera) ctx.aoCamera(resultado.camera);
    return resultado.continua;
  }
}
