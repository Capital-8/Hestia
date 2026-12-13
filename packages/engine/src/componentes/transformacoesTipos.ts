import type { EixoGeometrico } from '@hestia/model';

/*
 * Deformadores, matriz e espelho já RESOLVIDOS (0.2.9, etapa B). Fronteira com o motor geométrico: só números, em metros e
 * radianos. A peça/corpo carrega a pilha pronta e uma `TransformacaoResolvida` quando é cópia de matriz ou espelho.
 */

export interface DeformadorCurvarResolvido {
  tipo: 'curvar';
  eixo: EixoGeometrico;
  para: EixoGeometrico;
  /** Ângulo total em RADIANOS. */
  angulo: number;
}

export interface DeformadorAfunilarResolvido {
  tipo: 'afunilar';
  eixo: EixoGeometrico;
  escala: number;
}

export interface DeformadorTorcerResolvido {
  tipo: 'torcer';
  eixo: EixoGeometrico;
  /** Ângulo total em RADIANOS. */
  angulo: number;
}

export interface DeformadorInflarResolvido {
  tipo: 'inflar';
  /** Deslocamento ao longo da normal, em metros. */
  distancia: number;
}

export interface DeformadorGradeResolvido {
  tipo: 'grade';
  divisoes: [number, number, number];
  /** Deslocamentos (m), três por ponto de controle, na ordem x mais rápido. */
  pontos: number[];
}

export type DeformadorResolvido =
  | DeformadorCurvarResolvido
  | DeformadorAfunilarResolvido
  | DeformadorTorcerResolvido
  | DeformadorInflarResolvido
  | DeformadorGradeResolvido;

/**
 * Matriz afim 3×4 em ordem de linha: `[m00, m01, m02, tx, m10, m11, m12, ty, m20, m21, m22, tz]` (posições em metros).
 * `espelha` avisa que o determinante é negativo: o construtor de malha inverte a ordem dos triângulos para a normal
 * continuar saindo para fora.
 */
export interface TransformacaoResolvida {
  matriz: number[];
  espelha: boolean;
}
