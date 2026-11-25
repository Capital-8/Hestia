/**
 * Voo livre da câmera do render (F1.12/F2.9; `UI §6.2`).
 *
 * Sem gravidade e sem colisão com paredes; o piso é o único plano (`piso.ts`). A velocidade é
 * suavizada em ~150 ms enquanto a tecla está pressionada; ao soltar, a inércia (`inercia.ts`,
 * τ = 120 ms) desliza e para. `Shift` ×4 e `Ctrl` ×0,25 são os multiplicadores da navegação livre
 * (W28-C1); `Alt` ×0,3 fica para as fases antigas.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { comprimento, escalar, somar, subtrair, normalizar, vec3, ELEVACAO_MAX } from './orbit.ts';
import { passoInercia, TAU_INERCIA_MS, type EstadoInercia } from './inercia.ts';
import { deslocarComPiso, type OpcoesPiso } from './piso.ts';

export const VELOCIDADE_PADRAO = 3;
export const VELOCIDADE_MIN = 0.1;
export const VELOCIDADE_MAX = 100;
export const SUAVIZACAO_MS = 150;

export interface BaseCamera {
  frente: Vec3;
  direita: Vec3;
  cima: Vec3;
}

/** Eixos da câmera; `up` do contrato é Z para cima, com fallback se a pose degenerar. */
export function baseDaCamera(camera: SceneCamera): BaseCamera {
  const frente = normalizar(subtrair(camera.target, camera.position), vec3(1, 0, 0));
  const direita = normalizar(
    {
      x: frente.y * camera.up.z - frente.z * camera.up.y,
      y: frente.z * camera.up.x - frente.x * camera.up.z,
      z: frente.x * camera.up.y - frente.y * camera.up.x,
    },
    vec3(0, 1, 0),
  );
  const cima = {
    x: direita.y * frente.z - direita.z * frente.y,
    y: direita.z * frente.x - direita.x * frente.z,
    z: direita.x * frente.y - direita.y * frente.x,
  };
  return { frente, direita, cima: normalizar(cima, vec3(0, 0, 1)) };
}

export interface EixosVoo {
  /** `W`/`S`: +1 frente, −1 trás. */
  frente: number;
  /** `A`/`D`: +1 direita, −1 esquerda. */
  direita: number;
  /** `Q`/`E`: +1 sobe, −1 desce (mundo). */
  cima: number;
}

/** Move a câmera no eixo local e vertical do mundo; a orientação fica. */
export function voar(
  camera: SceneCamera,
  eixos: EixosVoo,
  dtSegundos: number,
  velocidade: number,
  opcoes: OpcoesPiso = {},
): SceneCamera {
  if (!(dtSegundos > 0) || !(velocidade > 0)) return camera;
  const base = baseDaCamera(camera);
  const bruto = somar(
    somar(escalar(base.frente, eixos.frente), escalar(base.direita, eixos.direita)),
    escalar(vec3(0, 0, 1), eixos.cima),
  );
  const tamanho = comprimento(bruto);
  if (tamanho < 1e-9) return camera;
  const delta = escalar(bruto, (velocidade * dtSegundos) / Math.max(tamanho, 1));
  return deslocarComPiso(camera, delta, opcoes).camera;
}

export interface OpcoesVooInercial extends OpcoesPiso {
  /** τ da inércia ao soltar (ms); `0` desliga. */
  tauMs?: number;
}

export interface ResultadoVooInercial {
  camera: SceneCamera;
  estado: EstadoInercia;
}

/**
 * Um quadro do voo com inércia. Com eixo pressionado a velocidade vira `direção × velocidade`;
 * sem eixo o estado desliza pelo integrador até parar. O piso corta o componente vertical do
 * deslocamento e da velocidade (a câmera desliza no plano em vez de atravessá-lo).
 */
export function voarInercial(
  camera: SceneCamera,
  estado: EstadoInercia,
  eixos: EixosVoo,
  dtSegundos: number,
  velocidade: number,
  opcoes: OpcoesVooInercial = {},
): ResultadoVooInercial {
  if (!(dtSegundos > 0)) return { camera, estado };
  const base = baseDaCamera(camera);
  const bruto = somar(
    somar(escalar(base.frente, eixos.frente), escalar(base.direita, eixos.direita)),
    escalar(vec3(0, 0, 1), eixos.cima),
  );
  const tamanho = comprimento(bruto);
  let passo: EstadoInercia;
  if (tamanho >= 1e-9 && velocidade > 0) {
    const velocidadeAtual = escalar(bruto, velocidade / Math.max(tamanho, 1));
    passo = { velocidade: velocidadeAtual, deslocamento: escalar(velocidadeAtual, dtSegundos) };
  } else {
    passo = passoInercia(estado, vec3(), dtSegundos, opcoes.tauMs ?? TAU_INERCIA_MS);
  }
  if (comprimento(passo.deslocamento) < 1e-12) return { camera, estado: passo };
  const { camera: movida, bloqueado } = deslocarComPiso(camera, passo.deslocamento, opcoes);
  const velocidadeFinal = bloqueado && passo.velocidade.z < 0 ? { ...passo.velocidade, z: 0 } : passo.velocidade;
  return { camera: movida, estado: { velocidade: velocidadeFinal, deslocamento: passo.deslocamento } };
}

/** Olhar por teclado/mouse (radianos). Mantém a distância da pose e limita a elevação. */
export function olhar(camera: SceneCamera, dyaw: number, dpitch: number): SceneCamera {
  const bruto = subtrair(camera.target, camera.position);
  const distancia = Math.max(comprimento(bruto), camera.near * 2);
  const direcao = normalizar(bruto, vec3(1, 0, 0));
  const azimute = Math.atan2(direcao.y, direcao.x) + dyaw;
  const elevacao = Math.max(-ELEVACAO_MAX, Math.min(ELEVACAO_MAX, Math.asin(Math.max(-1, Math.min(1, direcao.z))) + dpitch));
  const cos = Math.cos(elevacao);
  const nova = vec3(Math.cos(azimute) * cos, Math.sin(azimute) * cos, Math.sin(elevacao));
  return { ...camera, target: somar(camera.position, escalar(nova, distancia)) };
}

/** Suavização exponencial da velocidade (τ ≈ 150 ms), sem inércia ao soltar. */
export function velocidadeSuavizada(atual: number, alvo: number, dtMs: number, tauMs = SUAVIZACAO_MS): number {
  if (!(dtMs > 0)) return atual;
  const fator = 1 - Math.exp(-dtMs / Math.max(tauMs, 1));
  return atual + (alvo - atual) * fator;
}

/** Roda ajusta a velocidade base (mostrada no HUD); escala multiplicativa e limitada. */
export function ajustarVelocidadeRoda(atual: number, deltaY: number): number {
  const proxima = atual * Math.exp(-deltaY * 0.0012);
  return Math.max(VELOCIDADE_MIN, Math.min(VELOCIDADE_MAX, proxima));
}

/**
 * Multiplicador de `Shift`/`Ctrl` da navegação livre (W28-C1: ×4 e ×0,25). `Alt` ×0,3 continua
 * valendo para as fases antigas; `Ctrl` tem prioridade para o modo lento.
 */
export function multiplicadorDeVelocidade(shift: boolean, alt: boolean, ctrl = false): number {
  if (ctrl) return 0.25;
  if (shift) return 4;
  if (alt) return 0.3;
  return 1;
}
