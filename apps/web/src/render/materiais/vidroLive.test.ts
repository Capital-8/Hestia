import { describe, expect, it } from 'vitest';
import { createEmptyProject, type Material } from '@hestia/model';
import { RENDER_CONTRACT, SCENE_AXES, SCENE_UNITS, type SceneSnapshot } from '@hestia/plugin-api';
import { converterMaterialParaScene, expandirMateriaisParaScene } from './paraSceneMaterial.ts';

function vidroBase(extra: Partial<Material> = {}): Material {
  return {
    id: 'mat_vidro',
    name: 'Vidro temperado',
    category: 'glass',
    color: '#2090d0',
    hatch: 'none',
    opacity: 0.65,
    gloss: 0.94,
    cost: 0,
    unit: 'm2',
    aparencia: { cor: '#2090d0', opacidade: 0.65, ior: 1.72 },
    ...extra,
  };
}

describe('vidro ao vivo (paraSceneMaterial)', () => {
  it('propaga cor, opacidade, brilho e ior customizado para SceneMaterial', () => {
    const projeto = createEmptyProject('Vidro');
    const vidro = vidroBase();
    const res = converterMaterialParaScene(projeto, vidro, { desktop: false });
    expect(res).not.toBeNull();
    expect(res!.material.opacity).toBeCloseTo(0.65, 3);
    expect(res!.material.ior).toBeCloseTo(1.72, 3);
    expect(res!.material.color.toLowerCase()).toBe('#2090d0');
  });

  it('expande atualizacao ao vivo para variantes na cena (#ds, #nu, alvos extras)', () => {
    const projeto = createEmptyProject('VidroCena');
    const vidro = vidroBase({
      color: '#c44536',
      opacity: 0.8,
      aparencia: { cor: '#c44536', opacidade: 0.8, ior: 1.6 },
    });
    const cena: SceneSnapshot = {
      contract: RENDER_CONTRACT,
      projectId: 'projeto:VidroCena',
      projectName: 'VidroCena',
      revision: 1,
      units: SCENE_UNITS,
      axes: SCENE_AXES,
      sceneHash: { algo: 'sha256', value: '0'.repeat(64) },
      entities: [],
      materials: [
        { id: 'mat_vidro', name: 'Vidro', color: '#70b0d0', gloss: 0.95, opacity: 0.3 },
        { id: 'mat_vidro#ds', name: 'Vidro', color: '#70b0d0', gloss: 0.95, opacity: 0.3, doubleSided: true },
        { id: 'mat_vidro#smoke', name: 'Fume', color: '#303030', gloss: 0.95, opacity: 0.5 },
      ],
      textures: [],
      camera: {
        projection: 'perspective',
        position: { x: 0, y: 2, z: 5 },
        target: { x: 0, y: 1, z: 0 },
        up: { x: 0, y: 1, z: 0 },
        fovY: 45,
        orthoHeight: 0,
        near: 0.1,
        far: 1000,
      },
      terrain: { planeFallback: { color: '#9d9c96', roughness: 0.95 } },
      overrides: {},
    };

    const lote = expandirMateriaisParaScene(projeto, vidro, cena, { desktop: false, idsAlvo: ['c:jan1#vidro'] });
    expect(lote).not.toBeNull();
    const porId = new Map(lote!.materials.map((m) => [m.id, m]));
    expect(porId.get('mat_vidro')?.opacity).toBeCloseTo(0.8, 3);
    expect(porId.get('mat_vidro')?.ior).toBeCloseTo(1.6, 3);
    expect(porId.get('mat_vidro')?.color.toLowerCase()).toBe('#c44536');
    expect(porId.get('mat_vidro#ds')?.doubleSided).toBe(true);
    expect(porId.get('mat_vidro#ds')?.opacity).toBeCloseTo(0.8, 3);
    expect(porId.get('mat_vidro#smoke')?.opacity).toBeCloseTo(0.8, 3);
    expect(porId.get('c:jan1#vidro')?.opacity).toBeCloseTo(0.8, 3);
    expect(porId.get('c:jan1#vidro')?.ior).toBeCloseTo(1.6, 3);
  });
});
