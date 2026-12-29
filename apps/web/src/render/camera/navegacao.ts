/**
 * Navegação livre estilo Enscape da view Render (W28-C1; extras da W28-C3b).
 *
 * A tabela `NAVEGACAO_ENSCAPE` é a **única** fonte dos gestos: botões do rato, teclas, sentidos e
 * números (sensibilidade, fração da roda, multiplicadores). Trocar um gesto é trocar uma linha
 * desta tabela; `input.ts`, `navegacaoLivre.ts` e o cartão de dicas (`ui/render/dicas`) leem dela.
 * Desde a W28-C3b ela também descreve o duplo clique ("ir ao ponto") e as vistas salvas (`Ctrl+1…9`
 * grava, `1…9` volta).
 *
 * Convenções: mundo Z-up, metros, radianos; a câmera é a `SceneCamera` da sessão. As funções aqui
 * são puras (sem DOM e sem React) e o piso só é aplicado pelo chamador (`piso.ts`).
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import {
  comprimento,
  escalar,
  normalizar,
  produtoVetorial,
  somar,
  subtrair,
  vec3,
  ELEVACAO_MAX,
  SENSIBILIDADE_ORBITA,
} from './orbit.ts';
import { deslocarComPiso, elevarAoPiso, type OpcoesPiso } from './piso.ts';

/** Gestos da navegação livre (os mesmos nomes aparecem no cartão de dicas). */
export type GestoLivre =
  | 'olhar'
  | 'orbitar'
  | 'pan'
  | 'roda'
  | 'andar'
  | 'caminhada'
  | 'setas'
  | 'q/e'
  | 'velocidade'
  | 'enquadrar'
  | 'home'
  | 'ponto'
  | 'vista-salvar'
  | 'vista-ir'
  | 'escapar';

/** Linha da tabela de gestos. Só os campos do gesto são preenchidos. */
export interface RegraNavegacao {
  readonly id: GestoLivre;
  /** Botão do ponteiro (`0` esquerdo, `1` meio, `2` direito). */
  readonly botao?: 0 | 1 | 2;
  /** Teclas/mostruário do cartão de dicas (físicas, maiúsculas). */
  readonly teclas?: readonly string[];
  /** rad/px do arrasto de olhar/orbitar. */
  readonly sensibilidadePx?: number;
  /** Fração da distância do ponto sob o mouse por unidade de `deltaY` da roda. */
  readonly fracaoRoda?: number;
  /** Folga (m) em que a roda para diante do ponto sob o mouse; o passo seguinte atravessa. */
  readonly margemRoda?: number;
  /** Distância (m) usada quando o raio não acerta a cena. */
  readonly distanciaSemAcerto?: number;
  /** rad/s das setas de virar. */
  readonly giroRadPorSegundo?: number;
  /** Multiplicador de velocidade ao segurar Shift. */
  readonly fatorRapido?: number;
  /** Multiplicador de velocidade ao segurar Ctrl. */
  readonly fatorLento?: number;
  /** Chave i18n da linha do cartão de dicas. */
  readonly descricao: string;
}

/**
 * Tabela canônica dos gestos (W28-C1). Ordem = ordem de leitura do cartão de dicas.
 * - esquerdo: olhar em volta no lugar (pitch ±89°);
 * - direito: orbitar em torno do ponto sob o mouse no início do arrasto;
 * - meio: deslocar no plano da tela, proporcional à distância do ponto;
 * - roda: andar na direção do mouse, sem atravessar o ponto;
 * - W/A/S/D e setas: andar/virar sempre; Espaço: alterna voo e caminhada (W28-C2); Q/E: descer/subir
 *   no voo (na caminhada o eixo vertical é da gravidade); Shift ×4 e Ctrl ×0,25.
 */
