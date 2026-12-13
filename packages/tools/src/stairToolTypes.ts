import type { Id, StairCurve } from '@hestia/model';
import { missingText, type DraftReport, type StairPrimitive, type StairSubmode } from './stairSketchState.ts';

/** Estado do croqui para a interface: a análise, o contador, o sub-modo e "Pegar linhas". */
export interface StairStatus extends DraftReport {
  submode: StairSubmode;
  primitive: StairPrimitive;
  /** Edita o croqui de uma escada existente (Concluir faz `updateElements`). */
  editing: boolean;
  typeId: Id | null;
  phase: 'left' | 'right';
  /** "Pegar linhas" ligado: o clique pega a linha sob o cursor em vez de desenhar. */
  picking: boolean;
}

/** O que está sob o cursor em "Pegar linhas": as curvas destacadas, o resultado já deslocado e o rótulo. */
export interface PickHit {
  sources: StairCurve[];
  result: StairCurve[] | null;
  label: string;
}

/**
 * Mensagem de Concluir (Enter nos espelhos faz o mesmo): com espelhos faltando, diz a conta e como completar. Concluir
 * não bloqueia (há croquis parciais de propósito), então o aviso tem de bater com o que foi criado.
 */
export const concluirText = (rep: DraftReport, base: 'Escada criada' | 'Croqui atualizado'): string => {
  if (!missingText(rep)) return `${base}${base === 'Escada criada' ? `: ${rep.created} espelhos` : ''}. `;
  return `${base} com ${rep.created} de ${rep.desired} espelhos: faltam ${rep.remaining} para chegar ao nível de cima. Edite o croqui para completar. `;
};
