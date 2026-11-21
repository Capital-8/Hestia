/**
 * Voo livre da câmera do render (F1.12; `UI §6.2`).
 *
 * Sem colisão, sem gravidade e sem inércia depois de soltar (a suavização é da **velocidade** em
 * ~150 ms, não do movimento). `Shift` ×3 e `Alt` ×0,3 são aplicados pelo dono da entrada; `Ctrl`
 * nunca é modificador de velocidade.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { comprimento, escalar, somar, subtrair, normalizar, vec3, ELEVACAO_MAX } from './orbit.ts';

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
export function voar(camera: SceneCamera, eixos: EixosVoo, dtSegundos: number, velocidade: number): SceneCamera {
  if (!(dtSegundos > 0) || !(velocidade > 0)) return camera;
  const base = baseDaCamera(camera);
  const bruto = somar(
    somar(escalar(base.frente, eixos.frente), escalar(base.direita, eixos.direita)),
    escalar(vec3(0, 0, 1), eixos.cima),
  );
  const tamanho = comprimento(bruto);
  if (tamanho < 1e-9) return camera;
  const delta = escalar(bruto, (velocidade * dtSegundos) / Math.max(tamanho, 1));
  return { ...camera, position: somar(camera.position, delta), target: somar(camera.target, delta) };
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

/** Multiplicador de `Shift`/`Alt` (`UI §6.2`); `Ctrl` fica de fora de propósito. */
export function multiplicadorDeVelocidade(shift: boolean, alt: boolean): number {
  if (shift) return 3;
  if (alt) return 0.3;
  return 1;
}
