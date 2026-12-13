import { BIBLIOTECA_BASE, modelosDePartida, type Familia, type Peca } from '@hestia/model';
import { desvincularPecaCaixaria } from '@hestia/model/src/familia/caixariaEstrutura.ts';

/*
 * "Trocar peça…" do botão direito: a peça selecionada recebe outra peça da biblioteca (ou de um modelo de partida),
 * mantendo o id e a origem para não perder a posição nem a seleção. Peças `cx_*` são desvinculadas da caixaria antes,
 * para a troca não ser desfeita na próxima sincronização.
 */

export interface PecaDaBiblioteca {
  /** Chave estável para a lista (`familiaId/pecaId`). */
  chave: string;
  familiaId: string;
  familiaNome: string;
  peca: Peca;
}

export type ResultadoTrocaPeca = 'ok' | 'sem_peca' | 'nao_encontrada';

/** Peças de todas as famílias dadas, uma entrada por família + peça (a mesma peça em duas famílias aparece duas vezes). */
export function pecasDaBiblioteca(familias: readonly Familia[]): PecaDaBiblioteca[] {
  const lista: PecaDaBiblioteca[] = [];
  for (const familia of familias) {
    for (const peca of familia.pecas) {
      lista.push({ chave: `${familia.id}/${peca.id}`, familiaId: familia.id, familiaNome: familia.nome, peca: structuredClone(peca) });
    }
  }
  return lista;
}

/** Peças da biblioteca base e dos modelos de partida (o que o editor oferece no diálogo de troca). */
export function pecasDaBibliotecaPadrao(): PecaDaBiblioteca[] {
  return pecasDaBiblioteca([...BIBLIOTECA_BASE, ...modelosDePartida()]);
}

/**
 * Troca a peça `alvoId` da família pela peça da opção: copia tudo (papel, eixo, tamanho, espessura, material, faces,
 * fita, usinagens…) e mantém o id e a origem da peça atual. Devolve o motivo quando não dá para trocar.
 */
export function aplicarPecaDaBiblioteca(familia: Familia, alvoId: string, opcao: PecaDaBiblioteca): ResultadoTrocaPeca {
  const indice = familia.pecas.findIndex((p) => p.id === alvoId);
  if (indice < 0) return 'nao_encontrada';
  const alvo = familia.pecas[indice]!;
  const nova = structuredClone(opcao.peca);
  nova.id = alvo.id;
  nova.origem = alvo.origem;
  // Só peça de caixaria precisa ser desvinculada (a chamada cria a caixaria padrão se faltar; peça manual não pede).
  if (alvo.id.startsWith('cx_')) desvincularPecaCaixaria(familia, alvo.id);
  familia.pecas[indice] = nova;
  return 'ok';
}
