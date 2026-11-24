import { familiaDaBiblioteca, ILUMINACAO, type Familia, type Project, type ProjectStore } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { iniciarInsercaoBloco } from '../viewport/inserirBloco.ts';

/*
 * Ferramenta **Luminária** (`Sistemas ▸ Elétrico ▸ Luminária`, ficha L4 · `LUMINARIA §1` e §4).
 *
 * A colocação é a MESMA da Biblioteca: `iniciarInsercaoBloco` põe a família em inserção ao vivo (prévia com encaixe em
 * parede e vizinhos, R gira 90°, Alt solta o encaixe, Esc cancela) e `confirmarInsercaoBloco` grava a instância com
 * `carregarNoProjeto`. Nada novo de geometria: a ferramenta só escolhe a família e entra por esse caminho.
 *
 * Família: a escolhida na barra de opções, quando é da categoria Iluminação; senão a primeira da categoria na ordem de
 * `LUMINARIA §4` (spot de embutir).
 */

/** Categoria da Biblioteca cujas famílias a ferramenta coloca (`CategoriaFamilia`). */
export const CATEGORIA_LUMINARIA = 'iluminacao';

/** Primeira família da categoria Iluminação (spot de embutir), o padrão da ferramenta. */
export const FAMILIA_LUMINARIA_PADRAO = ILUMINACAO[0]!.id;

/** A família é da categoria Iluminação? */
export function ehFamiliaDeIluminacao(familia: { categoria?: string } | undefined): boolean {
  return familia?.categoria === CATEGORIA_LUMINARIA;
}

/**
 * Família que a ferramenta coloca: a preferida (opções/tipo em uso) quando é da categoria e existe no projeto ou na
 * biblioteca; caso contrário, a primeira da categoria. `null` só se a biblioteca de Iluminação vier vazia.
 */
export function familiaDeLuminariaParaInserir(p: Project, preferida?: string | null): Familia | null {
  if (preferida) {
    const doProjeto = p.componentFamilies?.[preferida];
    if (ehFamiliaDeIluminacao(doProjeto)) return doProjeto!;
    const daBiblioteca = familiaDaBiblioteca(preferida);
    if (ehFamiliaDeIluminacao(daBiblioteca)) return daBiblioteca!;
  }
  return ILUMINACAO[0] ?? null;
}

/** Liga a ferramenta: entra na inserção ao vivo da família de iluminação escolhida. `false` se não houver família. */
export function iniciarInsercaoDeLuminaria(store: ProjectStore = editor.store): boolean {
  const familia = familiaDeLuminariaParaInserir(store.project, useUi.getState().options.componentFamilyId);
  if (!familia) {
    useUi.setState({ status: { key: 'mov_familia_nao_encontrada', args: { id: CATEGORIA_LUMINARIA } } });
    return false;
  }
  return iniciarInsercaoBloco(familia.id, 'clique', store);
}
