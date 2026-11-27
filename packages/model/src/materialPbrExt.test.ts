/**
 * W55 — mapeamento biblioteca → contrato para as categorias tecido, metal escovado e pedra.
 * Dado explícito da aparência vence o padrão da categoria; sem dado, nada é inventado (pedra sem altura).
 */
import { describe, expect, it } from 'vitest';
import { deMaterialDeBloco, deMaterialDeComponente, deMaterialDoProjeto, paraSceneMaterial } from './materialUnico.ts';
import type { FurnitureAsset, FurnitureMaterial } from './furniture/types.ts';
import type { Material } from './types.ts';

function material(nome: string, extra: Partial<Material> = {}): Material {
  return { id: `mat_${nome}`, name: nome, color: '#b9bec4', hatch: 'none', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2', ...extra };
}

describe('W55 — tecido ganha sheen, metal escovado ganha anisotropia', () => {
  it('tecido/veludo: sheen com a cor do material e rugosidade 0,5', () => {
    const unico = deMaterialDoProjeto(material('Veludo cinza'));
    expect(unico.sheen).toEqual({ cor: '#b9bec4', rugosidade: 0.5, intensidade: 0.7 });
    expect(paraSceneMaterial('m', unico).sheen).toEqual({ color: '#b9bec4', roughness: 0.5, intensity: 0.7 });
  });

  it('aço escovado: metalness 1 e anisotropia 0,7', () => {
    const unico = deMaterialDoProjeto(material('Aço escovado'));
    expect(unico.metal).toBe(1);
    expect(unico.anisotropia).toEqual({ forca: 0.7, rotacaoGraus: 0 });
    expect(paraSceneMaterial('m', unico).anisotropy).toEqual({ strength: 0.7, rotationDeg: 0 });
  });

  it('metal polido não ganha anisotropia', () => {
    expect(deMaterialDoProjeto(material('Aço polido')).anisotropia).toBeUndefined();
  });

  it('não confunde "tijolinho" (linho dentro da palavra) com tecido; linho de verdade ganha', () => {
    expect(deMaterialDoProjeto(material('Tijolinho Branco')).sheen).toBeUndefined();
    expect(deMaterialDoProjeto(material('Linho natural')).sheen).toEqual({ cor: '#b9bec4', rugosidade: 0.5, intensidade: 0.7 });
  });

  it('categoria explícita vale no componente e no bloco (fabric/tecido → sheen; metal sem escovado → nada)', () => {
    const tecido = deMaterialDeComponente(material('Acabamento 12', { category: 'tecido' }));
    expect(tecido.sheen).toEqual({ cor: '#b9bec4', rugosidade: 0.5, intensidade: 0.7 });
    expect(deMaterialDeComponente(material('Acabamento 13', { category: 'metal' })).anisotropia).toBeUndefined();

    const asset = { textures: [] } as unknown as FurnitureAsset;
    const fm: FurnitureMaterial = { id: 'fm_estofado', name: 'Acabamento 14', color: '#c4b8a8', opacity: 1, category: 'fabric', useEmbeddedTexture: false };
    const bloco = deMaterialDeBloco(asset, fm);
    expect(bloco.sheen).toEqual({ cor: '#c4b8a8', rugosidade: 0.5, intensidade: 0.7 });
    expect(bloco.anisotropia).toBeUndefined();
  });
});

describe('W55 — dado explícito vence e ausência não inventa campo', () => {
  it('sheen/anisotropia/altura explícitos são grampeados e emitidos', () => {
    const unico = deMaterialDoProjeto(
      material('Tecido linho', {
        aparencia: {
          sheen: { cor: '#112233', rugosidade: 0.2, intensidade: 1.4 },
          anisotropia: { forca: 0.9, rotacaoGraus: 45 },
          altura: { escalaMetros: 0.4 },
        },
      }),
    );
    expect(unico.sheen).toEqual({ cor: '#112233', rugosidade: 0.2, intensidade: 1 });
    expect(unico.anisotropia).toEqual({ forca: 0.9, rotacaoGraus: 45 });
    expect(unico.alturaEscala).toBe(0.2);
    const scene = paraSceneMaterial('m', unico);
    expect(scene.sheen).toEqual({ color: '#112233', roughness: 0.2, intensity: 1 });
    expect(scene.anisotropy).toEqual({ strength: 0.9, rotationDeg: 45 });
    expect(scene.heightScale).toBe(0.2);
  });

  it('pedra sem altura explícita não recebe heightScale; material comum não recebe nada', () => {
    const pedra = paraSceneMaterial('m', deMaterialDoProjeto(material('Mármore Carrara')));
    expect('heightScale' in pedra).toBe(false);
    const gesso = paraSceneMaterial('m', deMaterialDoProjeto(material('Placa de gesso')));
    expect(gesso.sheen).toBeUndefined();
    expect(gesso.anisotropy).toBeUndefined();
    expect(gesso.heightScale).toBeUndefined();
  });
});
