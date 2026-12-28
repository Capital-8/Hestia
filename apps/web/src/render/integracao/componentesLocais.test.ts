import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { migrateProject, type Component, type Project } from '@hestia/model';
import type { SceneEntity } from '@hestia/plugin-api';
import { ExtratorDeGeometria } from './geometriaCena.ts';
import { definirInstanciasComponentes, extrairComponentesLocais } from './componentesLocais.ts';
import { buildSceneContent } from '../../plugins/sceneExport.ts';
import { CacheExtracaoCena } from '../../plugins/cacheExtracaoCena.ts';

const RAIZ = resolve(__dirname, '../../../../..');

function xf(m: readonly number[], x: number, y: number, z: number): [number, number, number] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

function projetoComComponentesRepetidos(): Project {
  const base = migrateProject(JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')) as never);
  const cadeira = Object.values(base.elements).find((e): e is Component => e.kind === 'component' && e.familyId === 'fam_cadeira')!;
  return {
    ...base,
    elements: {
      c1: { ...cadeira, id: 'c1', x: 1, y: 2, z: 0, rotation: 0, mirrored: false },
      c2: { ...cadeira, id: 'c2', x: 5, y: 3, z: 0, rotation: Math.PI / 3, mirrored: false },
      c3: { ...cadeira, id: 'c3', x: 8, y: 4, z: 0, rotation: Math.PI / 2, mirrored: true },
    },
  };
}

function makePlaca(levelId: string): Component {
  return {
    id: 'placa',
    kind: 'component',
    familyId: 'fam_inc_placa_extintor',
    typeId: null,
    levelId,
    x: 0,
    y: 0,
    z: 1.5,
    rotation: 0,
    mirrored: false,
    values: {},
    mark: '',
    order: 999,
  };
}

function bboxMundo(e: SceneEntity): [number, number, number, number, number, number] {
  const m = e.mesh!;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < m.positions.length; i += 3) {
    const [x, y, z] = xf(e.transform, m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

afterEach(() => {
  definirInstanciasComponentes(true);
});

describe('componentesLocais (Bloco 2)', () => {
  it('reaproveita a mesma malha e hash entre instâncias repetidas (normal, rotacionada e espelhada) com paridade <= 0,01 mm', () => {
    const p = projetoComComponentesRepetidos();

    definirInstanciasComponentes(false);
    const extOld = new ExtratorDeGeometria();
    const mOld = extOld.extrair(p, []);
    const oldContent = buildSceneContent(p, null, { catalogo: null, base: '', procedurais: false }, false, {}, undefined, new CacheExtracaoCena(), mOld, extOld.ultimosTransforms);
    extOld.limpar();

    definirInstanciasComponentes(true);
    const extNew = new ExtratorDeGeometria();
    const mNew = extNew.extrair(p, []);
    const newContent = buildSceneContent(p, null, { catalogo: null, base: '', procedurais: false }, false, {}, undefined, new CacheExtracaoCena(), mNew, extNew.ultimosTransforms);
    extNew.limpar();

    const c1 = newContent.entities.find((e) => e.id === 'c1')!;
    const c2 = newContent.entities.find((e) => e.id === 'c2')!;
    const c3 = newContent.entities.find((e) => e.id === 'c3')!;
    expect(c1.mesh!.hash).toBe(c2.mesh!.hash);
    expect(c1.mesh!.hash).toBe(c3.mesh!.hash);
    expect(c1.transform).not.toEqual(c2.transform);
    expect(c3.transform[0]! * c3.transform[5]! - c3.transform[1]! * c3.transform[4]!).toBeLessThan(0);

    for (const id of ['c1', 'c2', 'c3']) {
      const a = oldContent.entities.find((e) => e.id === id)!;
      const b = newContent.entities.find((e) => e.id === id)!;
      expect(b.mesh!.indexCount).toBe(a.mesh!.indexCount);
      const ba = bboxMundo(a);
      const bb = bboxMundo(b);
      for (let k = 0; k < 6; k++) {
        expect(Math.abs(ba[k]! - bb[k]!)).toBeLessThanOrEqual(1e-5);
      }
    }
  });

  it('respeita elementos ocultos e ignora placas paramétricas', () => {
    const p = projetoComComponentesRepetidos();
    p.elements.placa = makePlaca(p.levels[0]!.id);
    const res = extrairComponentesLocais(p, new Set(['c2']));
    expect(res.meshes.has('c1')).toBe(true);
    expect(res.meshes.has('c2')).toBe(false);
    expect(res.meshes.has('c3')).toBe(true);
    expect(res.meshes.has('placa')).toBe(false);
  });
});
