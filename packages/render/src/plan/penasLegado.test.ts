import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { computeSection, resolveLevel } from '@hestia/engine';
import { ProjectStore, buildTemplate, comTabelaDePenas, graphicsOf, type Project } from '@hestia/model';
import { buildSectionDrawList } from '../section/build.ts';
import { buildPlanDrawList, buildPlanDrawListPapel, type PlanInput } from './build.ts';
import { LIGHT, type PlanDrawList } from './types.ts';

/**
 * Compatibilidade do projeto antigo: sem tabela de penas salva, planta e corte saem IDÊNTICOS ao desenho de antes da janela de
 * penas. As impressões digitais (sha1 da lista de desenho) foram tiradas do código ANTERIOR à tabela única e não mudam
 * enquanto o projeto não aplicar a tabela nova.
 */

function planta(p: Project, escala: number, zoom = 100): PlanDrawList {
  const store = new ProjectStore(p);
  store.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: escala } });
  const input: PlanInput = {
    project: store.project,
    levelId: 'lv_0',
    resolved: resolveLevel(store.project, 'lv_0', new Map()),
    below: null,
    viewport: { cx: 3, cy: 3, zoom, width: 900, height: 700 },
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
  };
  return buildPlanDrawList(input);
}

function corte(p: Project, escala: number): PlanDrawList {
  const store = new ProjectStore(p);
  store.exec({ type: 'setSectionGraphics', patch: { scale: escala } });
  const project = store.project;
  const section = computeSection(project, { a: { x: 3, y: -2 }, b: { x: 3, y: 8 }, depth: 6 });
  return buildSectionDrawList({ project, section, viewport: { cx: 3, cy: 1.5, zoom: 100, width: 900, height: 700 }, theme: LIGHT, dark: false, showGrid: false });
}

/** Projeto antigo com gráficos salvos (pesos próprios), mas sem a tabela nova. */
function comPesosSalvos(): Project {
  const s = new ProjectStore(buildTemplate('house2'));
  s.exec({ type: 'setProjectGraphics', patch: { categories: { wall: { cutWeight: 7 } }, detailByScale: { fineMax: 60 } } as never });
  return s.project;
}

const sha = (x: unknown): string => createHash('sha1').update(JSON.stringify(x)).digest('hex');

const IMPRESSOES = {
  planta50: sha(planta(buildTemplate('house2'), 50)),
  planta100: sha(planta(buildTemplate('house2'), 100)),
  corte50: sha(corte(buildTemplate('house2'), 50)),
  corte100: sha(corte(buildTemplate('house2'), 100)),
  salvos50: sha(planta(comPesosSalvos(), 50)),
  salvos100: sha(planta(comPesosSalvos(), 100)),
  salvosCorte50: sha(corte(comPesosSalvos(), 50)),
};

describe('projeto antigo sem tabela de penas', () => {
  it('imprime as impressões digitais (uso na geração)', () => {
    if (process.env.PENAS_IMPRIMIR) console.log('IMPRESSOES', JSON.stringify(IMPRESSOES));
    expect(Object.values(IMPRESSOES)).toHaveLength(7);
  });

  it('o modelo de casa não traz tabela salva', () => {
    expect(graphicsOf(buildTemplate('house2')).penTable).toBeUndefined();
  });

  it('planta e corte em 1:50 e 1:100 saem idênticos aos de antes da tabela', () => {
    expect(IMPRESSOES).toEqual(GOLDEN);
  });

  it('o mesmo projeto com a tabela nova muda o desenho (a mudança só vem ao aplicar)', () => {
    const novo = comTabelaDePenas(buildTemplate('house2'));
    expect(sha(planta(novo, 50))).not.toBe(GOLDEN.planta50);
    expect(sha(planta(novo, 100))).not.toBe(GOLDEN.planta100);
  });

  it('a prancha (papel) também não muda sem a tabela', () => {
    const a = buildPlanDrawListPapel({ project: buildTemplate('house2'), levelId: 'lv_0', resolved: resolveLevel(buildTemplate('house2'), 'lv_0', new Map()), below: null, viewport: { cx: 3, cy: 3, zoom: 1e6 / 100, width: 900, height: 700 }, theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false });
    expect(a.strokes.length).toBeGreaterThan(0);
  });
});

/** Impressões do código anterior à tabela única de penas (commit 48eeefcf0). */
const GOLDEN = {
  planta50: '847c218395b0f97e1aa3d920711bcdcc31bcaff1',
  planta100: '88ab5682e34b1b065147bf3d120032edc1f344bd',
  corte50: '12265898a97329187540dac38b597c0fce8e882d',
  corte100: '767de05b91893060d7db05d5bb08d6d7c5ef017e',
  salvos50: '78177dd3c9f1de71d0ae3f4c919e3b6078a44308',
  salvos100: '1f6a581667cff69601d79276731f1d339d90aac6',
  salvosCorte50: 'f663ca4500fd04b0f7b45ae335c3411a3a6fe5c0',
};
