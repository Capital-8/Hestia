import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  levelElevation,
  type Component,
  type Project,
} from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { buildComponentSolids, limparCacheComponentes, planejarLodDoNivel } from './componentSolids.ts';
import { familiaElegivelLod } from './lodComponentes3d.ts';
import { ModelScene } from './scene3d.ts';

/** Projeto com instâncias do mesmo familyId no mesmo lugar (repetição que dispara o LOD simples). */
function repetidas(familyId: string, quantidade: number): Project {
  const base = createEmptyProject('lod-luminaria');
  const levelId = base.levels[0]!.id;
  const elements: Record<string, Component> = {};
  for (let i = 0; i < quantidade; i++) {
    elements[`c${i}`] = {
      id: `c${i}`,
      kind: 'component',
      familyId,
      typeId: null,
      levelId,
      order: i + 1,
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: `c${i}`,
    };
  }
  return {
    ...base,
    componentFamilies: { [familyId]: structuredClone(familiaDaBiblioteca(familyId)!) },
    elements,
  };
}

const CAMERA = (p: Project) => ({
  x: 0,
  y: 0,
  z: levelElevation(p, p.levels[0]!.id) + 14,
  fovGraus: 38,
  alturaTelaPx: 800,
});

/** Triângulos das malhas de componentes da cena 3D (faixas por elemento). */
function triangulosDaCena(ms: ModelScene): number {
  let n = 0;
  ms.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !Array.isArray(m.userData.ranges)) return;
    n += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
  });
  return n;
}

function cenaDe(p: Project, camera: { alvo: [number, number, number]; distancia: number }): ModelScene {
  const ms = new ModelScene({ instanciar: true });
  ms.orbit.target.set(...camera.alvo);
  ms.orbit.distance = camera.distancia;
  ms.orbit.apply();
  ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
  return ms;
}

afterEach(() => limparCacheComponentes());

describe('LOD simples das luminárias: dois grupos, corpo + difusor emissivo', () => {
  it('família com fonte de luz é elegível sem lista de ids; lâmpada avulsa continua elegível', () => {
    const spot = familiaDaBiblioteca('fam_luz_spot_embutir')!;
    const plafon = familiaDaBiblioteca('fam_luz_plafon')!;
    expect(familiaElegivelLod(spot, spot.id)).toBe(true);
    expect(familiaElegivelLod(plafon, plafon.id)).toBe(true);
    expect(familiaElegivelLod(undefined, 'fam_luz_spot_embutir')).toBe(false);
    expect(familiaElegivelLod(familiaDaBiblioteca('fam_lampada')!, 'fam_lampada')).toBe(true);
  });

  it('17 spots repetidos voltam ao LOD simples; as lâmpadas repetidas continuam no LOD simples', () => {
    const spots = repetidas('fam_luz_spot_embutir', 17);
    expect(planejarLodDoNivel(spots, spots.levels[0]!.id, { camera: CAMERA(spots) }).simples.size).toBe(17);
    const lampadas = repetidas('fam_lampada', 17);
    expect(planejarLodDoNivel(lampadas, lampadas.levels[0]!.id, { camera: CAMERA(lampadas) }).simples.size).toBe(17);
  });

  it('spot no LOD simples tem corpo + difusor emissivo, no máximo 24 triângulos no total', () => {
    const p = repetidas('fam_luz_spot_embutir', 1);
    const lod = buildComponentSolids(p, p.levels[0]!.id, { lodSimples: new Set(['c0']) });
    expect(lod.map((l) => l.materialId)).toEqual(['comp_aluminio', 'comp_vidro_incolor~lum_ffb96e_18.00']);
    const total = lod.reduce((s, l) => s + l.indices.length / 3, 0);
    expect(total).toBeLessThanOrEqual(24);
    expect(total).toBe(24);
  });

  it('qualquer família com familia.luz ganha os dois grupos (plafon, sem lista de ids)', () => {
    const p = repetidas('fam_luz_plafon', 1);
    const lod = buildComponentSolids(p, p.levels[0]!.id, { lodSimples: new Set(['c0']) });
    expect(lod).toHaveLength(2);
    expect(lod.filter((l) => l.materialId.includes('~lum_'))).toHaveLength(1);
    expect(lod.reduce((s, l) => s + l.indices.length / 3, 0)).toBeLessThanOrEqual(24);
  });

  it('1000 spots na tela com câmera distante: até 24 mil triângulos e difusor emissivo presente', () => {
    const p = repetidas('fam_luz_spot_embutir', 1000);
    const ms = cenaDe(p, { alvo: [0, 0, 0], distancia: 30 });
    expect(triangulosDaCena(ms)).toBeLessThanOrEqual(24_000);
    let emissivo: THREE.MeshStandardMaterial | null = null;
    ms.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && typeof m.userData.materialId === 'string' && m.userData.materialId.startsWith('comp_vidro_incolor~lum_')) {
        emissivo = m.material as THREE.MeshStandardMaterial;
      }
    });
    expect(emissivo).not.toBeNull();
    expect(emissivo!.emissive.getHexString()).toBe('ffb96e');
    expect(emissivo!.emissiveIntensity).toBe(18);
    ms.dispose();
  });

  it('spot perto da câmera: malha detalhada', () => {
    const p = repetidas('fam_luz_spot_embutir', 1);
    const ms = cenaDe(p, { alvo: [0, 0, 0], distancia: 0.6 });
    expect(triangulosDaCena(ms)).toBeGreaterThan(100);
    ms.dispose();
  });
});