export const NAVEGACAO_ENSCAPE: readonly RegraNavegacao[] = [
  { id: 'olhar', botao: 0, sensibilidadePx: 0.003, descricao: 'rv_dicas_nav_olhar_livre' },
  {
    id: 'orbitar',
    botao: 2,
    sensibilidadePx: SENSIBILIDADE_ORBITA,
    distanciaSemAcerto: 10,
    descricao: 'rv_dicas_nav_orbitar_livre',
  },
  { id: 'pan', botao: 1, descricao: 'rv_dicas_nav_pan_livre' },
  {
    id: 'roda',
    fracaoRoda: 0.0012,
    margemRoda: 0.25,
    distanciaSemAcerto: 10,
    descricao: 'rv_dicas_nav_roda_livre',
  },
  { id: 'andar', teclas: ['W', 'A', 'S', 'D'], descricao: 'rv_dicas_nav_andar_livre' },
  {
    id: 'caminhada',
    teclas: ['Espaço'],
    descricao: 'rv_dicas_nav_caminhada',
  },
  { id: 'setas', teclas: ['←', '↑', '↓', '→'], giroRadPorSegundo: 1.6, descricao: 'rv_dicas_nav_setas_livre' },
  { id: 'q/e', teclas: ['Q', 'E'], descricao: 'rv_dicas_nav_qe_livre' },
  {
    id: 'velocidade',
    teclas: ['Shift', 'Ctrl'],
    fatorRapido: 4,
    fatorLento: 0.25,
    descricao: 'rv_dicas_nav_velocidade_livre',
  },
  { id: 'enquadrar', teclas: ['F'], descricao: 'rv_dicas_nav_enquadrar' },
  { id: 'home', teclas: ['Home'], descricao: 'rv_dicas_nav_home' },
  { id: 'ponto', teclas: [], botao: 0, descricao: 'rv_dicas_nav_ponto' },
  { id: 'vista-salvar', teclas: ['Ctrl', '1…9'], descricao: 'rv_dicas_nav_vista_salvar' },
  { id: 'vista-ir', teclas: ['1…9'], descricao: 'rv_dicas_nav_vista_ir' },
  { id: 'escapar', teclas: ['Esc'], descricao: 'rv_dicas_nav_escapar_livre' },
];

const porId = (id: GestoLivre): RegraNavegacao => {
  const regra = NAVEGACAO_ENSCAPE.find((linha) => linha.id === id);
  if (!regra) throw new Error(`gesto de navegação ausente: ${id}`);
  return regra;
};

export const OLHAR = porId('olhar');
export const ORBITAR = porId('orbitar');
export const PAN = porId('pan');
export const RODA = porId('roda');
export const SETAS = porId('setas');
export const VELOCIDADE = porId('velocidade');

/** Distância do pivô quando o raio não acerta a cena (ficha W28-C1: 10 m à frente). */
export const PIVO_SEM_ACERTO_M = ORBITAR.distanciaSemAcerto ?? 10;

/** Giro das setas em rad/s (1,6 rad/s ≈ 92°/s). */
export const GIRO_SETAS_RAD_S = SETAS.giroRadPorSegundo ?? 1.6;

/** Multiplicadores literais da tabela (Shift ×4, Ctrl ×0,25). */
export const FATOR_RAPIDO = VELOCIDADE.fatorRapido ?? 4;
export const FATOR_LENTO = VELOCIDADE.fatorLento ?? 0.25;

/**
 * Órbita em torno de um pivô arbitrário (ponto sob o mouse). Preserva a distância ao pivô e põe o
 * `target` nele; a elevação fica em ±89° e a pose nunca desce abaixo do piso.
 */
export function orbitarEmTornoDeAngulo(
  camera: SceneCamera,
  pivo: Vec3,
  dAzimute: number,
  dElevacao: number,
  opcoes: OpcoesPiso = {},
): SceneCamera {
  const bruto = subtrair(camera.position, pivo);
  const distancia = comprimento(bruto);
  if (!(distancia > 1e-6)) return camera;
  const direcao = normalizar(bruto);
  const azimute = Math.atan2(direcao.y, direcao.x) + dAzimute;
  const elevacaoAtual = Math.asin(Math.max(-1, Math.min(1, direcao.z)));
  const elevacao = Math.max(-ELEVACAO_MAX, Math.min(ELEVACAO_MAX, elevacaoAtual + dElevacao));
  const cos = Math.cos(elevacao);
  const nova = vec3(Math.cos(azimute) * cos, Math.sin(azimute) * cos, Math.sin(elevacao));
  const girada: SceneCamera = {
    ...camera,
    position: somar(pivo, escalar(nova, distancia)),
    target: { ...pivo },
    up: vec3(0, 0, 1),
  };
  return elevarAoPiso(girada, { ...opcoes, moverAlvo: false });
}

