import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makePlanta, makeTrepadeira, makeWall, meshHashOf } from '@hestia/model';
import { encodeSceneSnapshotBinary, decodeBinaryMeshesFromBlob, reassembleBinaryBlob, type SceneEntity, type SceneSnapshot } from '@hestia/plugin-api';
import { conteudoDeVegetacao } from './cenaVegetacao.ts';

function entidades(): SceneEntity[] {
  const s = new ProjectStore(createEmptyProject('Contrato da vegetação'));
  for (const [i, especieId] of ['ipe_amarelo', 'ipe_amarelo', 'clusia'].entries()) {
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: `p${i}`, levelId: 'lv_0', especieId, at: { x: i * 6, y: 0 }, altura: 4, copa: 3 }) });
  }
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 5 }, b: { x: 3, y: 5 } }) });
  s.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't1', levelId: 'lv_0', hostId: 'w1', especieId: 'clusia' }) });
  return conteudoDeVegetacao(s.project).entities as unknown as SceneEntity[];
}

describe('vegetação no contrato de cena', () => {
  it('toda malha cumpre SceneMesh: ativo completo com o hash do conteúdo, planta só com a referência', () => {
    const todas = entidades();
    const ativos = todas.filter((e) => e.kind === 'vegetation_asset');
    const plantas = todas.filter((e) => e.kind === 'vegetation' || e.kind === 'vine');
    expect(ativos).toHaveLength(9);
    expect(plantas.length).toBeGreaterThan(3);
    for (const { mesh, visible } of ativos) {
      expect(visible).toBe(false);
      expect(mesh!.shared).toBeUndefined();
      expect(mesh!.positions).toHaveLength(mesh!.vertexCount * 3);
      expect(mesh!.windWeights).toHaveLength(mesh!.vertexCount * 4);
      expect(mesh!.indices).toHaveLength(mesh!.indexCount);
      expect(mesh!.hash).toBe(meshHashOf(mesh!));
    }
    const hashes = new Set(ativos.map((a) => a.mesh!.hash));
    for (const { mesh } of plantas) {
      expect(mesh).toMatchObject({ shared: true, positions: [], indices: [] });
      expect(mesh!.vertexCount).toBeGreaterThan(0);
      expect(mesh!.aabb).toHaveLength(6);
      expect(hashes.has(mesh!.hash)).toBe(true);
    }
    for (const a of ativos.filter((e) => e.id.startsWith('asset_lod0_'))) {
      const refs = [...a.name!.matchAll(/l[12]=(blake3:[0-9a-f]{64})/g)].map((m) => m[1]!);
      expect(refs).toHaveLength(2);
      for (const h of refs) expect(hashes.has(h)).toBe(true);
    }
  });

  it('o binário leva os ativos com os pesos de vento', () => {
    const snapshot = { entities: entidades() } as unknown as SceneSnapshot;
    const pacote = encodeSceneSnapshotBinary(snapshot);
    const manifesto = pacote.message.blobs![0]!;
    const blobs = new Map([[manifesto.id, reassembleBinaryBlob(pacote.frames, manifesto)]]);
    const voltaram = decodeBinaryMeshesFromBlob(pacote.message.snapshot.entities, blobs);
    for (const original of snapshot.entities.filter((e) => e.kind === 'vegetation_asset')) {
      const volta = voltaram.find((e) => e.id === original.id)!.mesh!;
      expect(volta.positions).toEqual(original.mesh!.positions);
      expect(volta.windWeights).toEqual(original.mesh!.windWeights);
    }
  });
});
