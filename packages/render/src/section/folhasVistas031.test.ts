import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeSection, cotasVerticaisSecao } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeLevel, makeRoom, makeWall, sectionAnnotationsOf } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList } from './build.ts';

/** A-05/A-06: cotas verticais e nomes de ambiente nas vistas, gerados pelas ferramentas do programa. */
describe('folhas A-05/A-06: cotas verticais e nomes de ambiente', () => {
  it('o gerador usa a ação cotas.secao nos cortes e nas fachadas e etiqueta os ambientes nos cortes', () => {
    const fonte = readFileSync(new URL('../../../../tools/vitrine/documentacao.mts', import.meta.url), 'utf8');
    expect(fonte).toMatch(/acao\('cotas\.secao',\s*\{\s*sectionId:\s*V_A/);
    expect(fonte).toMatch(/acao\('cotas\.secao',\s*\{\s*sectionId:\s*V_B/);
    expect(fonte).toMatch(/for \(const role of \['south', 'north'\]\) await acao\('cotas\.secao',\s*\{\s*sectionId:\s*fachada\(role\)/);
    expect(fonte).toMatch(/for \(const id of \[V_A, V_B\]\) nomesDosAmbientesNoCorte\(id\)/);
    expect(fonte).toContain("format: '{name}'");
    expect(fonte).toMatch(/sectionId:\s*viewId/);
  });

  it('a vista desenha as duas cadeias de cota e o nome do ambiente como anotações da própria vista', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w0', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
    store.exec({ type: 'addOpening', opening: { id: 'j1', kind: 'window', typeId: 'ot_j120', hostId: 'w1', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    store.exec({ type: 'addRoom', room: makeRoom({ id: 'amb', levelId: 'lv_0', name: 'Sala', number: '', point: { x: 2, y: 1 } }) });
    const view = { id: 'corte', name: 'Corte', kind: 'section' as const, a: { x: 0, y: -2 }, b: { x: 4, y: -2 }, depth: 6 };
    store.exec({ type: 'addView', view });
    store.exec({ type: 'upsertTagFamily', family: { id: 'tf_amb', name: 'Nome de ambiente', format: '{name}', shape: 'none', textMm: 2.4, fill: true } });
    for (const d of cotasVerticaisSecao(store.project, view, { escala: 50, lado: 'direita' })) {
      store.exec({ type: 'addDimension', levelId: 'lv_0', sectionId: 'corte', dimension: d });
    }
    store.exec({
      type: 'addTag', levelId: 'lv_0', sectionId: 'corte',
      item: { id: 'tag_amb', hostId: 'amb', at: { x: 2, y: 1.3 }, property: 'name', familyId: 'tf_amb', orientation: 'horizontal', leader: false },
    });
    const p = store.project;
    const v = p.views.find((x) => x.id === 'corte')!;
    const section = computeSection(p, { a: v.a, b: v.b, depth: v.depth });
    const draw = buildSectionDrawList({
      project: p, section, viewport: { cx: 2, cy: 1.5, zoom: 60, width: 800, height: 600 }, theme: LIGHT, dark: false, showGrid: false,
      annotations: sectionAnnotationsOf(v), view: v,
    });
    expect(sectionAnnotationsOf(v).dimensions.some((d) => d.id.includes('-niveis-'))).toBe(true);
    expect(sectionAnnotationsOf(v).dimensions.some((d) => d.id.includes('-vaos-'))).toBe(true);
    expect(draw.labels.some((l) => l.text === 'Sala')).toBe(true);
    // A cadeia de níveis mede 3,00 m entre os dois pavimentos.
    expect(draw.labels.some((l) => /3,00/.test(l.text))).toBe(true);
  });
});
