import type { Material } from '@hestia/model';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { injetarTriplanar, mapeamentoDaTextura, type MapasTextura3D } from '../model3d/texturas3d.ts';
import { eixoDoVeio } from './veio3d.ts';
import { aplicarAparenciaEditor } from './visualizadorPecas.ts';

const caixa = (x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(x, y, z);
const textura = { imagemId: 't', escalaMetros: 1, rotacao: 0, deslocamento: [0, 0] as [number, number], repetir: true };
const mapas: MapasTextura3D = { cor: new THREE.Texture(), normal: new THREE.Texture() };

const shader = () => ({
  uniforms: {},
  vertexShader: '#include <common>\n#include <begin_vertex>',
  fragmentShader: '#include <common>\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>',
});

describe('veio no comprimento', () => {
  it('escolhe o maior lado: lateral e pé em pé (Z), prateleira (X), travessa no fundo (Y)', () => {
    expect(eixoDoVeio(caixa(0.018, 0.6, 2.3))).toBe(2);
    expect(eixoDoVeio(caixa(0.05, 0.05, 0.72))).toBe(2);
    expect(eixoDoVeio(caixa(0.8, 0.5, 0.018))).toBe(0);
    expect(eixoDoVeio(caixa(0.02, 0.9, 0.08))).toBe(1);
  });

  it('respeita o veio a/b da peça, mesmo que não seja o maior lado', () => {
    const frente = caixa(0.8, 0.018, 0.2);
    expect(eixoDoVeio(frente, { veio: 'a', tamanho: [0.8, 0.2] })).toBe(0);
    expect(eixoDoVeio(frente, { veio: 'b', tamanho: [0.8, 0.2] })).toBe(2);
  });

  it('troca as coordenadas das projeções que têm o eixo em v, inclusive no mapa normal', () => {
    const em = (eixo: 0 | 1 | 2): string => {
      const s = shader();
      injetarTriplanar(s, mapas, mapeamentoDaTextura(textura), undefined, 'mundo', eixo);
      return s.fragmentShader;
    };
    expect(em(2)).toContain('tpUv(vTpPos.zy)');
    expect(em(2)).toContain('tpUv(vTpPos.zx)');
    expect(em(2)).toContain('tx.xy = tx.yx;');
    expect(em(1)).toContain('tpUv(vTpPos.yx)');
    expect(em(0)).not.toContain('.zy');
    expect(em(0)).not.toContain('tx.yx');
  });

  it('só a madeira é orientada; pedra e tecido seguem como antes', () => {
    const chave = (category: Material['category']): string => {
      const material = { color: '#ffffff', gloss: 0, opacity: 1, category, aparencia: { textura } } as unknown as Material;
      const contexto = { texturas: { obter: () => mapas } };
      return aplicarAparenciaEditor(new THREE.MeshStandardMaterial(), material, 1, contexto as never, 2).customProgramCacheKey();
    };
    expect(chave('wood')).toContain('v2');
    expect(chave('stone' as Material['category'])).not.toContain('v2');
  });
});
