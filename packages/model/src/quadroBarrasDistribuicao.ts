import { ROTULO_DISTRIBUICAO, type BarramentoQuadro, type FuncaoBarramentoQuadro, type TrilhoQuadro } from './quadroTipos.ts';
import { comprimentoDoBarramentoMm } from './quadroBarramentosPosicao.ts';

/*
 * Lugar das barras de distribuição de fase ("Geral L1/L2/L3"): no vão entre duas fileiras, logo abaixo da peça que as
 * alimenta, uma fase em cima da outra. A posição é gravada na própria barra uma vez só: a janela e o 3D leem a mesma.
 */

/** Passo entre os eixos de duas barras empilhadas no vão (mm). */
export const PASSO_ENTRE_BARRAS_DE_FASE_MM = 18;
const ORDEM: Partial<Record<FuncaoBarramentoQuadro, number>> = { fase: 0, faseR: 0, faseS: 1, faseT: 2 };

export function ehBarraDeDistribuicao(b: Pick<BarramentoQuadro, 'funcao' | 'rotulo'>): boolean {
  return b.rotulo === ROTULO_DISTRIBUICAO && ORDEM[b.funcao] !== undefined;
}

export type LugarDaBarra = Pick<BarramentoQuadro, 'lado' | 'orientacao' | 'xMm' | 'zMm'>;

/**
 * Lugares tentados para uma barra de distribuição, do melhor para o pior: a linha da própria fase no vão abaixo do
 * trilho de origem, da esquerda para a direita; depois as outras linhas e os outros vãos.
 */
export function lugaresDaBarraDeDistribuicao(
  L: number,
  trilhos: readonly Pick<TrilhoQuadro, 'z' | 'recuoEsquerdo' | 'comprimentoModulos'>[],
  funcao: FuncaoBarramentoQuadro,
  terminais: number,
  fases: number,
  trilhoDaFonte = 1,
): LugarDaBarra[] {
  const comprimento = comprimentoDoBarramentoMm(terminais);
  const linhas = Math.max(2, fases);
  const vaos = trilhos.slice(1).map((t, i) => (t.z + trilhos[i]!.z) / 2);
  if (vaos.length === 0) return [];
  const preferido = Math.min(vaos.length - 1, Math.max(0, trilhoDaFonte - 1));
  const ordemDosVaos = [preferido, ...vaos.map((_, i) => i).filter((i) => i !== preferido)];
  const minha = Math.min(linhas - 1, ORDEM[funcao] ?? 0);
  const ordemDasLinhas = [minha, ...Array.from({ length: linhas }, (_, i) => i).filter((i) => i !== minha)];
  const esquerda = trilhos[0]!.recuoEsquerdo;
  const colunas: number[] = [];
  for (let x = esquerda; x + comprimento <= L - 20; x += comprimento + 16) colunas.push(x + comprimento / 2);
  const out: LugarDaBarra[] = [];
  for (const v of ordemDosVaos) {
    for (const k of ordemDasLinhas) {
      for (const xMm of colunas) {
        out.push({ lado: 'livre', orientacao: 'horizontal', xMm, zMm: vaos[v]! + ((linhas - 1) / 2 - k) * PASSO_ENTRE_BARRAS_DE_FASE_MM });
      }
    }
  }
  return out;
}
