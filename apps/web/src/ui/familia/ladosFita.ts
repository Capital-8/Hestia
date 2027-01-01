import type { LadoFitaPeca, Peca } from '@hestia/model';

/*
 * Nome de cada borda da chapa pela posição da peça no móvel. Os lados `n`, `s`, `l` e `o` são do plano da chapa; o que eles
 * são no móvel depende do eixo da espessura (frente do móvel em y = 0):
 *   z (prateleira, base, tampo): `s` é a frente e `n` o fundo;
 *   x (lateral, divisória): `o` é a frente, `l` o fundo, `n` em cima e `s` embaixo;
 *   y (porta, frente, painel): `n` em cima, `s` embaixo, `o` à esquerda e `l` à direita.
 * É a mesma borda que o 3D desenha. Todas as telas que nomeiam lados com fita usam esta tabela.
 */

export type PosicaoDaFita = 'frente' | 'fundo' | 'esq' | 'dir' | 'cima' | 'baixo';

/** Posições na ordem das colunas da lista. */
export const POSICOES_DA_FITA: readonly PosicaoDaFita[] = ['frente', 'fundo', 'esq', 'dir', 'cima', 'baixo'];

const POSICAO_DO_LADO: Readonly<Record<Peca['eixo'], Readonly<Record<LadoFitaPeca, PosicaoDaFita>>>> = {
  x: { n: 'cima', s: 'baixo', l: 'fundo', o: 'frente' },
  y: { n: 'cima', s: 'baixo', l: 'dir', o: 'esq' },
  z: { n: 'fundo', s: 'frente', l: 'dir', o: 'esq' },
};

const LADOS: readonly LadoFitaPeca[] = ['n', 's', 'l', 'o'];

export function posicaoDoLado(eixo: Peca['eixo'], lado: LadoFitaPeca): PosicaoDaFita {
  return POSICAO_DO_LADO[eixo][lado];
}

/** Lados da peça na ordem das posições (Frente, Fundo, Esq., Dir., Em cima, Embaixo). */
export function ladosPorPosicao(eixo: Peca['eixo']): Array<{ lado: LadoFitaPeca; posicao: PosicaoDaFita }> {
  return LADOS.map((lado) => ({ lado, posicao: posicaoDoLado(eixo, lado) }))
    .sort((a, b) => POSICOES_DA_FITA.indexOf(a.posicao) - POSICOES_DA_FITA.indexOf(b.posicao));
}

/** Fita de uma linha da lista na posição pedida; `null` quando a peça não tem essa borda ou ela está sem fita. */
export function fitaNaPosicao(
  linha: { eixo?: Peca['eixo']; fitaLados?: Readonly<Record<LadoFitaPeca, string | null>> },
  posicao: PosicaoDaFita,
): string | null {
  const eixo = linha.eixo ?? 'z';
  const lado = LADOS.find((l) => posicaoDoLado(eixo, l) === posicao);
  return lado === undefined ? null : linha.fitaLados?.[lado] ?? null;
}

/** Títulos das colunas de fita das listas de peças. */
export const ROTULO_DA_COLUNA = {
  frente: 'mov_fita_frente', fundo: 'mov_fita_fundo', esq: 'mov_fita_esq', dir: 'mov_fita_dir', cima: 'mov_fita_cima', baixo: 'mov_fita_baixo',
} as const satisfies Record<PosicaoDaFita, string>;

/** Nomes dos lados no painel da peça. */
export const ROTULO_DO_LADO = {
  frente: 'fame_fita_frente', fundo: 'fame_fita_fundo', esq: 'fame_fita_esq', dir: 'fame_fita_dir', cima: 'fame_fita_cima', baixo: 'fame_fita_baixo',
} as const satisfies Record<PosicaoDaFita, string>;

/** Texto dos botões de padrão: dizem as bordas que o padrão cobre naquela peça. */
export const ROTULO_DO_PADRAO = {
  x: { so_frente: 'fame_fita_so_frente', frente_laterais: 'fame_fita_frente_cima_baixo' },
  y: { so_frente: 'fame_fita_so_cima', frente_laterais: 'fame_fita_cima_laterais' },
  z: { so_frente: 'fame_fita_so_frente', frente_laterais: 'fame_fita_frente_laterais' },
} as const satisfies Record<Peca['eixo'], Record<'so_frente' | 'frente_laterais', string>>;
