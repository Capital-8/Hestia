import { PAPER_TABLE_ROW_MM, paperTableHeightMm } from './paperTable.ts';

/** Folga horizontal entre blocos lado a lado da mesma tabela na prancha (mm de papel). */
export const TABELA_BLOCO_ESPACO_MM = 4;

/** Altura fixa do quadro (título, cabeçalho, molduras e respiro), sem contar as linhas de dados. */
const OVERHEAD_MM = paperTableHeightMm(1) - PAPER_TABLE_ROW_MM;

export interface OpcoesPaginacaoTabela {
  /** Largura útil da folha (mm de papel). */
  larguraUtilMm: number;
  /** Altura útil da folha (mm de papel). */
  alturaUtilMm: number;
  /** Folga entre blocos lado a lado (padrão `TABELA_BLOCO_ESPACO_MM`). */
  espacoBlocoMm?: number;
}

export interface BlocoTabelaPaginado {
  linhaInicio: number;
  linhaFim: number;
  larguraMm: number;
  alturaMm: number;
}

export interface PaginaTabelaPaginada {
  blocos: BlocoTabelaPaginado[];
  larguraMm: number;
  alturaMm: number;
}

export interface PaginacaoTabela {
  /** Uma página por folha; cada página tem um ou mais blocos lado a lado (cabeçalho repetido em cada bloco). */
  paginas: PaginaTabelaPaginada[];
  linhasPorBloco: number;
  blocosPorPagina: number;
  alturaBlocoMaxMm: number;
}

const positivas = (v: number, padrao: number): number => (Number.isFinite(v) && v > 0 ? v : padrao);

/**
 * Quebra uma tabela em blocos verticais lado a lado que cabem na largura/altura úteis da folha e, quando os blocos
 * não cabem numa folha, continua nas folhas seguintes. Os índices são do quadro completo, em sequência; o total fica
 * no último bloco e cada bloco redesenha título e cabeçalho (o último pode ter menos linhas).
 */
export function paginarTabelaLinhas(totalLinhas: number, larguraTabelaMm: number, opts: OpcoesPaginacaoTabela): PaginacaoTabela {
  const total = Math.max(0, Math.trunc(Number.isFinite(totalLinhas) ? totalLinhas : 0));
  const larguraBloco = positivas(larguraTabelaMm, 0);
  const larguraUtil = positivas(opts.larguraUtilMm, 0);
  const alturaUtil = positivas(opts.alturaUtilMm, 0);
  const espaco = Math.max(0, Number.isFinite(opts.espacoBlocoMm) ? (opts.espacoBlocoMm as number) : TABELA_BLOCO_ESPACO_MM);
  const vazio: PaginacaoTabela = { paginas: [], linhasPorBloco: 0, blocosPorPagina: 0, alturaBlocoMaxMm: 0 };
  if (!(larguraBloco > 0) || !(larguraUtil > 0) || !(alturaUtil > 0)) return vazio;
  const blocosPorPagina = Math.floor((larguraUtil + espaco + 1e-9) / (larguraBloco + espaco));
  if (blocosPorPagina < 1) return vazio;
  const alturaBlocoMax = paperTableHeightMm(1);
  if (alturaUtil + 1e-9 < alturaBlocoMax) return vazio;
  const linhasPorBlocoCap = Math.max(1, Math.floor((alturaUtil - OVERHEAD_MM + 1e-9) / PAPER_TABLE_ROW_MM));
  const alturaBloco = (n: number): number => paperTableHeightMm(Math.max(0, n));
  const montarPagina = (blocos: BlocoTabelaPaginado[]): PaginaTabelaPaginada => ({
    blocos,
    larguraMm: blocos.length * larguraBloco + Math.max(0, blocos.length - 1) * espaco,
    alturaMm: Math.max(0, ...blocos.map((b) => b.alturaMm)),
  });
  if (total === 0) {
    return {
      paginas: [montarPagina([{ linhaInicio: 0, linhaFim: 0, larguraMm: larguraBloco, alturaMm: alturaBloco(0) }])],
      linhasPorBloco: 0,
      blocosPorPagina,
      alturaBlocoMaxMm: alturaBloco(0),
    };
  }
  // Balanceia os blocos para não deixar o último com uma linha só.
  const totalBlocos = Math.ceil(total / linhasPorBlocoCap);
  const linhasPorBloco = Math.ceil(total / totalBlocos);
  const blocos: BlocoTabelaPaginado[] = [];
  for (let inicio = 0; inicio < total; inicio += linhasPorBloco) {
    const fim = Math.min(total, inicio + linhasPorBloco);
    blocos.push({ linhaInicio: inicio, linhaFim: fim, larguraMm: larguraBloco, alturaMm: alturaBloco(fim - inicio) });
  }
  const paginas: PaginaTabelaPaginada[] = [];
  for (let i = 0; i < blocos.length; i += blocosPorPagina) {
    paginas.push(montarPagina(blocos.slice(i, i + blocosPorPagina)));
  }
  const alturaMax = Math.max(0, ...blocos.map((b) => b.alturaMm));
  return { paginas, linhasPorBloco, blocosPorPagina, alturaBlocoMaxMm: alturaMax };
}

