import { create } from 'zustand';
import type { PlanoTrabalho3D } from '@hestia/tools';

/*
 * Estado leve do plano de trabalho LIVRE, sem dependência do editor (a prévia 3D e os testes o importam direto):
 *  - o último ponto do cursor sobre o plano e a direção do olhar, anotados pela prévia a cada movimento;
 *  - a captura do plano por 3 pontos (pontos já clicados, ou null fora da captura).
 */

export type V3c = [number, number, number];

export interface CursorNoPlano {
  ponto: V3c;
  direcao: V3c;
  plano: PlanoTrabalho3D;
}

let cursor: CursorNoPlano | null = null;
/** Último plano de FACE visto sob o cursor: "Fixar face" usa este, porque no caminho até o botão o mouse sai da face. */
let ultimaFace: PlanoTrabalho3D | null = null;

/** Anotado pela prévia a cada movimento do mouse no 3D com ferramenta de desenho ativa. */
export function registrarCursorNoPlano3d(ponto: readonly number[], direcao: readonly number[], plano: PlanoTrabalho3D): void {
  cursor = { ponto: [ponto[0] ?? 0, ponto[1] ?? 0, ponto[2] ?? 0], direcao: [direcao[0] ?? 0, direcao[1] ?? 0, direcao[2] ?? -1], plano };
  if (plano.modo === 'face') ultimaFace = plano;
}

export function ultimaFaceNoCursor3d(): PlanoTrabalho3D | null {
  return ultimaFace;
}

export function cursorNoPlano3d(): Readonly<CursorNoPlano> | null {
  return cursor;
}

/** Pontos já clicados na captura do plano por 3 pontos; null fora da captura. */
export const useCapturaPlano3d = create<{ pontos: V3c[] | null }>(() => ({ pontos: null }));
