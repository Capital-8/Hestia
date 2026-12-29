import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ativarKernelExperimental } from '@hestia/geom';
import { migrateProject, type Project } from '@hestia/model';
import * as floorsMod from './floors.ts';
import { esvaziarCacheDeJuncao, junctionLevel, junctionLevelTs } from './junctionLevel.ts';

function carregarCena(nome: 'pequena' | 'media' | 'muito-grande'): Project {
  const raw = JSON.parse(gunzipSync(readFileSync(`tests/fixtures/cenas/${nome}.hestia.json.gz`)).toString('utf8'));
  return migrateProject(raw);
}

describe('poda conservadora por faixa de cota em levelCutterSet', () => {
  beforeAll(async () => {
    const bytes = readFileSync('packages/geom/assets/geom_wasm.wasm');
    await ativarKernelExperimental({
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }, 30_000);

  it('ao resolver a juncao de lv_0 em muito-grande nao resolve pavimentos distantes', () => {
    const p = carregarCena('muito-grande');
    esvaziarCacheDeJuncao();
    const spy = vi.spyOn(floorsMod, 'resolveFloors');
    try {
      const lv0 = p.levels[0]!.id;
      const j = junctionLevel(p, lv0);
      expect(j.levelId).toBe(lv0);
      const resolvidos = new Set(spy.mock.calls.map((c) => c[1]));
      expect(resolvidos.has(lv0)).toBe(true);
      expect(resolvidos.has(p.levels[p.levels.length - 1]!.id)).toBe(false);
      expect(resolvidos.size).toBeLessThan(p.levels.length);
    } finally {
      spy.mockRestore();
    }
  }, 30_000);

  it.each(['pequena', 'media', 'muito-grande'] as const)(
    'paridade: junctionLevel e junctionLevelTs dao o mesmo resultado (%s)',
    (cena) => {
      const p = carregarCena(cena);
      const lv0 = p.levels[0]!.id;
      esvaziarCacheDeJuncao();
      const a = junctionLevel(p, lv0);
      const b = junctionLevelTs(p, lv0);
      expect(a.elements.size).toBe(b.elements.size);
      expect(a.walls.size).toBe(b.walls.size);
      for (const [id, el] of a.elements) {
        const eb = b.elements.get(id);
        expect(eb?.cut).toBe(el.cut);
        expect(eb?.layers.length).toBe(el.layers.length);
      }
      for (const [id, w] of a.walls) {
        const wb = b.walls.get(id);
        expect(wb?.cut).toBe(w.cut);
        expect(wb?.bands.size).toBe(w.bands.size);
      }
    },
    60_000,
  );
});
