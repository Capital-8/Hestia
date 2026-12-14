/**
 * 0.2.9 — o 3D normal usa o MESMO material do catálogo único no editor e na exportação ao render.
 * Números literais do catálogo (`catalogoMateriaisUnico.ts` / `texturasMobiliario.ts`).
 */
import * as THREE from 'three';
import { materialDoCatalogoUnico, view3dOf } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { MATERIAIS_DE_COMPONENTE } from './componentSolids.ts';
import { Materiais3D } from './materiais3d.ts';
import { descartarTexturasMobiliario, obterTexturasAcabamento } from './texturasMobiliario.ts';

function materialRealista(id: string): THREE.MeshStandardMaterial {
  const mats = new Materiais3D();
  mats.marco = { view: { ...view3dOf({}), style: 'realistic' }, dark: false };
  const m = mats.face(MATERIAIS_DE_COMPONENTE[id], 'generic') as THREE.MeshStandardMaterial;
  mats.dispose();
  return m;
}

describe('3D normal — catálogo único', () => {
  it('acabamento e papel base chegam ao 3D com a mesma aparência do catálogo', () => {
    for (const id of ['comp_carvalho', 'comp_vidro_fume', 'comp_corpo', 'comp_tampo']) {
      expect(MATERIAIS_DE_COMPONENTE[id]?.aparencia, id).toEqual(materialDoCatalogoUnico(id)?.aparencia);
      expect(MATERIAIS_DE_COMPONENTE[id]?.color, id).toBe(materialDoCatalogoUnico(id)?.color);
    }
  });

  it('veludo: textura procedural (cor + relevo) e rugosidade 0,88 no material realista', () => {
    descartarTexturasMobiliario();
    const tex = obterTexturasAcabamento('comp_tecido_veludo')!;
    expect(tex.roughness).toBe(0.88);
    const m = materialRealista('comp_tecido_veludo');
    expect(m.map).toBeInstanceOf(THREE.DataTexture);
    expect(m.bumpMap).toBeInstanceOf(THREE.DataTexture);
    expect(m.roughness).toBeCloseTo(0.88, 6);
    expect(m.metalness).toBe(0);
    expect(m.opacity).toBe(1);
    descartarTexturasMobiliario();
  });

  it('couro: textura de poros e rugosidade 0,48 (sem lóbulo de sheen no 3D)', () => {
    descartarTexturasMobiliario();
    const m = materialRealista('comp_tecido_couro');
    expect(m.map).toBeInstanceOf(THREE.DataTexture);
    expect(m.bumpMap).toBeInstanceOf(THREE.DataTexture);
    expect(m.roughness).toBeCloseTo(0.48, 6);
    expect(MATERIAIS_DE_COMPONENTE.comp_tecido_couro?.aparencia?.semSheen).toBe(true);
    descartarTexturasMobiliario();
  });

  it('linho (basica:Fabric030) cai na rougness do catálogo quando não há provedor de textura', () => {
    const m = materialRealista('comp_tecido_linho');
    expect(obterTexturasAcabamento('comp_tecido_linho')).toBeNull();
    expect(m.roughness).toBeCloseTo(0.88, 6);
    expect(m.metalness).toBe(0);
    expect(m.opacity).toBe(1);
  });
});
