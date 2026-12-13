import type { MenuEntry } from '../../editor/contextMenu.ts';

/*
 * Menu do botão direito numa peça do editor de famílias. Usa os MESMOS comandos de ocultação do projeto (Hide in View):
 * Ocultar (HH), Ocultar outras/isolar (HI) e Mostrar tudo (HR). As ações são só de visualização do editor.
 */

export interface RotulosMenuPeca {
  ocultar: string;
  ocultarDica: string;
  ocultarOutras: string;
  ocultarOutrasDica: string;
  mostrarTudo: string;
  mostrarTudoDica: string;
  nadaOculto: string;
}

export type AcaoMenuPeca = 'ocultarPeca' | 'ocultarOutrasPecas' | 'mostrarTodasPecas';

/** Entradas do menu da peça; "Mostrar tudo" fica esmaecido quando nada está oculto. */
export function menuDaPeca(rotulos: RotulosMenuPeca, haOcultas: boolean): MenuEntry[] {
  return [
    { id: 'ocultarPeca', label: rotulos.ocultar, shortcut: 'HH', hint: rotulos.ocultarDica },
    { id: 'ocultarOutrasPecas', label: rotulos.ocultarOutras, shortcut: 'HI', hint: rotulos.ocultarOutrasDica },
    {
      id: 'mostrarTodasPecas',
      label: rotulos.mostrarTudo,
      shortcut: 'HR',
      separatorBefore: true,
      disabled: !haOcultas,
      hint: haOcultas ? rotulos.mostrarTudoDica : rotulos.nadaOculto,
    },
  ];
}
