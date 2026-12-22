import { describe, expect, it } from 'vitest';
import { multiArea } from '@hestia/geom';
import { createEmptyProject, familiaDaBiblioteca, makeWall, ProjectStore, type Component, type Project } from '@hestia/model';
import { resolveLevel } from './resolve.ts';
import { quantifyLevel } from './quantities.ts';
import { computeSection } from './section.ts';
import { projectIssues } from './projectIssues.ts';

const CAIXA = 'fam_caixa_4x2';

function caixa(id: string, extra: Partial<Component> = {}): Omit<Component, 'order'> {
  return {
    id, kind: 'component', familyId: CAIXA, typeId: null, levelId: 'lv_0',
    x: 2.05, y: 0.092, z: 0, rotation: Math.PI, mirrored: false, mark: id,
    hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: 0 },
    ...extra,
  };
}

function projeto(comCaixa = true, extra: Partial<Component> = {}): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
  s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(CAIXA)!) });
  if (comCaixa) s.exec({ type: 'addComponent', component: caixa('c1', extra) });
  return s;
}

describe('vão de componente hospedado: planta, corte, quantitativos e avisos', () => {
  it('planta: o corte na altura do vão abre o nicho no contorno e na hachura; fora da altura nada muda', () => {
    const sem = resolveLevel(projeto(false).project, 'lv_0', undefined, { cutZ: 0.325 });
    const com = resolveLevel(projeto(true).project, 'lv_0', undefined, { cutZ: 0.325 });
    const areaSem = sem.walls.w1!.layers.reduce((s, l) => s + multiArea(l.cut), 0);
    const areaCom = com.walls.w1!.layers.reduce((s, l) => s + multiArea(l.cut), 0);
    expect(areaSem).toBeCloseTo(4 * 0.184, 6);
    // Caixa 4×2 em pé (50 × 100 × 50 mm): em planta o vão tem largura 0,05 x profundidade 0,05 m.
    expect(areaSem - areaCom).toBeCloseTo(0.05 * 0.05, 7);
    expect(multiArea(sem.clusters[0]!.silhouette) - multiArea(com.clusters[0]!.silhouette)).toBeCloseTo(0.05 * 0.05, 7);

    const alto = resolveLevel(projeto(true).project, 'lv_0', undefined, { cutZ: 1.2 });
    expect(alto.walls.w1!.vaosComponente).toHaveLength(1);
    const areaAlto = alto.walls.w1!.layers.reduce((s, l) => s + multiArea(l.cut), 0);
    expect(areaAlto).toBeCloseTo(areaSem, 7);
  });

  it('corte: o nicho aparece em seção (a parede perde 0,05 de profundidade x 0,10 m de altura)', () => {
    const sem = computeSection(projeto(false).project, { a: { x: 2.025, y: -1 }, b: { x: 2.025, y: 4 }, depth: 5 }, ['lv_0']);
    const com = computeSection(projeto(true).project, { a: { x: 2.025, y: -1 }, b: { x: 2.025, y: 4 }, depth: 5 }, ['lv_0']);
    const areaCorte = (s: typeof sem) => s.cut.reduce((acc, r) => acc + multiArea(r.polygons), 0);
    expect(areaCorte(sem)).toBeCloseTo(4 * 0 + 0.184 * 3, 5);
    expect(areaCorte(sem) - areaCorte(com)).toBeCloseTo(0.05 * 0.1, 7);
    expect(com.cut.some((r) => r.sources.some((o) => o.wallId === 'w1'))).toBe(true);
  });

  it('quantitativos: desconta o volume do vão (0,10 x 0,05 x 0,05 = 0,00025 m³)', () => {
    const sem = quantifyLevel(projeto(false).project, resolveLevel(projeto(false).project, 'lv_0'));
    const p = projeto(true).project;
    const com = quantifyLevel(p, resolveLevel(p, 'lv_0'));
    expect(sem.walls[0]!.volume - com.walls[0]!.volume).toBeCloseTo(0.1 * 0.05 * 0.05, 8);
    expect(sem.walls[0]!.grossVolume - com.walls[0]!.grossVolume).toBeCloseTo(0.1 * 0.05 * 0.05, 8);
    expect(sem.volumeByMaterial.mat_tinta! - com.volumeByMaterial.mat_tinta!).toBeGreaterThan(0);
  });

  it('só vale hospedado na parede; solto não abre vão nem altera a parede', () => {
    const s = projeto(true);
    const c = s.project.elements.c1!;
    s.exec({ type: 'updateComponent', id: 'c1', patch: { x: 8, y: 8, hospedeiro: undefined } });
    const rw = resolveLevel(s.project, 'lv_0').walls.w1!;
    expect(rw.vaosComponente).toBeUndefined();
    const q = quantifyLevel(s.project, resolveLevel(s.project, 'lv_0')).walls[0]!;
    expect(q.volume).toBeCloseTo(4 * 0.184 * 3, 6);
    expect(c).toBeDefined();
  });

  it('profundidade maior que a espessura: recorta até o fundo e avisa "vão atravessa a parede"', () => {
    const p = projeto(true, { values: { P: 300 } });
    const rw = resolveLevel(p.project, 'lv_0').walls.w1!;
    const vao = rw.vaosComponente![0]!;
    expect(vao.profundidade).toBeCloseTo(0.3, 6);
    expect(vao.espessuraParede).toBeCloseTo(0.184, 6);
    expect(vao.atravessaParede).toBe(true);
    expect(vao.volumeNaParede).toBeCloseTo(0.1 * 0.05 * 0.184, 8);
    const issues = projectIssues(p.project);
    const aviso = issues.find((i) => i.code === 'vao-atravessa-parede');
    expect(aviso).toBeDefined();
    expect(aviso!.message).toContain('atravessa a parede');
    expect(aviso!.ids).toEqual(['c1', 'w1']);
  });

  it('aviso de parede curva e inclinada é claro, sem recorte silencioso', () => {
    const base = createEmptyProject();
    const familia = structuredClone(familiaDaBiblioteca(CAIXA)!);
    const p: Project = {
      ...base,
      componentFamilies: { [familia.id]: familia },
      elements: {
        w1: { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3, sag: 0.5, tilt: 10 }), order: 1 },
        c1: { ...caixa('c1'), order: 2 },
      },
    };
    const rw = resolveLevel(p, 'lv_0').walls.w1!;
    expect(rw.vaosComponente?.[0]?.naoRecortado).toBe('parede-curva-inclinada');
    const issues = projectIssues(p, 'pt');
    expect(issues.some((i) => i.code === 'vao-parede-curva-inclinada')).toBe(true);
  });
});
