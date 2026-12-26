import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STAMPS, CLASSIC_STAMP, COMPACT_STAMP, PRO_STAMPS, SIDE_STAMP, STAMP_BLOCKS, STAMP_STYLES, STRIP_STAMP,
  aplicarEstiloDoSelo, exportStampTemplate, gridCells, gridValid, inserirBloco, newGrid, parseStampTemplateFile, seloComoQuadro,
  setGridCell, stampPlacement, stampGridMapping, stampTemplateIssue, emptyTitleBlock,
  type Sheet, type StampGridEl, type StampTemplate,
} from './index.ts';

const gridOf = (t: StampTemplate): StampGridEl => t.elements.find((e): e is StampGridEl => e.kind === 'grid')!;
const PUBLISHED = [CLASSIC_STAMP, STRIP_STAMP, SIDE_STAMP, COMPACT_STAMP];
const ALL = [...BUILTIN_STAMPS, ...PUBLISHED.map(seloComoQuadro)];
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);

describe('campos novos do Quadro', () => {
  const g = newGrid('g', { x: 0, y: 0, w: 60, h: 30 }, 3, 3);
  it('aceita negrito, cores, conteúdo especial e medidas travadas', () => {
    const ok = { ...setGridCell(g, { r: 0, c: 0, bold: true, color: '#ffffff', fill: '#102030', special: 'logo' }), lockedCols: [0], lockedRows: [2] };
    expect(gridValid(ok)).toBe(true);
    expect(ok.cells).toHaveLength(1);
  });
  it('guarda a célula que só tem negrito, cor, fundo ou conteúdo especial', () => {
    for (const extra of [{ bold: true }, { color: '#111111' }, { fill: '#eeeeee' }, { special: 'signature' as const }]) expect(setGridCell(g, { r: 1, c: 1, ...extra }).cells).toHaveLength(1);
  });
  it('recusa cor inválida, índice travado fora da faixa e conteúdo desconhecido', () => {
    for (const bad of [{ color: 'red' }, { fill: '#12' }, { special: 'x' }, { bold: 'sim' }]) expect(gridValid({ ...g, cells: [{ r: 0, c: 0, ...bad } as never] })).toBe(false);
    for (const bad of [{ lockedCols: [3] }, { lockedRows: [-1] }, { lockedCols: [0.5] }]) expect(gridValid({ ...g, ...bad })).toBe(false);
  });
  it('vão e voltam no arquivo de modelo', () => {
    for (const t of ALL) {
      const back = parseStampTemplateFile(exportStampTemplate(t), 'novo');
      expect('template' in back && back.template.elements).toEqual(t.elements);
    }
  });
});

describe('selos prontos em Quadro', () => {
  it('são válidos e o Quadro tem a medida do selo', () => {
    for (const t of ALL) expect(stampTemplateIssue(t), t.id).toBeNull();
    for (const t of [...PRO_STAMPS, ...PUBLISHED.map(seloComoQuadro)]) {
      const g = gridOf(t);
      expect([sum(g.cols), sum(g.rows), g.w, g.h], t.id).toEqual([t.w, t.h, t.w, t.h]);
    }
  });
  it('a conversão mantém os campos, e não mexe em outros modelos', () => {
    for (const t of PUBLISHED) {
      const before = t.elements.flatMap((e) => (e.kind === 'field' ? [e.field] : []));
      const after = gridOf(seloComoQuadro(t)).cells.flatMap((c) => (c.field ? [c.field] : []));
      expect(after.sort(), t.id).toEqual(before.sort());
    }
    expect(seloComoQuadro(PRO_STAMPS[0]!)).toBe(PRO_STAMPS[0]);
  });
});

describe('selo que estica', () => {
  const sheet = (size: 'A1' | 'A3'): Sheet => ({ id: 's', number: 'A-1', name: 'P', size, orientation: 'landscape', margin: 10, titleBlock: emptyTitleBlock(), viewports: [] });
  it('linhas e colunas travadas mantêm a medida; a sobra vai para as livres', () => {
    for (const t of PRO_STAMPS.filter((x) => x.stretch)) {
      const s = sheet('A1');
      const pl = stampPlacement(t, s);
      const g = gridOf(t);
      const map = stampGridMapping(t, g, pl);
      const wide = t.stretch === 'width';
      const weights = wide ? g.cols : g.rows;
      const locked = (wide ? g.lockedCols : g.lockedRows)!;
      let at = 0;
      weights.forEach((w, i) => {
        const size = wide ? map.x(at + w) - map.x(at) : map.y(t.h - at) - map.y(t.h - at - w);
        if (locked.includes(i)) expect(size, `${t.id} ${i}`).toBeCloseTo(w, 6);
        else expect(size, `${t.id} ${i}`).toBeGreaterThan(w);
        at += w;
      });
      expect(wide ? map.x(t.w) - map.x(0) : map.y(t.h) - map.y(0)).toBeCloseTo(wide ? pl.main.w : pl.main.h, 6);
    }
  });
});

