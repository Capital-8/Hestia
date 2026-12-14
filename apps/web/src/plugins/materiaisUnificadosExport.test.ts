/**
 * 0.2.9 — o mesmo material do catálogo único chega ao editor de móveis, ao 3D e à cena exportada ao render.
 * Tecidos: sheen/especular/opacidade esperados, com os números literais do catálogo.
 */
import { MAPA_ACABAMENTOS, materialDoAcabamento, materialDoCatalogoUnico, type Material } from '@hestia/model';
import { MATERIAIS_DE_COMPONENTE } from '@hestia/render';
import { describe, expect, it } from 'vitest';
import { montarMateriaisFamilia } from '../ui/familia/familiaMateriais3d.ts';
import { resolverMaterial, type ContextoMaterial } from './resolverMaterial.ts';
import { idTexturaProcedural } from './sceneTexturas.ts';

function contexto(materiais: Record<string, Material> = {}): ContextoMaterial {
  return {
    materiais,
    componentes: MATERIAIS_DE_COMPONENTE,
    vidro: {},
    assets: {},
    catalogo: null,
    base: '',
    procedurais: true,
    acabamentosProcedurais: new Set(Object.keys(MATERIAIS_DE_COMPONENTE)),
  };
}

const componente = (id: string, materiais: Record<string, Material> = {}) =>
  resolverMaterial(contexto(materiais), { tipo: 'componente', materialId: id })!;

describe('exportação ao render — catálogo único', () => {
  it('veludo: mesma receita procedural, escala do tecido 0,16 m, rugosidade 0,88 e sheen do catálogo', () => {
    const r = componente('comp_tecido_veludo');
    expect(r.material.texturas.cor).toEqual({ fonte: { tipo: 'procedural', receita: 'comp_tecido_veludo' } });
    expect(r.scene.textures).toEqual([{ slot: 'color', textureId: idTexturaProcedural('comp_tecido_veludo') }]);
    expect(r.scene.textureMapping?.scaleMeters).toBeCloseTo(0.16, 4);
    expect(r.scene.textureMapping?.rotationDeg).toBe(0);
    expect(r.scene.gloss).toBeCloseTo(0.12, 6);
    expect(r.scene.sheen).toEqual({ color: '#6a4a7a', roughness: 0.35, intensity: 0.95 });
  });

  it('couro: sem sheen, especular suave (gloss 0,52) e relevo de poros na receita', () => {
    const r = componente('comp_tecido_couro');
    expect(r.material.sheen).toBeUndefined();
    expect(r.scene.sheen).toBeUndefined();
    expect(r.scene.gloss).toBeCloseTo(0.52, 6);
    expect(r.scene.textures).toEqual([{ slot: 'color', textureId: idTexturaProcedural('comp_tecido_couro') }]);
  });

  it('voil: translúcido (opacidade 0,35, alphaMode blend) com sheen baixo', () => {
    const r = componente('comp_tecido_voil');
    expect(r.scene.opacity).toBe(0.35);
    expect(r.scene.alphaMode).toBe('blend');
    expect(r.scene.sheen).toEqual({ color: '#ffffff', roughness: 0.7, intensity: 0.3 });
  });

  it('o mesmo id resolve igual no catálogo, no editor de móveis, no 3D e na exportação', () => {
    const catalogo = materialDoCatalogoUnico('comp_tecido_veludo')!;
    const editor = montarMateriaisFamilia([]).porId['comp_tecido_veludo']!;
    const tresD = MATERIAIS_DE_COMPONENTE.comp_tecido_veludo!;
    const acabamento = materialDoAcabamento(MAPA_ACABAMENTOS['comp_tecido_veludo']!);
    const exportado = componente('comp_tecido_veludo');
    for (const m of [editor, tresD, acabamento]) {
      expect(m.aparencia).toEqual(catalogo.aparencia);
      expect(m.color).toBe(catalogo.color);
    }
    expect(exportado.material.sheen).toEqual({ cor: '#6a4a7a', rugosidade: 0.35, intensidade: 0.95 });
    expect(exportado.material.rugosidade).toBe(0.88);
    expect(exportado.material.texturas.cor).toEqual({ fonte: { tipo: 'procedural', receita: 'comp_tecido_veludo' } });
  });

  it('projeto antigo com o apelido mat_* abre com a MESMA aparência do id canônico', () => {
    const mat = materialDoCatalogoUnico('mat_veludo')!;
    const r = resolverMaterial(contexto({ mat_veludo: mat }), { tipo: 'projeto', materialId: 'mat_veludo' })!;
    expect(r.id).toBe('mat_veludo');
    expect(r.material.texturas.cor).toEqual({ fonte: { tipo: 'procedural', receita: 'comp_tecido_veludo' } });
    expect(r.scene.textures).toEqual([{ slot: 'color', textureId: idTexturaProcedural('comp_tecido_veludo') }]);
    expect(r.scene.sheen).toEqual({ color: '#6a4a7a', roughness: 0.35, intensity: 0.95 });
    expect(r.scene.gloss).toBeCloseTo(0.12, 6);
  });
});