/** Arrasto de órbita em pixels, no sentido de `orbitar` (arrastar para a direita gira o pivô). */
export function orbitarNoPonto(
  camera: SceneCamera,
  pivo: Vec3,
  dxPx: number,
  dyPx: number,
  opcoes: OpcoesPiso & { sensibilidade?: number } = {},
): SceneCamera {
  const sensibilidade = opcoes.sensibilidade ?? ORBITAR.sensibilidadePx ?? SENSIBILIDADE_ORBITA;
  return orbitarEmTornoDeAngulo(camera, pivo, -dxPx * sensibilidade, dyPx * sensibilidade, opcoes);
}

/**
 * Pan no plano da tela com metros por pixel derivados da **distância do ponto sob o mouse**.
 * Arrastar para a direita move a cena para a direita (câmera para a esquerda), como `panOrbita`.
 */
export function panNaTela(
  camera: SceneCamera,
  dxPx: number,
  dyPx: number,
  distancia: number,
  alturaPx: number,
  opcoes: OpcoesPiso = {},
): SceneCamera {
  if (!(alturaPx > 0) || !Number.isFinite(distancia)) return camera;
  const distanciaEfetiva = Math.max(distancia, camera.near * 2, 0.05);
  const metrosPorPx = (2 * distanciaEfetiva * Math.tan(camera.fovY / 2)) / alturaPx;
  const frente = normalizar(subtrair(camera.target, camera.position), vec3(1, 0, 0));
  const direita = normalizar(produtoVetorial(frente, camera.up), vec3(1, 0, 0));
  const cima = normalizar(produtoVetorial(direita, frente), vec3(0, 0, 1));
  const deslocamento = somar(escalar(direita, -dxPx * metrosPorPx), escalar(cima, dyPx * metrosPorPx));
  return deslocarComPiso(camera, deslocamento, opcoes).camera;
}

/** Passo mínimo da roda (m por unidade de `deltaY`): 15 cm por clique, para não morrer perto da parede. */
const PASSO_MINIMO_RODA = 0.0015;
/** Onde a câmera para depois de atravessar (m além da face): passa da espessura de uma parede comum. */
const ALEM_DA_FACE = 0.35;

/**
 * Passo da roda em metros, positivo na direção do ponto sob o mouse. `deltaY` negativo (roda para cima)
 * aproxima. O passo é proporcional à distância, com um mínimo. O avanço para na margem e só o passo
 * dado a partir dela atravessa a superfície; recuar nunca é bloqueado.
 */
export function passoRoda(
  distancia: number,
  deltaY: number,
  regra: RegraNavegacao = RODA,
): number {
  if (!(distancia > 0) || !Number.isFinite(deltaY) || deltaY === 0) return 0;
  const fracao = regra.fracaoRoda ?? 0.0012;
  const margem = regra.margemRoda ?? 0.25;
  const bruto = -deltaY * Math.max(fracao * distancia, PASSO_MINIMO_RODA);
  if (deltaY > 0) return Math.max(-Math.max(distancia, 1), bruto);
  if (distancia <= margem + 1e-6) return distancia + ALEM_DA_FACE;
  return Math.min(distancia - margem, bruto);
}

/** `true` para um slot de vista 1–9 (Ctrl+1…9 grava, 1…9 volta). */
export function slotDeTecla(tecla: string): number | null {
  if (tecla.length !== 1 || tecla < '1' || tecla > '9') return null;
  return Number(tecla);
}
