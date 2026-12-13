import type { MenuEntry } from '../../editor/contextMenu.ts';

/*
 * Ações do criador no menu do botão direito da peça (0.2.9): trocar a peça por outra da biblioteca e salvar o móvel
 * inteiro como variação na biblioteca do usuário. O menu de ocultar/isolar continua em `familiaMenuPeca.ts`.
 */

export interface RotulosMenuCriador {
  trocar: string;
  trocarDica: string;
  variacao: string;
  variacaoDica: string;
}

export type AcaoMenuCriador = 'trocarPeca' | 'salvarVariacao';

/** Entradas novas do menu, depois de Ocultar/Mostrar tudo; "Trocar peça" só vale com uma peça selecionada. */
export function menuDaPecaCriador(rotulos: RotulosMenuCriador, temPeca: boolean): MenuEntry[] {
  return [
    { id: 'trocarPeca', label: rotulos.trocar, separatorBefore: true, disabled: !temPeca, hint: rotulos.trocarDica },
    { id: 'salvarVariacao', label: rotulos.variacao, hint: rotulos.variacaoDica },
  ];
}
