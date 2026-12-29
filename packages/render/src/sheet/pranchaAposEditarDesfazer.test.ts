import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { ativarKernelExperimental } from '@hestia/geom';
import { migrateProject, ProjectStore, type Project } from '@hestia/model';
import { buildSheetLayers } from './build.ts';

function carregarMedia(): Project {
  const raw = JSON.parse(gunzipSync(readFileSync('tests/fixtures/cenas/media.hestia.json.gz')).toString('utf8'));
  return migrateProject(raw);
}

function assinaturaCamadas(layers: NonNullable<ReturnType<typeof buildSheetLayers>>) {
  return layers.layers.map((ly) => {
    const p0 = ly.parts.paths[0]?.pts[0];
    const pN = ly.parts.paths[ly.parts.paths.length - 1]?.pts[0];
    return {
      id: ly.id,
      fills: ly.parts.fills.length,
      paths: ly.parts.paths.length,
      texts: ly.parts.texts.length,
      p0: p0 ? [Math.round(p0.x * 1e4), Math.round(p0.y * 1e4)] : null,
      pN: pN ? [Math.round(pN.x * 1e4), Math.round(pN.y * 1e4)] : null,
    };
  });
}

describe('prancha A-201 Cortes (media) apos editar e desfazer', () => {
  beforeAll(async () => {
    const bytes = readFileSync('packages/geom/assets/geom_wasm.wasm');
    await ativarKernelExperimental({
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }, 30_000);

  it('mantem os 4 cortes preenchidos e identicos apos mover 1 parede, desfazer e reabrir', () => {
    const p = carregarMedia();
    const sh = (p.sheets ?? []).find((s) => s.id === 'sh_2');
    expect(sh).toBeDefined();
    expect(sh!.viewports.length).toBe(4);

    const antes = buildSheetLayers(p, 'sh_2', 'pt');
    expect(antes).not.toBeNull();
    const sigAntes = assinaturaCamadas(antes!);
    for (const s of sigAntes) {
      expect(s.paths).toBeGreaterThan(0);
      expect(s.fills).toBeGreaterThan(0);
    }

    const alvo = Object.values(p.elements).find((e) => e.kind === 'wall');
    expect(alvo).toBeDefined();
    const store = new ProjectStore(p);
    store.exec({ type: 'transform', ids: [alvo!.id], transform: { kind: 'translate', d: { x: 0.25, y: 0 } } });
    store.undo();

    const depois = buildSheetLayers(store.project, 'sh_2', 'pt');
    expect(depois).not.toBeNull();
    const sigDepois = assinaturaCamadas(depois!);
    expect(sigDepois).toEqual(sigAntes);
  }, 60_000);
});
