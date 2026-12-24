import type { BarramentoQuadro } from './quadroTipos.ts';

/*
 * Nome da barra como a pessoa a lê nas mensagens: o rótulo dado por ela ou a função, numerada quando há mais de uma.
 * O identificador interno nunca aparece.
 */

const NOMES: Readonly<Record<string, string>> = {
  neutro: 'Barra de neutro', terra: 'Barra de terra', fase: 'Barra de fase', faseR: 'Barra de fase R', faseS: 'Barra de fase S',
  faseT: 'Barra de fase T', ponte: 'Barra de ponte', equipotencial: 'Barra de equipotencialização', outro: 'Barra auxiliar',
};

export function nomeLegivelDoBarramento(barras: readonly BarramentoQuadro[], b: BarramentoQuadro): string {
  const rotulo = b.rotulo?.trim();
  if (rotulo) return rotulo;
  const iguais = barras.filter((x) => x?.funcao === b.funcao);
  const nome = NOMES[b.funcao] ?? 'Barra';
  return iguais.length > 1 ? `${nome} ${iguais.findIndex((x) => x.id === b.id) + 1}` : nome;
}
