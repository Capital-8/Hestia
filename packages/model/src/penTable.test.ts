import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject } from './index.ts';
import {
  PEN_KEYS, defaultPenTable, divisaCabeNoPapel, penKeysOfCategory, penMm, penScaled, penTableIssues, penTableOf, penTablePreset,
  samePenTable, espessuraDoPoligono, materiaisDeEstrutura,
} from './penTable.ts';
import { GRAPHICS_CATEGORIES, comTabelaDePenas, graphicsOf } from './graphics.ts';

describe('tabela única de penas', () => {
  it('traz os valores iniciais da especificação, em mm de papel em 1:100', () => {
    const t = defaultPenTable();
    const mm = (k: (typeof PEN_KEYS)[number]): number => t.rows[k].mm;
    expect([mm('wall.cut'), mm('wall.structure'), mm('wall.finish'), mm('wall.view')]).toEqual([0.5, 0.25, 0.13, 0.25]);
    expect([mm('slab.cut'), mm('slab.inner'), mm('slab.view')]).toEqual([0.5, 0.13, 0.13]);
    expect([mm('roof.view'), mm('stair.view'), mm('column.view')]).toEqual([0.25, 0.25, 0.25]);
    expect([mm('door.cut'), mm('window.cut'), mm('door.view')]).toEqual([0.25, 0.25, 0.13]);
    expect([mm('component.cut'), mm('component.inner'), mm('component.view')]).toEqual([0.25, 0.13, 0.13]);
    expect([mm('site.cut'), mm('site.major'), mm('site.minor'), mm('lot.view')]).toEqual([0.5, 0.25, 0.13, 0.5]);
    expect([mm('dim'), mm('hatch'), mm('axis'), mm('projection'), mm('hidden')]).toEqual([0.18, 0.13, 0.13, 0.13, 0.13]);
    expect([mm('cutMark.ends'), mm('cutMark.mid')]).toEqual([0.5, 0.13]);
    expect(t.rows.axis.dash).toBe('dash-dot');
    expect(t.rows.projection.dash).toBe('dash-dot-dot');
    expect(t.rows.hidden.dash).toBe('dashed');
    expect(t.mode).toBe('byScale');
  });

  it('toda categoria gráfica aponta para linhas que existem na tabela', () => {
    for (const c of GRAPHICS_CATEGORIES) {
      const k = penKeysOfCategory(c);
      for (const key of [k.cut, k.view, ...(k.inner ? [k.inner] : [])]) expect(PEN_KEYS).toContain(key);
    }
  });

  it('ajuste pela escala anda na série: 1:25 dois passos, 1:50 um, 1:75 e menores nada', () => {
    expect([0.13, 0.25, 0.5].map((v) => penScaled(v, 25))).toEqual([0.25, 0.5, 1]);
    expect([0.13, 0.25, 0.5].map((v) => penScaled(v, 50))).toEqual([0.18, 0.35, 0.7]);
    expect([0.13, 0.25, 0.5].map((v) => penScaled(v, 75))).toEqual([0.13, 0.25, 0.5]);
    expect([0.13, 0.25, 0.5].map((v) => penScaled(v, 200))).toEqual([0.13, 0.25, 0.5]);
  });

  it('valor fora da série usa x2 e x1,4, arredondado a 0,01', () => {
    expect(penScaled(0.2, 25)).toBe(0.4);
    expect(penScaled(0.2, 50)).toBe(0.28);
    expect(penScaled(0.33, 50)).toBe(0.46);
  });

  it('cotas e textos não mudam com a escala; modo fixo nunca muda', () => {
    const t = defaultPenTable();
    expect(penMm(t, 'dim', 25)).toBe(0.18);
    expect(penMm(t, 'wall.cut', 50)).toBe(0.7);
    expect(penMm(defaultPenTable('fixed'), 'wall.cut', 25)).toBe(0.5);
  });

  it('a divisa que não cabe no papel (distância menor que a soma das espessuras) não se desenha', () => {
    // camada de 2 cm em 1:100 = 0,2 mm de papel; duas linhas de 0,13 somam 0,26
    expect(divisaCabeNoPapel(0.02, 100, 0.13)).toBe(false);
    expect(divisaCabeNoPapel(0.03, 100, 0.13)).toBe(true);
    // em 1:50 a mesma camada tem 0,4 mm e duas linhas de 0,18 somam 0,36
    expect(divisaCabeNoPapel(0.02, 50, 0.18)).toBe(true);
  });

  it('espessura equivalente de uma faixa 5 x 0,1 m é 0,1 m', () => {
    const faixa = [[{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 0.1 }, { x: 0, y: 0.1 }]];
    expect(espessuraDoPoligono(faixa)).toBeCloseTo(0.098, 3);
  });

  it('valida e completa a tabela salva', () => {
    expect(penTableIssues(defaultPenTable())).toEqual([]);
    const ruim = defaultPenTable();
    ruim.rows.dim.mm = -1;
    ruim.rows.hatch.color = 'vermelho';
    expect(penTableIssues(ruim)).toHaveLength(2);
    const parcial = penTableOf({ graphics: { penTable: { mode: 'fixed', rows: { dim: { mm: 0.3 } } } as never } });
    expect(parcial?.rows.dim.mm).toBe(0.3);
    expect(parcial?.rows['wall.cut'].mm).toBe(0.5);
    expect(parcial?.mode).toBe('fixed');
  });

  it('conjuntos prontos deslocam a série; o padrão é igual à tabela inicial', () => {
    expect(samePenTable(penTablePreset('standard'), defaultPenTable())).toBe(true);
    expect(penTablePreset('light').rows['wall.cut'].mm).toBe(0.35);
    expect(penTablePreset('heavy').rows['wall.cut'].mm).toBe(0.7);
    expect(penTablePreset('heavy').rows.dim.mm).toBe(0.18);
  });
});

