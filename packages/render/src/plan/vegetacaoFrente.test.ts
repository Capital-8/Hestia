import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makePlanta, makeWall, wallThicknessOf, type CurtainSpec, type WallType } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { cobre } from '../vegetacao/desenho2d/recorte.ts';
import { frenteDaVegetacao } from './vegetacaoFrente.ts';
import { buildPlanDrawListPapel } from './build.ts';
import { LIGHT } from './types.ts';

// Árvore junto de parede: o que a parede tapa da copa tem a espessura real dela, na parede comum e na cortina (cuja
// camada-sombra não é a espessura).

const grade: CurtainSpec = {
  depth: 0.4,
  u: { mode: 'fixedNumber', count: 4 },
  v: { mode: 'fixedNumber', count: 2 },
  mullions: {
    interiorVertical: 'mul_ret_50x100', interiorHorizontal: 'mul_ret_50x100', borderStart: 'mul_ret_50x100', borderEnd: 'mul_ret_50x100',
    borderBottom: 'mul_ret_50x100', borderTop: 'mul_ret_50x100', corner: null, joinPriority: 'vertical',
  },
  defaultPanelTypeId: 'pnl_vidro_10',
};

function cena(cortina: boolean): { s: ProjectStore; tipo: WallType } {
  const s = new ProjectStore(createEmptyProject());
  const comum = s.project.wallTypes.wt_alv14!;
  if (cortina) s.exec({ type: 'upsertWallType', wallType: { ...comum, id: 'wt_ct', name: 'Cortina teste', family: 'curtain', curtain: grade, layers: [], strips: [], wrapInserts: 'none', wrapEnds: 'none' } });
  const typeId = cortina ? 'wt_ct' : 'wt_alv14';
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 3, y: 1.5 }, altura: 6, copa: 4 }) });
  return { s, tipo: s.project.wallTypes[typeId]! };
}

describe('árvore junto de parede', () => {
  for (const cortina of [false, true]) {
    it(`parede ${cortina ? 'cortina' : 'comum'}: esconde a faixa da espessura real e os traços não a atravessam`, () => {
      const { s, tipo } = cena(cortina);
      const meia = wallThicknessOf(tipo) / 2;
      expect(meia).toBeGreaterThan(0.05);
      const frente = frenteDaVegetacao(s.project, 'lv_0')({ x: 3, y: 1.5 });
      const tapa = (y: number): boolean => frente.some((o) => cobre(o, 3, y));
      expect(tapa(meia - 0.01)).toBe(true);
      expect(tapa(-meia + 0.01)).toBe(true);
      expect(tapa(meia + 0.01)).toBe(false);

      const copa = buildPlanDrawListPapel({
        project: s.project, levelId: 'lv_0', resolved: resolveLevel(s.project, 'lv_0'), below: null, preview: [], inference: null,
        viewport: { cx: 3, cy: 0, zoom: 100, width: 1200, height: 900 }, theme: LIGHT, dark: false, showGrid: false, selection: [], hover: null, modelOnly: true,
      }).fills.filter((f) => f.doPapel);
      expect(copa.length).toBeGreaterThan(0);
    });
  }
});
