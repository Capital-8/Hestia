import type { Familia, Peca, Vao } from '@hestia/model';

/*
 * Árvore de peças do editor: a lista plana de `familia.pecas` agrupada pela árvore de vãos da caixaria, com os grupos
 * que não são vãos (ferragens, pés, frentes desenhadas por área) como nós próprios. Funções puras: o navegador só desenha
 * o resultado, e o teste prova a hierarquia sem React.
 */

export type TipoNoPecas = 'movel' | 'vao' | 'grupo';

export interface NoPecasArvore {
  /** Id estável do nó: id da família (raiz), do vão ou o `grupo` da peça. */
  id: string;
  tipo: TipoNoPecas;
  /** Sequência do vão (1..n) para o rótulo traduzido; 0 nos demais nós. */
  ordem: number;
  /** Profundidade na árvore (raiz = 0). */
  nivel: number;
  pecas: Peca[];
  filhos: NoPecasArvore[];
}

function agruparPecas(familia: Familia): { porGrupo: Map<string, Peca[]>; semGrupo: Peca[] } {
  const porGrupo = new Map<string, Peca[]>();
  const semGrupo: Peca[] = [];
  for (const peca of familia.pecas) {
    const grupo = typeof peca.grupo === 'string' && peca.grupo !== '' ? peca.grupo : null;
    if (grupo === null) {
      semGrupo.push(peca);
      continue;
    }
    const lista = porGrupo.get(grupo);
    if (lista === undefined) porGrupo.set(grupo, [peca]);
    else lista.push(peca);
  }
  return { porGrupo, semGrupo };
}

function montarVaos(
  vao: Vao,
  nivel: number,
  porGrupo: Map<string, Peca[]>,
  ordem: { valor: number },
): NoPecasArvore {
  const no: NoPecasArvore = {
    id: vao.id,
    tipo: 'vao',
    ordem: ordem.valor++,
    nivel,
    pecas: porGrupo.get(vao.id) ?? [],
    filhos: [],
  };
  for (const filho of vao.filhos ?? []) no.filhos.push(montarVaos(filho, nivel + 1, porGrupo, ordem));
  return no;
}

/** Árvore da família: raiz = móvel; filhos = vãos da caixaria e grupos de peças que não pertencem a um vão. */
export function montarArvorePecas(familia: Familia): NoPecasArvore {
  const { porGrupo, semGrupo } = agruparPecas(familia);
  const usados = new Set<string>();
  const raiz: NoPecasArvore = { id: familia.id, tipo: 'movel', ordem: 0, nivel: 0, pecas: [...semGrupo], filhos: [] };

  const caixaria = familia.caixaria;
  if (caixaria !== undefined) {
    const ordem = { valor: 1 };
    const noRaiz = montarVaos(caixaria.raiz, 0, porGrupo, ordem);
    raiz.pecas.push(...noRaiz.pecas);
    raiz.filhos.push(...noRaiz.filhos);
    const coletar = (no: NoPecasArvore): void => {
      usados.add(no.id);
      for (const filho of no.filhos) coletar(filho);
    };
    usados.add(noRaiz.id);
    for (const filho of noRaiz.filhos) coletar(filho);
  }

  for (const [grupo, pecas] of porGrupo) {
    if (usados.has(grupo)) continue;
    raiz.filhos.push({ id: grupo, tipo: 'grupo', ordem: 0, nivel: 1, pecas, filhos: [] });
  }
  return raiz;
}