/** Quebra a tabela em blocos respeitando grupos: um bloco que começa no meio de um grupo ganha uma linha de continuação. */
export function paginarTabelaComGrupos(
  totalLinhas: number,
  larguraTabelaMm: number,
  opts: OpcoesPaginacaoTabela & { ehCabecalho: (linha: number) => boolean },
): PaginacaoTabela {
  const total = Math.max(0, Math.trunc(Number.isFinite(totalLinhas) ? totalLinhas : 0));
  const larguraBloco = positivas(larguraTabelaMm, 0);
  const larguraUtil = positivas(opts.larguraUtilMm, 0);
  const alturaUtil = positivas(opts.alturaUtilMm, 0);
  const espaco = Math.max(0, Number.isFinite(opts.espacoBlocoMm) ? (opts.espacoBlocoMm as number) : TABELA_BLOCO_ESPACO_MM);
  const vazio: PaginacaoTabela = { paginas: [], linhasPorBloco: 0, blocosPorPagina: 0, alturaBlocoMaxMm: 0 };
  if (!(larguraBloco > 0) || !(larguraUtil > 0) || !(alturaUtil > 0)) return vazio;
  const blocosPorPagina = Math.floor((larguraUtil + espaco + 1e-9) / (larguraBloco + espaco));
  if (blocosPorPagina < 1) return vazio;
  const alturaBlocoMax = paperTableHeightMm(1);
  if (alturaUtil + 1e-9 < alturaBlocoMax) return vazio;
  const cap = Math.max(1, Math.floor((alturaUtil - OVERHEAD_MM + 1e-9) / PAPER_TABLE_ROW_MM));
  const header: boolean[] = [];
  const cont: number[] = [];
  let viuCabecalho = false;
  for (let i = 0; i < total; i++) {
    const h = opts.ehCabecalho(i);
    header[i] = h;
    if (h) viuCabecalho = true;
    cont[i] = i > 0 && !h && viuCabecalho ? 1 : 0;
  }
  const montarPagina = (blocos: BlocoTabelaPaginado[]): PaginaTabelaPaginada => ({
    blocos,
    larguraMm: blocos.length * larguraBloco + Math.max(0, blocos.length - 1) * espaco,
    alturaMm: Math.max(0, ...blocos.map((b) => b.alturaMm)),
  });
  if (total === 0) {
    return {
      paginas: [montarPagina([{ linhaInicio: 0, linhaFim: 0, larguraMm: larguraBloco, alturaMm: paperTableHeightMm(0) }])],
      linhasPorBloco: 0,
      blocosPorPagina,
      alturaBlocoMaxMm: paperTableHeightMm(0),
    };
  }
  const valida = (i: number, j: number): boolean => {
    if (j <= i || j > total) return false;
    if (j - i + (cont[i] ?? 0) > cap) return false;
    if (j < total && header[j - 1]) return false;
    return true;
  };
  // Menor número de blocos possível (programação dinâmica de trás para frente).
  const minimo: number[] = new Array(total + 1).fill(Infinity);
  minimo[total] = 0;
  for (let i = total - 1; i >= 0; i--) {
    const maxJ = Math.min(total, i + cap - (cont[i] ?? 0));
    let melhor = Infinity;
    for (let j = i + 1; j <= maxJ; j++) {
      if (!valida(i, j)) continue;
      if (minimo[j]! + 1 < melhor) melhor = minimo[j]! + 1;
    }
    minimo[i] = melhor;
  }
  if (!Number.isFinite(minimo[0])) return vazio;
  const blocos: BlocoTabelaPaginado[] = [];
  let i = 0;
  let restantes = minimo[0]!;
  while (i < total && restantes > 0) {
    const maxJ = Math.min(total, i + cap - (cont[i] ?? 0));
    const alvo = (total - i) / restantes;
    let escolhido = -1;
    let melhorCusto = Infinity;
    for (let j = i + 1; j <= maxJ; j++) {
      if (!valida(i, j) || minimo[j] !== restantes - 1) continue;
      // Equilibra os blocos; empate prefere começar o próximo bloco numa marca (sem continuação).
      const custo = Math.abs(j - i - alvo) - (j < total && header[j] ? 0.25 : 0);
      if (custo < melhorCusto) {
        melhorCusto = custo;
        escolhido = j;
      }
    }
    if (escolhido < 0) return vazio;
    const linhas = escolhido - i + (cont[i] ?? 0);
    blocos.push({
      linhaInicio: i,
      linhaFim: escolhido,
      larguraMm: larguraBloco,
      alturaMm: paperTableHeightMm(linhas),
    });
    i = escolhido;
    restantes--;
  }
  const paginas: PaginaTabelaPaginada[] = [];
  for (let b = 0; b < blocos.length; b += blocosPorPagina) paginas.push(montarPagina(blocos.slice(b, b + blocosPorPagina)));
  return {
    paginas,
    linhasPorBloco: Math.max(0, ...blocos.map((b) => b.linhaFim - b.linhaInicio)),
    blocosPorPagina,
    alturaBlocoMaxMm: Math.max(0, ...blocos.map((b) => b.alturaMm)),
  };
}
