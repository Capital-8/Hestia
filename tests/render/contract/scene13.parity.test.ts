/**
 * Contrato `render-scene/1.3` (aditivo): paridade TS×Rust. Lê o mesmo `fixtures/scene-lights-1.3.json` que
 * `crates/render/render-core/tests/contrato_13.rs` e exige os mesmos `código:campo` de recusa, o mesmo conjunto de
 * avisos `feature_parsed_not_rendered` e a mesma aceitação. `CONTRATO-CENA §3.4`, `§3.6`, `§6.2`.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyDelta,
  sceneFeatureTags,
  validateSceneLight,
  validateSceneLights,
  validateSceneMaterial133,
  type SceneLight,
  type SceneMaterial,
  type SceneSnapshot,
} from '@hestia/plugin-api';

const FIXTURE = JSON.parse(
  readFileSync(new URL('./fixtures/scene-lights-1.3.json', import.meta.url), 'utf8'),
) as {
  base: { textures: Array<{ id: string }> };
  casosLuz: Array<{ nome: string; lights: SceneLight[]; esperado: 'ok' | { code: string; field: string } }>;
  casosMaterial: Array<{ nome: string; materials: SceneMaterial[]; esperado: 'ok' | { code: string; field: string } }>;
  snapshotComLuzes: { lights: SceneLight[]; materials: SceneMaterial[]; featuresEsperadas: string[] };
};

const textureIds = new Set(FIXTURE.base.textures.map((t) => t.id));
const emParChave = (issues: Array<{ code: string; field: string }>) => issues.map((i) => `${i.code}:${i.field}`);

describe('contrato 1.3 — paridade com o Rust (mesmo fixture)', () => {
  it.each(FIXTURE.casosLuz.map((c) => [c.nome, c] as const))('luz: %s', (_nome, caso) => {
    const achados = emParChave(validateSceneLights(caso.lights));
    if (caso.esperado === 'ok') expect(achados).toEqual([]);
    else expect(achados).toEqual([`${caso.esperado.code}:${caso.esperado.field}`]);
  });

  it.each(FIXTURE.casosMaterial.map((c) => [c.nome, c] as const))('material: %s', (_nome, caso) => {
    const achados = caso.materials.flatMap((m) => validateSceneMaterial133(m, textureIds));
    const chaves = emParChave(achados);
    if (caso.esperado === 'ok') expect(chaves).toEqual([]);
    else expect(chaves).toEqual([`${caso.esperado.code}:${caso.esperado.field}`]);
  });

  it('snapshot com luzes, slots novos e mask é aceito e só marca features (uma por tipo)', () => {
    const { lights, materials, featuresEsperadas } = FIXTURE.snapshotComLuzes;
    expect(validateSceneLights(lights)).toEqual([]);
    expect(materials.flatMap((m) => validateSceneMaterial133(m, textureIds))).toEqual([]);
    expect(sceneFeatureTags(materials, lights)).toEqual(featuresEsperadas);
  });

  it('cena sem luz e sem campos novos não marca feature nenhuma (hash antigo preservado no Rust)', () => {
    expect(sceneFeatureTags([{ id: 'm', name: 'm', color: '#ffffff', gloss: 0.5, opacity: 1 }], [])).toEqual([]);
  });
});

describe('contrato 1.3 — casos que o fixture não representa em JSON', () => {
  const luzBase: SceneLight = {
    id: 'l_1',
    kind: 'point',
    position: { x: 0, y: 0, z: 3 },
    color: '#ffffff',
    intensity: 800,
    unit: 'cd',
    castShadow: false,
  };

  it('intensidade NaN é erro (o Rust cobre o mesmo caso em teste unitário)', () => {
    const issues = validateSceneLight({ ...luzBase, intensity: Number.NaN });
    expect(emParChave(issues)).toEqual(['invalid_scene:lights.intensity']);
  });

  it('intensidade negativa é erro', () => {
    expect(emParChave(validateSceneLight({ ...luzBase, intensity: -1 }))).toEqual(['invalid_scene:lights.intensity']);
  });

  it('direção NaN é erro', () => {
    const spot = { ...luzBase, kind: 'spot', direction: { x: Number.NaN, y: 0, z: -1 }, innerConeDeg: 10, outerConeDeg: 30 };
    expect(emParChave(validateSceneLight(spot))).toEqual(['invalid_scene:lights.direction']);
  });

  it('emissivo com intensidade NaN é erro', () => {
    const m = { id: 'm', color: '#000000', gloss: 0.2, opacity: 1, emissive: { color: '#ffaa00', intensity: Number.NaN } };
    expect(emParChave(validateSceneMaterial133(m))).toEqual(['invalid_scene:materials.emissive.intensity']);
  });

  it('id duplicado no mesmo snapshot é erro', () => {
    expect(emParChave(validateSceneLights([luzBase, { ...luzBase, position: { x: 1, y: 0, z: 3 } }]))).toEqual(['invalid_scene:lights.id']);
  });

  it('limite de luzes do desktop: 4097 luzes passam do limite', () => {
    const muitas = Array.from({ length: 4097 }, (_, i) => ({ ...luzBase, id: `l_${i}` }));
    expect(emParChave(validateSceneLights(muitas))).toEqual(['unsupported_feature:lights']);
  });
});

describe('contrato 1.3 — lado do plugin guarda luzes no delta', () => {
  it('light.add e light.remove alteram o snapshot local; sem luz o formato antigo fica igual', () => {
    const snap = {
      projectId: 'p', projectName: 'p', revision: 1, units: { length: 'm', angle: 'rad' }, axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
      entities: [], materials: [], textures: [], camera: {}, overrides: {},
    } as unknown as SceneSnapshot;
    const luz: SceneLight = { id: 'l_1', kind: 'point', position: { x: 0, y: 0, z: 3 }, color: '#ffffff', intensity: 800, unit: 'cd', castShadow: false };
    const comLuz = applyDelta(snap, { baseRevision: 1, revision: 2, ops: [{ op: 'light.add', light: luz }] });
    expect(comLuz).not.toBe('resync');
    if (comLuz === 'resync') return;
    expect(comLuz.lights).toEqual([luz]);
    const semLuz = applyDelta(comLuz, { baseRevision: 2, revision: 3, ops: [{ op: 'light.remove', id: 'l_1' }] });
    expect(semLuz).not.toBe('resync');
    if (semLuz === 'resync') return;
    expect(semLuz.lights).toEqual([]);
    const semCampo = applyDelta(snap, { baseRevision: 1, revision: 2, ops: [{ op: 'material.remove', id: 'x' }] });
    expect(semCampo).not.toBe('resync');
    if (semCampo !== 'resync') expect('lights' in semCampo).toBe(false);
  });
});