describe('estilos', () => {
  const content = (t: StampTemplate): unknown => gridCells(gridOf(t)).map(({ bold: _b, color: _c, fill: _f, ...rest }) => rest);
  it('mudam só a aparência e dão para trocar de um para outro', () => {
    for (const t of PRO_STAMPS) {
      for (const style of STAMP_STYLES) {
        const out = aplicarEstiloDoSelo(t, style.id);
        expect(stampTemplateIssue(out)).toBeNull();
        expect(content(out)).toEqual(content(t));
        expect([out.w, out.h, gridOf(out).rows, gridOf(out).cols]).toEqual([t.w, t.h, gridOf(t).rows, gridOf(t).cols]);
        expect(aplicarEstiloDoSelo(aplicarEstiloDoSelo(t, 'dark'), style.id)).toEqual(out);
      }
    }
  });
  const blank: StampTemplate = { id: 'u', name: 'Do zero', w: 120, h: 30, elements: [newGrid('g', { x: 0, y: 0, w: 120, h: 30 }, 3, 2)] };
  it('os quatro diferem entre si em cada selo pronto e num quadro do zero', () => {
    for (const t of [...BUILTIN_STAMPS.map(seloComoQuadro), blank]) {
      const looks = STAMP_STYLES.map((style) => JSON.stringify(aplicarEstiloDoSelo(t, style.id)));
      expect(new Set(looks).size, t.id).toBe(STAMP_STYLES.length);
    }
  });
  it('sem campo de obra, título ou número, Destaque e Escuro pintam a primeira linha', () => {
    for (const id of ['highlight', 'dark'] as const) {
      const out = aplicarEstiloDoSelo(blank, id);
      expect(stampTemplateIssue(out)).toBeNull();
      expect(gridOf(out).cells.map((c) => [c.r, c.c, c.fill !== undefined])).toEqual([[0, 0, true], [0, 1, true]]);
      expect(gridOf(aplicarEstiloDoSelo(out, 'technical')).cells).toEqual([]);
    }
  });
});

describe('blocos prontos', () => {
  const bases = [...PRO_STAMPS, ...PUBLISHED.map(seloComoQuadro), CLASSIC_STAMP, newTemplate()];
  function newTemplate(): StampTemplate {
    return { id: 'u', name: 'Vazio', w: 120, h: 20, elements: [newGrid('g', { x: 0, y: 0, w: 120, h: 20 }, 2, 1)] };
  }
  for (const position of ['top', 'bottom', 1] as const) {
    it(`entram em ${position} sem sobrepor células e aumentam o selo`, () => {
      for (const t of bases) {
        for (const block of STAMP_BLOCKS) {
          const out = inserirBloco(t, block.id, position);
          expect(stampTemplateIssue(out), `${t.id} ${block.id}`).toBeNull();
          expect(out.h, `${t.id} ${block.id}`).toBeGreaterThan(t.h);
          const g = gridOf(out);
          expect(sum(g.rows)).toBeCloseTo(g.h, 6);
          expect(g.y + g.h).toBeLessThanOrEqual(out.h + 1e-6);
          const before = t.elements.some((e) => e.kind === 'grid') ? gridOf(t).cells.filter((c) => c.field).length : 0;
          expect(g.cells.filter((c) => c.field).length).toBeGreaterThanOrEqual(before);
        }
      }
    });
  }
  it('o bloco de número divide a coluna quando não há divisão perto', () => {
    const g = gridOf(inserirBloco(newTemplate(), 'number', 'bottom'));
    expect(g.cols.map((c) => Math.round(c))).toEqual([72, 48]);
    expect(g.cells.find((c) => c.field === 'sheetNumber')).toMatchObject({ r: 2, c: 0, rs: 2 });
    expect(g.cells.find((c) => c.field === 'revision')).toMatchObject({ r: 3, c: 1 });
  });
});
