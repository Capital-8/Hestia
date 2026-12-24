import { afterEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  migrateProject,
  type Project,
} from '@hestia/model';
import { cameraInicial } from '../render/camera/orbit.ts';
import { limparCacheCenaHost, montarCenaDoProjeto } from '../render/integracao/cenaHost.ts';

const FAMILIA = 'fam_luz_spot_embutir';

/** Projeto pelo caminho do app: família no projeto e instância no nível 0. */
function projeto(): Project {
  const store = new ProjectStore(createEmptyProject('luz-lod'));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(FAMILIA)!) });
  store.exec({
    type: 'addComponent',
    component: {
      id: 'spot',
      kind: 'component',
      familyId: FAMILIA,
      typeId: null,
      levelId: 'lv_0',
      x: 2,
      y: 1,
      z: 2.7,
      rotation: 0,
      mirrored: false,
      mark: 'L1',
    },
  });
  return migrateProject(JSON.parse(JSON.stringify(store.project)));
}

type ComTauri = typeof globalThis & { __TAURI_INTERNALS__?: { invoke?: (comando: string, args?: Record<string, unknown>) => Promise<unknown> } };

afterEach(() => {
  delete (globalThis as ComTauri).__TAURI_INTERNALS__;
  limparCacheCenaHost();
});

describe('caminho real da cena: luminária acesa com material emissivo e textura', () => {
  it('montarCenaDoProjeto entrega o spot detalhado, difusor emissivo e a textura referenciada presente', () => {
    // Caminho do desktop (onde o armazém grava as texturas procedurais).
    (globalThis as ComTauri).__TAURI_INTERNALS__ = { invoke: async () => undefined };
    const cena = montarCenaDoProjeto(projeto(), { camera: cameraInicial(null), revision: 1, projectId: 'prj-luz-lod' });
    const entidade = cena.entities.find((e) => e.id === 'spot');
    expect(entidade?.mesh).toBeTruthy();
    const grupos = entidade!.mesh!.groups.map((g) => g.materialId);
    expect(grupos).toEqual(['comp_aluminio', 'comp_vidro_incolor~lum_ffb96e_18.00']);
    expect(entidade!.mesh!.indexCount).toBeGreaterThan(100);
    const difusor = cena.materials.find((m) => m.id === grupos[1]);
    expect(difusor?.emissive).toEqual({ color: '#ffb96e', intensity: 18 });
    expect(difusor?.textures?.some((t) => t.slot === 'color')).toBe(true);
    const ids = new Set(cena.textures.map((t) => t.id));
    for (const t of difusor?.textures ?? []) expect(ids.has(t.textureId), `${difusor!.id} -> ${t.textureId}`).toBe(true);
  });
});