describe('compatibilidade do projeto antigo', () => {
  it('projeto sem tabela salva continua sem tabela (desenha pelos 16 pesos)', () => {
    const p = createEmptyProject();
    expect(graphicsOf(p).penTable).toBeUndefined();
    const velho = { graphics: { lineWeights: graphicsOf(p).lineWeights } } as never;
    expect(graphicsOf(velho).penTable).toBeUndefined();
  });

  it('projeto novo nasce com a tabela padrão e os 16 pesos intactos', () => {
    const p = comTabelaDePenas(createEmptyProject());
    const g = graphicsOf(p);
    expect(samePenTable(g.penTable!, defaultPenTable())).toBe(true);
    expect(g.lineWeights).toEqual(graphicsOf(createEmptyProject()).lineWeights);
  });

  it('aplicar a tabela vale um passo de desfazer e restaura o estado antigo ao desfazer', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'byScale', rows: { 'wall.cut': { mm: 0.4 } } } } as never });
    expect(graphicsOf(s.project).penTable?.rows['wall.cut'].mm).toBe(0.4);
    expect(graphicsOf(s.project).penTable?.rows['wall.view'].mm).toBe(0.25);
    s.undo();
    expect(graphicsOf(s.project).penTable).toBeUndefined();
  });

  it('linha do patch substitui a entrada: restaurar tira a cor própria', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'byScale', rows: { hatch: { mm: 0.13, color: '#ff0000' } } } } as never });
    expect(graphicsOf(s.project).penTable?.rows.hatch.color).toBe('#ff0000');
    s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'byScale', rows: { hatch: { mm: 0.13 } } } } as never });
    expect(graphicsOf(s.project).penTable?.rows.hatch.color).toBeUndefined();
  });

  it('recusa espessura inválida', () => {
    const s = new ProjectStore(createEmptyProject());
    expect(() => s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'byScale', rows: { dim: { mm: 0 } } } } as never })).toThrow();
  });

  it('materiais de estrutura vêm das camadas estruturais dos tipos de parede', () => {
    const p = createEmptyProject();
    const est = materiaisDeEstrutura(p);
    expect(est.size).toBeGreaterThan(0);
  });
});
