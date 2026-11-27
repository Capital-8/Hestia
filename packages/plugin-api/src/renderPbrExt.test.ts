/**
 * W55 — validador TS dos campos aditivos do PBR estendido: sheen, anisotropia e `heightScale`.
 * Espelha `render-core::validate::validate_material` (mesmos `code`/`field`) e aceita o slot `height`.
 */
import { describe, expect, it } from 'vitest';
import {
  sceneFeatureTags,
  validateSceneMaterial133,
  type SceneMaterial,
} from './index.ts';

const base: SceneMaterial = { id: 'm', name: 'Tecido', color: '#ffffff', gloss: 0.5, opacity: 1 };

const chaves = (m: SceneMaterial) => validateSceneMaterial133(m).map((i) => `${i.code}:${i.field}`);

describe('W55 — campos novos do material', () => {
  it('sheen, anisotropia e altura válidos são aceitos', () => {
    expect(
      chaves({
        ...base,
        sheen: { color: '#ffaa00', roughness: 0.25, intensity: 0.75 },
        anisotropy: { strength: 0.6, rotationDeg: 90 },
        heightScale: 0.03,
        textures: [{ slot: 'height', textureId: 't_height' }],
      }),
    ).toEqual([]);
  });

  it('cada campo fora da faixa é uma recusa com o campo do Rust', () => {
    expect(chaves({ ...base, sheen: { color: 'vermelho', roughness: 0.5, intensity: 1 } })).toEqual(['invalid_scene:materials.sheen.color']);
    expect(chaves({ ...base, sheen: { color: '#ffffff', roughness: 1.5, intensity: 1 } })).toEqual(['invalid_scene:materials.sheen.roughness']);
    expect(chaves({ ...base, sheen: { color: '#ffffff', roughness: 0.5, intensity: -0.1 } })).toEqual(['invalid_scene:materials.sheen.intensity']);
    expect(chaves({ ...base, anisotropy: { strength: 1.5 } })).toEqual(['invalid_scene:materials.anisotropy.strength']);
    expect(chaves({ ...base, anisotropy: { strength: 0.5, rotationDeg: 361 } })).toEqual(['invalid_scene:materials.anisotropy.rotationDeg']);
    expect(chaves({ ...base, heightScale: 0 })).toEqual(['invalid_scene:materials.heightScale']);
    expect(chaves({ ...base, heightScale: 0.21 })).toEqual(['invalid_scene:materials.heightScale']);
  });

  it('sem os campos não há recusa nem feature nova (hash de antes)', () => {
    expect(chaves(base)).toEqual([]);
    expect(sceneFeatureTags([base], [])).toEqual([]);
    // `height` é renderizado pela W55; não vira aviso de slot desconhecido.
    expect(sceneFeatureTags([{ ...base, textures: [{ slot: 'height', textureId: 't' }] }], [])).toEqual([]);
  });
});
