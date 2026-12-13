import { acaoDoClique } from './familiaAninhadoSel.ts';
import type { DecisaoSelecao } from './selecaoClique.ts';

/*
 * Aplica a decisão do Selecionar (`decidirSelecao`) ao estado do editor. Compartilhado pelo 3D e pela vista frontal 2D:
 * o mesmo clique deixa a mesma seleção nas duas vistas.
 */

export interface PecaClicada {
  id: string;
  deAninhado?: string | null;
}

export interface PatchSelecao {
  vaoSel: string | null;
  parteSel: string | null;
  vaoDoUltimoClique: string | null;
}

export interface AcoesDeSelecao {
  /** Seleciona a peça; `somar` (Shift/Ctrl) alterna na seleção múltipla. */
  selecionarPeca: (id: string | null, somar?: boolean) => void;
  selecionarAninhado: (id: string | null, somar?: boolean) => void;
  set: (patch: PatchSelecao) => void;
}

export function aplicarDecisaoSelecao(
  acoes: AcoesDeSelecao,
  decisao: DecisaoSelecao,
  peca: PecaClicada | undefined,
  somar: boolean,
  vaoDoClique: string | null,
): void {
  if (decisao.tipo === 'peca' && peca !== undefined) {
    const acao = acaoDoClique(peca, somar);
    if (acao.tipo === 'aninhado') acoes.selecionarAninhado(acao.id, acao.somar);
    else acoes.selecionarPeca(acao.id, somar);
    acoes.set({ vaoSel: null, parteSel: decisao.parteId, vaoDoUltimoClique: vaoDoClique });
    return;
  }
  acoes.selecionarPeca(null);
  acoes.selecionarAninhado(null);
  if (decisao.tipo === 'espaco') acoes.set({ vaoSel: decisao.vaoId, parteSel: null, vaoDoUltimoClique: vaoDoClique });
  else if (decisao.tipo === 'parte') acoes.set({ vaoSel: null, parteSel: decisao.id, vaoDoUltimoClique: null });
  else acoes.set({ vaoSel: null, parteSel: null, vaoDoUltimoClique: null });
}
