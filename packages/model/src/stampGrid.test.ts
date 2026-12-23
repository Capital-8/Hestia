import { describe, expect, it } from 'vitest';
import {
  CLASSIC_STAMP, ProjectStore, SCHEMA_VERSION, cloneStampTemplate, createEmptyProject, exportStampTemplate, gridCellBox, gridCells, gridHit, gridLines,
  mergeGridCells, mergeStampFields, moveGridDivider, newGrid, parseStampTemplateFile, rangeBetween, setGridCell, setGridShape, splitGridCells,
  stampTemplateIssue, type StampGridEl, type StampTemplate,
} from './index.ts';

const grid = (): StampGridEl => newGrid('g', { x: 0, y: 0, w: 60, h: 30 }, 3, 2);
const tplWith = (g: StampGridEl): StampTemplate => ({ id: 'stp_1', name: 'Meu', w: 120, h: 60, elements: [g] });

describe('quadro do carimbo', () => {
  it('divide a área em linhas (de cima para baixo) e colunas; redimensionar redistribui', () => {
    const g = grid();
    expect(gridCells(g)).toHaveLength(6);
    expect(gridCellBox(gridLines(g), { r: 0, c: 1 })).toEqual({ x: 30, y: 20, w: 30, h: 10 });
    const bigger = { ...g, x: 10, w: 90, h: 60 };
    expect(gridCellBox(gridLines(bigger), { r: 0, c: 1 })).toEqual({ x: 55, y: 40, w: 45, h: 20 });
    expect(gridHit(g, { x: 45, y: 25 })).toEqual({ r: 0, c: 1 });
    expect(gridHit(g, { x: 61, y: 25 })).toBeNull();
  });

  it('arrasta a divisória só entre as vizinhas e respeita o mínimo', () => {
    const g = moveGridDivider(grid(), 'col', 1, 12);
    expect(g.cols).toEqual([42, 18]);
    expect(moveGridDivider(grid(), 'col', 1, 100).cols).toEqual([58, 2]);
    expect(moveGridDivider(grid(), 'row', 2, -3).rows).toEqual([10, 7, 13]);
  });

  it('junta, separa e mantém o conteúdo', () => {
    let g = setGridCell(grid(), { r: 1, c: 1, text: 'Nota' });
    const range = rangeBetween(g, { r: 0, c: 0 }, { r: 1, c: 1 });
    g = mergeGridCells(g, range);
    expect(g.cells).toEqual([{ r: 0, c: 0, rs: 2, cs: 2, text: 'Nota' }]);
    expect(gridCells(g)).toHaveLength(3);
    // Uma faixa que toca a célula juntada cresce até contê-la.
    expect(rangeBetween(g, { r: 2, c: 0 }, g.cells[0]!)).toEqual({ r0: 0, c0: 0, r1: 2, c1: 1 });
    g = splitGridCells(g, range);
    expect(g.cells).toEqual([{ r: 0, c: 0, text: 'Nota' }]);
  });

  it('mudar linhas e colunas apara o que sai', () => {
    let g = mergeGridCells(grid(), { r0: 1, c0: 0, r1: 2, c1: 1 });
    g = setGridCell(g, { ...g.cells[0]!, field: 'client' });
    const small = setGridShape(g, 2, 1);
    expect(small.cells).toEqual([{ r: 1, c: 0, rs: 1, cs: 1, field: 'client' }]);
    expect(stampTemplateIssue(tplWith(small))).toBeNull();
    expect(setGridShape(grid(), 500, 500).rows.length * setGridShape(grid(), 500, 500).cols.length).toBeLessThanOrEqual(600);
  });

  it('recusa células sobrepostas ou fora do quadro', () => {
    expect(stampTemplateIssue(tplWith({ ...grid(), cells: [{ r: 0, c: 0, cs: 2 }, { r: 0, c: 1 }] }))).not.toBeNull();
    expect(stampTemplateIssue(tplWith({ ...grid(), cells: [{ r: 3, c: 0 }] }))).not.toBeNull();
    expect(stampTemplateIssue(tplWith(grid()))).toBeNull();
  });
});

describe('campos criados pelo usuário', () => {
  const setup = (): ProjectStore => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setStampFields', fields: [{ id: 'fld_1', name: 'Alvará', value: '123/2026' }, { id: 'fld_2', name: 'Lote' }] });
    let g = setGridCell(grid(), { r: 0, c: 0, field: 'custom:fld_1', label: 'Nº' });
    g = setGridCell(g, { r: 0, c: 1, field: 'custom:fld_2' });
    s.exec({ type: 'upsertStampTemplate', template: { ...tplWith(g), elements: [g, { id: 'f', kind: 'field', field: 'custom:fld_1', x: 0, y: 40, w: 30, h: 6, sizeMm: 2.5 }] } });
    return s;
  };

  it('não muda a versão do arquivo nem projetos sem o recurso', () => {
    const p = createEmptyProject();
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect('stampFields' in p).toBe(false);
    expect(stampTemplateIssue(cloneStampTemplate(CLASSIC_STAMP, 'stp_c', 'c'))).toBeNull();
  });

  it('recusa nome vazio ou repetido', () => {
    const s = setup();
    expect(() => s.exec({ type: 'setStampFields', fields: [{ id: 'a', name: ' ' }] })).toThrow();
    expect(() => s.exec({ type: 'setStampFields', fields: [{ id: 'a', name: 'Lote' }, { id: 'b', name: 'lote ' }] })).toThrow();
  });

  it('excluir tira o campo dos modelos num passo de desfazer', () => {
    const s = setup();
    s.exec({ type: 'setStampFields', fields: [{ id: 'fld_2', name: 'Lote' }] });
    const [g, ...rest] = s.project.stampTemplates![0]!.elements;
    expect(rest).toHaveLength(0);
    expect((g as StampGridEl).cells.find((c) => c.r === 0 && c.c === 0)).toEqual({ r: 0, c: 0 });
    s.undo();
    expect(s.project.stampTemplates![0]!.elements).toHaveLength(2);
    s.redo();
    expect(s.project.stampFields).toEqual([{ id: 'fld_2', name: 'Lote' }]);
  });

  it('exportar leva os nomes (não os valores) e importar casa por nome', () => {
    const s = setup();
    const raw = exportStampTemplate(s.project.stampTemplates![0]!, s.project.stampFields);
    expect(raw).toContain('Alvará');
    expect(raw).not.toContain('123/2026');
    const r = parseStampTemplateFile(raw, 'stp_9');
    if ('error' in r) throw new Error(r.error);
    expect(r.fields).toEqual([{ id: 'fld_1', name: 'Alvará' }, { id: 'fld_2', name: 'Lote' }]);
    const merged = mergeStampFields([{ id: 'x', name: 'alvará' }, { id: 'fld_2', name: 'Outro' }], r.fields, () => 'novo');
    expect(merged.idMap).toEqual({ fld_1: 'x', fld_2: 'novo' });
    expect(merged.added).toEqual(['Lote']);
  });
});
