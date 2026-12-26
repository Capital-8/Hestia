import { STAMP_CLASSIC_ID, STAMP_COMPACT_ID, STAMP_SIDE_ID, STAMP_STRIP_ID, type StampTemplate } from './stamp.ts';
import { blockGrid, fieldCell as f, specialCell as sp } from './stampBuild.ts';
import type { StampGridEl } from './stampGrid.ts';

/**
 * Versão em Quadro dos quatro selos publicados (clássico, faixa, lateral e compacto), para editar uma cópia como numa
 * planilha. Os originais não mudam: folhas existentes continuam com o desenho de linhas e textos.
 */
const allBut = (n: number, ...free: number[]): number[] => Array.from({ length: n }, (_, i) => i).filter((i) => !free.includes(i));
/** Só o valor, sem rótulo. */
const V = { label: '' } as const;
const C = { label: '', align: 'center' } as const;

const GRIDS: Record<string, () => StampGridEl> = {
  [STAMP_CLASSIC_ID]: () =>
    blockGrid([59, 61], [12, 8, 8, 8, 8], [
      f(0, 0, 'sheetTitle', { cs: 2, ...V, sizeMm: 4.5 }),
      f(1, 0, 'project', { cs: 2 }),
      f(2, 0, 'client', { cs: 2 }),
      f(3, 0, 'author'),
      f(3, 1, 'date'),
      f(4, 0, 'revision'),
      f(4, 1, 'scale'),
    ]),
  [STAMP_STRIP_ID]: () =>
    blockGrid([32, 108, 60, 40, 40], [12, 6, 6], [
      sp(0, 0, 'logo', { rs: 3 }),
      f(0, 1, 'project', { sizeMm: 3.2 }),
      f(1, 1, 'client', { rs: 2, sizeMm: 3 }),
      f(0, 2, 'sheetName', { sizeMm: 3 }),
      f(1, 2, 'author', { rs: 2, sizeMm: 2.6 }),
      f(0, 3, 'scale', { sizeMm: 3 }),
      f(1, 3, 'date', { rs: 2, sizeMm: 2.6 }),
      f(0, 4, 'sheetNumber', { rs: 2, sizeMm: 7 }),
      f(2, 4, 'revision', { sizeMm: 2.4 }),
    ], { lockedCols: [0, 2, 3, 4] }),
  [STAMP_SIDE_ID]: () =>
    // A linha 4 é o espaço livre (vazia): recebe a sobra, e o autor fica embaixo, como no desenho original.
    blockGrid([31, 31], [44, 20, 20, 18, 4, 14, 16, 22, 16, 16, 10], [
      sp(0, 0, 'logo', { cs: 2 }),
      f(1, 0, 'project', { cs: 2, sizeMm: 3.2 }),
      f(2, 0, 'client', { cs: 2, sizeMm: 3 }),
      f(3, 0, 'address', { cs: 2, sizeMm: 2.6 }),
      { r: 4, c: 0, cs: 2 },
      f(5, 0, 'author', { cs: 2, sizeMm: 2.6 }),
      f(6, 0, 'responsible', { cs: 2, sizeMm: 2.6 }),
      f(7, 0, 'sheetName', { cs: 2, sizeMm: 3.2 }),
      f(8, 0, 'scale', { sizeMm: 2.8 }),
      f(8, 1, 'date', { sizeMm: 2.8 }),
      f(9, 0, 'revision', { sizeMm: 2.8 }),
      f(9, 1, 'discipline', { sizeMm: 2.8 }),
      f(10, 0, 'sheetNumber', { cs: 2, ...C, sizeMm: 6 }),
    ], { lockedRows: allBut(11, 4) }),
  [STAMP_COMPACT_ID]: () =>
    blockGrid([62, 28], [12, 6, 6], [
      f(0, 0, 'project', { ...V, sizeMm: 3 }),
      f(1, 0, 'sheetName', { ...V, sizeMm: 2.6 }),
      f(2, 0, 'author', { ...V, sizeMm: 2 }),
      f(0, 1, 'sheetNumber', { ...C, sizeMm: 4.6 }),
      f(1, 1, 'scale', { ...C, sizeMm: 2.4 }),
      f(2, 1, 'date', { ...C, sizeMm: 2 }),
    ]),
};

/** O modelo em Quadro, para os quatro selos publicados; qualquer outro volta como veio. */
export function seloComoQuadro(template: StampTemplate): StampTemplate {
  const make = GRIDS[template.id];
  if (!make) return template;
  const { stretchAt: _stretchAt, ...rest } = template;
  return { ...rest, elements: [make()] };
}
