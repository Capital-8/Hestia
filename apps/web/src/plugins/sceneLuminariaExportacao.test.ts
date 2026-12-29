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
import { snapshotParaOFio } from '../render/session/malhasCompartilhadas.ts';

const FAMILIA = 'fam_luz_spot_embutir';

/** Projeto pelo caminho do app: família no projeto e `quantidade` spots no mesmo lugar (peças iguais). */
function projeto(quantidade: number): Project {
  const store = new ProjectStore(createEmptyProject('luz-export'));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(FAMILIA)!) });
  for (let i = 0; i < quantidade; i++) {
    store.exec({
      type: 'addComponent',
      component: {
        id: `spot${i}`,
        kind: 'component',
        familyId: FAMILIA,
        typeId: null,
        levelId: 'lv_0',
        x: 2,
        y: 1,
        z: 2.7,
        rotation: 0,
        mirrored: false,
        mark: `L${i}`,
      },
    });
  }
  return migrateProject(JSON.parse(JSON.stringify(store.project)));
}

type ComTauri = typeof globalThis & { __TAURI_INTERNALS__?: { invoke?: (comando: string, args?: Record<string, unknown>) => Promise<unknown> } };

afterEach(() => {
  delete (globalThis as ComTauri).__TAURI_INTERNALS__;
  limparCacheCenaHost();
});

describe('cena exportada da luminária: detalhe, geometria compartilhada, emissivo e textura', () => {
  for (const quantidade of [1, 1000]) {
    it(`${quantidade} spot(s): malha detalhada com difusor emissivo e textura, geometria compartilhada entre iguais`, () => {
      (globalThis as ComTauri).__TAURI_INTERNALS__ = { invoke: async () => undefined };
      const cena = montarCenaDoProjeto(projeto(quantidade), {
        camera: cameraInicial(null),
        revision: 1,
        projectId: `prj-luz-export-${quantidade}`,
      });
      const spots = cena.entities.filter((e) => e.id.startsWith('spot'));
      expect(spots).toHaveLength(quantidade);
      for (const e of spots) {
        expect(e.mesh).toBeTruthy();
        expect(e.mesh!.indexCount).toBeGreaterThan(100);
        const grupos = e.mesh!.groups.map((g) => g.materialId);
        expect(grupos[0]).toBe('comp_aluminio');
        expect(grupos[1]).toMatch(/^comp_vidro_incolor~lum_/);
        const difusor = cena.materials.find((m) => m.id === grupos[1]);
        expect(difusor?.emissive).toEqual({ color: '#ffb96e', intensity: 18 });
        expect(difusor?.textures?.some((t) => t.slot === 'color')).toBe(true);
        const ids = new Set(cena.textures.map((t) => t.id));
        for (const t of difusor?.textures ?? []) expect(ids.has(t.textureId), `${difusor!.id} -> ${t.textureId}`).toBe(true);
      }
      // Peças iguais: uma única geometria (mesmo hash); no fio, as repetidas vão só pelo hash (`shared`).
      expect(new Set(spots.map((e) => e.mesh!.hash)).size).toBe(1);
      if (quantidade > 1) {
        const fio = snapshotParaOFio(cena);
        const spotsFio = fio.entities.filter((e) => e.id.startsWith('spot'));
        expect(spotsFio[0]!.mesh!.shared).toBeUndefined();
        expect(spotsFio.slice(1).every((e) => e.mesh!.shared === true && e.mesh!.positions.length === 0)).toBe(true);
      }
    }, 120_000);
  }
});
