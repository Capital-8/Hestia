import { FAMILIA_ARMARIO, adicionarCorpo, criarCorpoPadrao, definirMaterialFaces, gravarMalhaEditavel, malhaDoCorpoEditavel, type Familia, type Material } from '@hestia/model';
import { resolverFamilia } from '@hestia/engine';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { OPACIDADE_VEU } from './editorMalha.ts';
import { CorposNaCena } from './visualizadorCorpos.ts';

const visual = (cor: string): Material => ({ id: 'x', nome: 'x', color: cor, gloss: 0.5, categoria: 'stone', hachura: 'solid' }) as unknown as Material;

describe('material por face no 3D do editor', () => {
  it('a face com material próprio usa a cor DELE, sem herdar a do corpo', () => {
    const f: Familia = structuredClone(FAMILIA_ARMARIO);
    expect(adicionarCorpo(f, criarCorpoPadrao('malhaEditavel', 'm1', { movel: true }))).toBeNull();
    const m = definirMaterialFaces(malhaDoCorpoEditavel(f.corpos![0]!)!, [1], 'comp_calacatta');
    expect(gravarMalhaEditavel(f, 'm1', m)).toBeNull();
    const corpos = resolverFamilia(f).corpos!.filter((c) => c.id === 'm1');
    const cena = new CorposNaCena();
    cena.definir(corpos, {}, 1, 'fino', { materiaisVisuais: { comp_calacatta: visual('#f0ede6'), comp_carvalho: visual('#a67c52') } });
    const cores = cena.grupo.children.map((o) => (o as THREE.Mesh).material as THREE.MeshStandardMaterial).map((mt) => mt.color.getHexString()).sort();
    expect(cores).toHaveLength(2);
    expect(cores).toContain('f0ede6');
    expect(cores).toContain('a67c52');
  });

  it('o véu da seleção é leve (não pinta a face de laranja)', () => {
    expect(OPACIDADE_VEU).toBeLessThanOrEqual(0.15);
  });
});
