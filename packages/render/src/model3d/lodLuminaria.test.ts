import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  levelElevation,
  type Component,
  type Project,
} from '@hestia/model';
import { planejarLodDoNivel } from './componentSolids.ts';
import { familiaElegivelLod } from './lodComponentes3d.ts';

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

describe('LOD simples não esconde o difusor das luminárias', () => {
  it('família com fonte de luz não é elegível; lâmpada avulsa continua elegível', () => {
    const spot = familiaDaBiblioteca('fam_luz_spot_embutir')!;
    expect(familiaElegivelLod(spot, spot.id)).toBe(false);
    expect(familiaElegivelLod(undefined, 'fam_luz_spot_embutir')).toBe(false);
    expect(familiaElegivelLod(familiaDaBiblioteca('fam_lampada')!, 'fam_lampada')).toBe(true);
  });

  it('17 spots repetidos ficam detalhados; as lâmpadas repetidas continuam no LOD simples', () => {
    const spots = repetidas('fam_luz_spot_embutir', 17);
    expect(planejarLodDoNivel(spots, spots.levels[0]!.id, { camera: CAMERA(spots) }).simples.size).toBe(0);
    const lampadas = repetidas('fam_lampada', 17);
    expect(planejarLodDoNivel(lampadas, lampadas.levels[0]!.id, { camera: CAMERA(lampadas) }).simples.size).toBe(17);
  });
});
