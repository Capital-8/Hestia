import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  defaultStairTypeId,
  makeLevel,
  makeStair,
  projectSheets,
  sheetOf,
  type StairRun,
} from '@hestia/model';
import { categoriaDoTipo, CATEGORIAS_DETALHAMENTO, arvoreDeDetalhamento } from './detalhamentoNavegador.ts';
import { I18N, useI18n } from './i18n.ts';
import { nomeDaPrancha } from './pranchaComposicao.ts';
import { criarPranchaDetalhamento } from './pranchaDetalhamento.ts';
import { colocarDetalheNaPrancha } from './detalhamentoAcoes.ts';

function runEm(x: number, y: number): StairRun {
  return {
    id: 'r1',
    kind: 'run',
    boundaryLeft: [{ a: { x, y }, b: { x, y: y + 4.48 }, sag: 0 }],
    boundaryRight: [{ a: { x: x + 1.2, y }, b: { x: x + 1.2, y: y + 4.48 }, sag: 0 }],
    risers: Array.from({ length: 16 }, (_, i) => ({ a: { x, y: y + i * 0.28 }, b: { x: x + 1.2, y: y + i * 0.28 }, sag: 0 })),
    path: [],
  };
}

function projetoEscada(): ProjectStore {
  const p = createEmptyProject('Escada 031');
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }),
    makeLevel({ id: 'lv_1', name: 'Superior', elevation: 2.8 }),
  ];
  p.stairTypes[defaultStairTypeId] = {
    ...p.stairTypes[defaultStairTypeId]!,
    armadura: [
      { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 15 },
    ],
  } as never;
  const s = new ProjectStore(p);
  s.exec({
    type: 'addStair',
    stair: makeStair({ id: 'ESC-01', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [runEm(0, 0)], mark: 'ESC-01' }),
  });
  return s;
}

beforeEach(() => useI18n.setState({ lang: 'pt' }));
afterEach(() => useI18n.setState({ lang: 'pt' }));

describe('escada 031: categoria própria no navegador e folha automática coerente', () => {
  it('categoriaDoTipo manda escada para Escadas, não para Fundação, nos sete idiomas', () => {
    expect(categoriaDoTipo('escada')).toBe('escada');
    expect(categoriaDoTipo('laje')).toBe('laje');
    expect(CATEGORIAS_DETALHAMENTO).toContain('escada');
    const s = projetoEscada();
    const arvore = arvoreDeDetalhamento(s.project, {}, 'pt');
    const fundacao = arvore.find((g) => g.categoria === 'fundacao')!;
    const escadas = arvore.find((g) => g.categoria === 'escada')!;
    expect(fundacao.linhas).toHaveLength(0);
    expect(escadas.linhas.map((l) => l.rotulo)).toEqual(['ESC-01']);
    expect(escadas.linhas[0]!.categoria).toBe('escada');
    expect(escadas.total).toBe(1);

    const grupos = { pt: 'Escadas', en: 'Stairs', es: 'Escaleras', de: 'Treppen', fr: 'Escaliers', it: 'Scale', pl: 'Schody' } as const;
    const pranchas = { pt: 'Escadas – {nivel}', en: 'Stairs – {nivel}', es: 'Escaleras – {nivel}', de: 'Treppen – {nivel}', fr: 'Escaliers – {nivel}', it: 'Scale – {nivel}', pl: 'Schody – {nivel}' } as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      expect(dic.det031_grupo_escada, lang).toBe(grupos[lang]);
      expect(dic.det031_prancha_escadas, lang).toBe(pranchas[lang]);
    }
  });

  it('a folha automática da escada é a de Escadas do pavimento, não a de Lajes', () => {
    const s = projetoEscada();
    expect(nomeDaPrancha(s.project, 'escada', 'lv_0', 'pt')).toBe('Escadas – Térreo');
    const r = colocarDetalheNaPrancha(s, 'ESC-01');
    expect(r.criouPrancha).toBe(true);
    const sheet = sheetOf(s.project, r.sheetId)!;
    expect(sheet.name).toBe('Escadas – Térreo');
    expect(sheet.name).not.toContain('Lajes');
    expect(sheet.viewports.length).toBeGreaterThan(0);
    expect(sheet.viewports.every((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === 'ESC-01')).toBe(true);

    const s2 = projetoEscada();
    expect(projectSheets(s2.project)).toHaveLength(0);
    const lote = criarPranchaDetalhamento(s2, { ids: ['ESC-01'] });
    expect(lote.viewports).toBeGreaterThan(0);
    const folha = sheetOf(s2.project, lote.sheetId)!;
    expect(folha.name).toBe('Escadas – Térreo');
    expect(folha.name).not.toContain('Lajes');
  });
});
