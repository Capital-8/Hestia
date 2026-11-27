/**
 * Modos legados de navegação (`orbit`/`fly`, mantidos por compatibilidade na W28-C1).
 *
 * O modo livre (padrão) vive em `navegacaoLivre.ts`; aqui ficam só os quadros de voo/órbita e os
 * atalhos de seta antigos, extraídos de `input.ts` para o dono da entrada caber no limite de linhas.
 * A física é a mesma de antes: `voarInercial`/`passoInercia` e o piso de `piso.ts`.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { comprimento, subtrair, vec3, escalar } from './orbit.ts';
import { orbitarPorAngulo, panOrbita, zoomOrbita } from './orbit.ts';
import { olhar, multiplicadorDeVelocidade, velocidadeSuavizada, voarInercial } from './fly.ts';
import { passoInercia, inerciaParada, TAU_INERCIA_MS, type EstadoInercia } from './inercia.ts';
import { deslocarComPiso, type OpcoesPiso } from './piso.ts';

/** Passo de zoom das teclas `+`/`-` na órbita legada (px de roda equivalentes). */
export const PASSO_ZOOM = 140;
const PASSO_PAN_PX = 28;
const PASSO_OLHAR = 0.035;
const INERCIA_PARADA = 1e-4;

export interface OpcoesQuadroLegado extends OpcoesPiso {
  tauMs?: number;
}

export interface ResultadoVooLegado {
  camera: SceneCamera;
  estado: Vec3;
  velocidadeAtual: number;
  continua: boolean;
}

/** Um quadro do voo antigo: eixos locais, velocidade suavizada e inércia ao soltar. */
export function quadroVooLegado(
  camera: SceneCamera,
  estado: Vec3,
  teclas: ReadonlySet<string>,
  dtMs: number,
  velocidadeBase: number,
  velocidadeAtual: number,
  modificadores: { shift: boolean; alt: boolean; ctrl: boolean },
  opcoes: OpcoesQuadroLegado = {},
): ResultadoVooLegado {
  const eixos = {
    frente: (teclas.has('w') ? 1 : 0) - (teclas.has('s') ? 1 : 0),
    direita: (teclas.has('d') ? 1 : 0) - (teclas.has('a') ? 1 : 0),
    cima: (teclas.has('e') ? 1 : 0) - (teclas.has('q') ? 1 : 0),
  };
  const pressionado = eixos.frente !== 0 || eixos.direita !== 0 || eixos.cima !== 0;
  if (!pressionado && comprimento(estado) < INERCIA_PARADA) {
    return { camera, estado: vec3(), velocidadeAtual: 0, continua: false };
  }
  const alvo = velocidadeBase * multiplicadorDeVelocidade(modificadores.shift, modificadores.alt, modificadores.ctrl);
  const suavizada = pressionado ? velocidadeSuavizada(velocidadeAtual || alvo, alvo, dtMs) : velocidadeAtual;
  const resultado = voarInercial(
    camera,
    { velocidade: estado, deslocamento: vec3() },
    eixos,
    dtMs / 1000,
    suavizada,
    { ...opcoes, tauMs: opcoes.tauMs ?? TAU_INERCIA_MS },
  );
  return {
    camera: resultado.camera,
    estado: resultado.estado.velocidade,
    velocidadeAtual: comprimento(resultado.estado.velocidade),
    continua: true,
  };
}

export interface ResultadoOrbitaLegado {
  camera: SceneCamera;
  estado: EstadoInercia;
  continua: boolean;
}

/** Um quadro da órbita antiga: a inércia do arrasto continua girando e para. */
export function quadroOrbitaLegado(
  camera: SceneCamera,
  estado: EstadoInercia,
  dtMs: number,
  opcoes: OpcoesQuadroLegado = {},
): ResultadoOrbitaLegado {
  if (comprimento(estado.velocidade) < INERCIA_PARADA) {
    return { camera, estado: inerciaParada(), continua: false };
  }
  const passo = passoInercia(estado, vec3(), dtMs / 1000, opcoes.tauMs ?? TAU_INERCIA_MS);
  if (comprimento(passo.deslocamento) < 1e-12) return { camera, estado: passo, continua: false };
  const girada = orbitarPorAngulo(camera, passo.deslocamento.x, passo.deslocamento.y);
  const { camera: movida } = deslocarComPiso(camera, subtrair(girada.position, camera.position), {
    ...opcoes,
    moverAlvo: false,
  });
  return { camera: { ...girada, position: movida.position }, estado: passo, continua: true };
}

/** Setas da órbita antiga: pan no plano da tela. */
export function panPorTeclaLegado(
  camera: SceneCamera,
  tecla: string,
  alturaPx: number,
  opcoes: OpcoesPiso = {},
): SceneCamera {
  const dx = tecla === 'arrowleft' ? PASSO_PAN_PX : tecla === 'arrowright' ? -PASSO_PAN_PX : 0;
  const dy = tecla === 'arrowup' ? PASSO_PAN_PX : tecla === 'arrowdown' ? -PASSO_PAN_PX : 0;
  return panOrbita(camera, dx, dy, alturaPx, opcoes);
}

/** Setas do voo antigo: olhar em passos fixos. */
export function olharPorTeclaLegado(camera: SceneCamera, tecla: string): SceneCamera {
  const dyaw = tecla === 'arrowleft' ? -PASSO_OLHAR : tecla === 'arrowright' ? PASSO_OLHAR : 0;
  const dpitch = tecla === 'arrowup' ? PASSO_OLHAR : tecla === 'arrowdown' ? -PASSO_OLHAR : 0;
  return olhar(camera, dyaw, dpitch);
}

/**
 * Tecla de navegação dos modos legados já aplicada à câmera (`null` quando a tecla não move).
 * No voo as setas olham; na órbita as setas dão pan e `+`/`-` dão zoom.
 */
export function teclaLegada(
  modo: 'fly' | 'orbit',
  camera: SceneCamera,
  tecla: string,
  alturaPx: number,
  opcoes: OpcoesPiso = {},
): SceneCamera | null {
  const seta = tecla === 'arrowleft' || tecla === 'arrowright' || tecla === 'arrowup' || tecla === 'arrowdown';
  if (modo === 'fly' && seta) return olharPorTeclaLegado(camera, tecla);
  if (modo === 'orbit' && seta) return panPorTeclaLegado(camera, tecla, alturaPx, opcoes);
  if (modo === 'orbit' && (tecla === '+' || tecla === '=')) return zoomOrbita(camera, -PASSO_ZOOM);
  if (modo === 'orbit' && (tecla === '-' || tecla === '_')) return zoomOrbita(camera, PASSO_ZOOM);
  return null;
}

/** Impulso angular do arrasto da órbita (`rad/s`), reutilizado pelo `input.ts`. */
export function impulsoOrbita(dAzimute: number, dElevacao: number, intervaloMs: number): EstadoInercia {
  return {
    velocidade: escalar(vec3(dAzimute, dElevacao, 0), 1000 / intervaloMs),
    deslocamento: vec3(),
  };
}
