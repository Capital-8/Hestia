import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import type { Pincel } from './pincel.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Célula da grade: texto, coluna inicial, quantas colunas e linhas ocupa e o alinhamento. */
export interface CelulaGrade {
  texto: string;
  col: number;
  span?: number;
  linhas?: number;
  alinhar?: 'esq' | 'dir' | 'centro';
  /** Corpo do texto em mm de papel (padrão: corpo do estilo). */
  fonteMm?: number;
  /** Desenho livre dentro da célula (forma da barra): recebe a caixa em mm (y para baixo); o texto é ignorado. */
  desenho?: (p: Pincel, caixa: { x0: number; y0: number; x1: number; y1: number }) => void;
}

export interface LinhaGrade {
  celulas: CelulaGrade[];
  alturaMm?: number;
}

/**
 * Grade de tabela em mm de papel (escala 1), de cima para baixo a partir de (0, 0): contorno, linhas entre as linhas e
 * colunas coladas, com células que ocupam várias colunas ou linhas (cabeçalho em dois níveis, linha TOTAL). Devolve a
 * altura total (mm). Serve a todas as tabelas dos desenhos de detalhamento.
 */
export function desenharGrade(p: Pincel, largurasMm: readonly number[], linhas: readonly LinhaGrade[], alturaPadraoMm = 5): number {
  const xs = [0];
  for (const w of largurasMm) xs.push(xs[xs.length - 1]! + w);
  const nCol = largurasMm.length;
  const ys = [0];
  for (const l of linhas) ys.push(ys[ys.length - 1]! + (l.alturaMm ?? alturaPadraoMm));
  const nLin = linhas.length;
  // coberta[r][c] = índice da linha onde começa a célula que cobre (r, c); cobertaCol = coluna inicial.
  const origemLin: number[][] = linhas.map(() => new Array<number>(nCol).fill(-1));
  const origemCol: number[][] = linhas.map(() => new Array<number>(nCol).fill(-1));
  linhas.forEach((l, r) => {
    for (const c of l.celulas) {
      for (let rr = r; rr < Math.min(nLin, r + (c.linhas ?? 1)); rr++) {
        for (let cc = c.col; cc < Math.min(nCol, c.col + (c.span ?? 1)); cc++) {
          origemLin[rr]![cc] = r;
          origemCol[rr]![cc] = c.col;
        }
      }
    }
  });
  const X = (mm: number): number => p.m(mm);
  const Y = (mm: number): number => -p.m(mm);
  // Horizontais: no topo e no fim sempre; entre linhas, onde a célula de cima não continua embaixo.
  for (let r = 0; r <= nLin; r++) {
    for (let c = 0; c < nCol; c++) {
      const continua = r > 0 && r < nLin && origemLin[r]![c] !== -1 && origemLin[r]![c] === origemLin[r - 1]![c] && origemCol[r]![c] === origemCol[r - 1]![c];
      if (!continua) p.seg('tabela', { x: X(xs[c]!), y: Y(ys[r]!) }, { x: X(xs[c + 1]!), y: Y(ys[r]!) });
    }
  }
  // Verticais: contorno sempre; entre colunas, onde a mesma célula não cobre os dois lados.
  for (let r = 0; r < nLin; r++) {
    for (let c = 0; c <= nCol; c++) {
      const continua = c > 0 && c < nCol && origemCol[r]![c] !== -1 && origemCol[r]![c] === origemCol[r]![c - 1] && origemLin[r]![c] === origemLin[r]![c - 1];
      if (!continua) p.seg('tabela', { x: X(xs[c]!), y: Y(ys[r]!) }, { x: X(xs[c]!), y: Y(ys[r + 1]!) });
    }
  }
  linhas.forEach((l, r) => {
    for (const c of l.celulas) {
      const x0 = xs[c.col]!;
      const x1 = xs[Math.min(nCol, c.col + (c.span ?? 1))]!;
      const yTop = ys[r]!;
      const yBase = ys[Math.min(nLin, r + (c.linhas ?? 1))]!;
      if (c.desenho) {
        c.desenho(p, { x0, y0: yTop, x1, y1: yBase });
        continue;
      }
      const f = c.fonteMm ?? E.texto.corpoMm;
      const yTxt = Y((yTop + yBase) / 2 + f * 0.35);
      const alinhar = c.alinhar ?? 'centro';
      const w = larguraTextoMm(c.texto, f);
      if (alinhar === 'centro') p.texto({ x: X((x0 + x1) / 2), y: yTxt }, c.texto, { center: true, fontMm: f });
      else if (alinhar === 'dir') p.texto({ x: X(x1 - 2 - w), y: yTxt }, c.texto, { fontMm: f });
      else p.texto({ x: X(x0 + 1.4), y: yTxt }, c.texto, { fontMm: f });
    }
  });
  return ys[nLin]!;
}
