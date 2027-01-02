import { create } from 'zustand';
import {
  eixosDoPlanoLivre,
  encaixarNaGradeDoPlano,
  normalizar3,
  planoEmPe,
  pontoNoPlanoSemSalto,
  type ApoioPlano,
  type V3l,
} from '@hestia/tools';

/*
 * Plano de trabalho do criador de móveis (proposta/plano-trabalho-3d). O mesmo plano livre do 3D do projeto (`planoLivre3d.ts`),
 * no quadro da família (metros, Z para cima): o arrasto livre do editor de malha (vértices e arestas) anda NESTE plano em vez de
 * andar no plano da tela, que muda a cada giro da câmera e faz o ponto fugir para a profundidade.
 *
 *  - vista:  como antes, o plano da tela (padrão, nada muda para quem não escolher);
 *  - chao:   horizontal (XY), passando pela seleção;
 *  - frente: vertical XZ (a frente do móvel), passando pela seleção;
 *  - lado:   vertical YZ, passando pela seleção;
 *  - emPe:   vertical de frente para a câmera (encaixa em frente ou lado quando perto), passando pela seleção;
 *  - face:   paralelo à face que estava selecionada ao fixar (desliza "sobre" uma face inclinada).
 */

export type ModoPlanoCriador = 'vista' | 'chao' | 'frente' | 'lado' | 'emPe' | 'face';

interface EstadoPlanoCriador {
  modo: ModoPlanoCriador;
  /** Normal da face fixada (modo 'face'). */
  normalFace: V3l | null;
}

export const usePlanoCriador = create<EstadoPlanoCriador>(() => ({ modo: 'vista', normalFace: null }));

export function definirModoPlanoCriador(modo: ModoPlanoCriador): void {
  usePlanoCriador.setState({ modo });
}

/** Fixa o plano paralelo à face selecionada (normal já no quadro da família). */
export function fixarFacePlanoCriador(normal: readonly number[]): void {
  usePlanoCriador.setState({ modo: 'face', normalFace: normalizar3(normal) });
}

/**
 * O plano de trabalho que passa por `centro` no modo escolhido; `null` no modo 'vista' (o chamador segue no plano da tela) ou no
 * modo 'face' sem face fixada. `direcaoOlhar` é a direção da câmera (para o modo em pé).
 */
export function planoDoCriador(modo: ModoPlanoCriador, centro: readonly number[], direcaoOlhar: readonly number[], normalFace: readonly number[] | null): ApoioPlano | null {
  const ponto: V3l = [centro[0] ?? 0, centro[1] ?? 0, centro[2] ?? 0];
  switch (modo) {
    case 'chao':
      return { ponto, normal: [0, 0, 1] };
    case 'frente':
      return { ponto, normal: [0, 1, 0] };
    case 'lado':
      return { ponto, normal: [1, 0, 0] };
    case 'emPe':
      return planoEmPe(ponto, direcaoOlhar);
    case 'face':
      return normalFace ? { ponto, normal: normalizar3(normalFace) } : null;
    default:
      return null;
  }
}

/**
 * Ponto do raio no plano do criador, sem salto de raspão e encaixado no passo (m) a partir de `origemGrade` (o ponto em que o
 * arrasto começou): o deslocamento fica em múltiplos do passo, dentro do plano, mesmo num plano inclinado.
 */
export function pontoNoPlanoDoCriador(raio: { origem: readonly [number, number, number]; direcao: readonly [number, number, number] }, plano: ApoioPlano, origemGrade: readonly number[], passo: number): V3l {
  const p = pontoNoPlanoSemSalto(raio, plano).ponto;
  return encaixarNaGradeDoPlano({ ponto: origemGrade, normal: plano.normal }, p, passo);
}

/** O que o visualizador desenha: ponto, eixos (u, v) e tamanho do quadrado do plano. */
export function desenhoDoPlanoCriador(plano: ApoioPlano, meioLado: number, passoGrade: number): { ponto: [number, number, number]; u: V3l; v: V3l; meioLado: number; passoGrade: number } {
  const { u, v } = eixosDoPlanoLivre(plano.normal);
  return { ponto: [plano.ponto[0] ?? 0, plano.ponto[1] ?? 0, plano.ponto[2] ?? 0], u, v, meioLado, passoGrade };
}
