/**
 * W9j — rugosidade e metal do material do projeto chegam ao render com a MESMA relação do 3D.
 *
 * O 3D usa `aparencia.rugosidade` como `roughness` (`materiais3d.ts:135`) e `aparencia.metal` como `metalness`; o
 * contrato guarda o brilho, complemento da rugosidade (`roughness = 1 − gloss`, `material.rs:104-106`). Valores
 * literais calculados à mão: 1 − 0,2 = 0,8. Material sem `aparencia` mantém exatamente a saída anterior.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, type Material, type Project } from '@hestia/model';
import type { SceneContent } from '@hestia/plugin-api';
import { buildSceneContent, materialDaCena, propriedadesPbr } from './sceneExport.ts';

const aco: Material = { id: 'meu', name: 'Aço escovado', color: '#b9bec4', hatch: 'none', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2' };

/** Sem catálogo: o material sai sem textura, só com as propriedades PBR. */
const semCatalogo = { catalogo: null, base: '' };

function contrato(p: Project, materialId: string): SceneContent {
  return buildSceneContent(p, raizCom(materialId));
}

/** Raiz three mínima: um triângulo cujo trecho pertence a `materialId` (o caminho de `extractElementMeshes`). */
function raizCom(materialId: string): THREE.Object3D {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geo.setIndex([0, 1, 2]);
  const malha = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  malha.userData = { ranges: [{ id: 'e1', start: 0, count: 3 }], materialId };
  const raiz = new THREE.Group();
  raiz.add(malha);
  return raiz;
}

/** Projeto com o elemento `e1` (ambiente: não precisa de tipo nem geometria no modelo) ao qual o grupo pertence. */
function projetoDaCena(): Project {
  const p = createEmptyProject();
  p.elements.e1 = { id: 'e1', kind: 'room', levelId: p.levels[0]!.id, name: 'Sala', number: '1', point: { x: 0, y: 0 }, order: 0 };
  return p;
}

function projetoCom(m: Material): Project {
  const p = projetoDaCena();
  p.materials[m.id] = m;
  return p;
}

describe('W9j — propriedades PBR do material do projeto', () => {
  it('aparencia.rugosidade = 0,2 vira gloss 0,8 (complemento, como roughness = 1 − gloss)', () => {
    const m = materialDaCena({ ...aco, aparencia: { rugosidade: 0.2 } }, semCatalogo).material;
    expect(m.gloss).toBe(0.8);
  });

  it('aparencia.metal = 0,9 vira metalness 0,9', () => {
    const m = materialDaCena({ ...aco, aparencia: { metal: 0.9 } }, semCatalogo).material;
    expect(m.metalness).toBe(0.9);
  });

  it('rugosidade + metal + opacidade juntos: só entram os campos PBR, sem tocar na cor nem no nome', () => {
    const m = materialDaCena({ ...aco, aparencia: { rugosidade: 0.2, metal: 0.9 } }, semCatalogo).material;
    expect(m).toEqual({ id: 'meu', name: 'Aço escovado', color: '#b9bec4', gloss: 0.8, opacity: 1, metalness: 0.9 });
  });

  it('sem aparencia a saída é IGUAL à de antes (gloss do material, sem chave metalness)', () => {
    const m = materialDaCena(aco, semCatalogo).material;
    // Valor literal do comportamento anterior à W9j (`materialDaCena`: só `color`/`gloss`/`opacity` do material).
    expect(m).toEqual({ id: 'meu', name: 'Aço escovado', color: '#b9bec4', gloss: 0.5, opacity: 1 });
    expect('metalness' in m).toBe(false);
  });

  it('valores fora de 0..1 são grampeados no contrato (gloss e metalness em 0..1)', () => {
    // Rugosidade negativa ⇒ brilho > 1; rugosidade > 1 ⇒ brilho < 0; metal fora de 0..1 nos dois lados.
    expect(propriedadesPbr({ ...aco, aparencia: { rugosidade: -0.5, metal: 1.4 } })).toEqual({ gloss: 1, opacity: 1, metalness: 1 });
    expect(propriedadesPbr({ ...aco, aparencia: { rugosidade: 1.5, metal: -0.2 } })).toEqual({ gloss: 0, opacity: 1, metalness: 0 });
  });

  it('buildSceneContent leva a aparência ao SceneMaterial do material do projeto', () => {
    const c = contrato(projetoCom({ ...aco, aparencia: { rugosidade: 0.2, metal: 0.9 } }), 'meu');
    expect(c.materials.find((x) => x.id === 'meu')).toEqual({ id: 'meu', name: 'Aço escovado', color: '#b9bec4', gloss: 0.8, opacity: 1, metalness: 0.9 });
  });
});

describe('W9j — componente da biblioteca e vidro tingido pelo mesmo caminho', () => {
  it('componente sem aparencia mantém o material da biblioteca e não ganha metalness', () => {
    const c = contrato(projetoDaCena(), 'comp_corpo');
    const m = c.materials.find((x) => x.id === 'comp_corpo')!;
    // Literais de `MATERIAIS_DE_COMPONENTE` (componentSolids.ts:21), como o 3D desenha; na B3.6 o acabamento ganha a
    // textura procedural do 3D (planar em metros) e a cor continua sendo o tint do material.
    expect(m).toEqual({
      id: 'comp_corpo',
      name: 'Componente · corpo',
      color: '#c9a176',
      gloss: 0.25,
      opacity: 1,
      textures: [{ slot: 'color', textureId: expect.stringMatching(/^proc-[0-9a-f]{16}$/) }],
      textureMapping: { scaleMeters: 1 / 1.35, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    });
    expect('metalness' in m).toBe(false);
  });

  it('vidro tingido (mat_vidro#smoke) mantém cor/opacidade da tabela e herda o metal e o gloss do base', () => {
    const vidro: Material = { id: 'mat_vidro', name: 'Vidro', color: '#88ccdd', hatch: 'none', gloss: 0.5, opacity: 0.3, cost: 0, unit: 'm2', aparencia: { rugosidade: 0.2, metal: 0.9 } };
    const c = contrato(projetoCom(vidro), 'mat_vidro#smoke');
    const v = c.materials.find((x) => x.id === 'mat_vidro#smoke')!;
    // Cor e opacidade literais de `APARENCIA_VIDRO.smoke` (glassAppearance.ts:20); PBR vem do material base.
    expect(v).toEqual({ id: 'mat_vidro#smoke', name: 'Vidro', color: '#5f6368', gloss: 0.8, opacity: 0.55, metalness: 0.9 });
  });

  it('vidro com gloss próprio no tipo (frosted) mantém o gloss da tabela (0,2)', () => {
    const vidro: Material = { id: 'mat_vidro', name: 'Vidro', color: '#88ccdd', hatch: 'none', gloss: 0.5, opacity: 0.3, cost: 0, unit: 'm2' };
    const c = contrato(projetoCom(vidro), 'mat_vidro#frosted');
    const v = c.materials.find((x) => x.id === 'mat_vidro#frosted')!;
    expect(v).toEqual({ id: 'mat_vidro#frosted', name: 'Vidro', color: '#eef2f4', gloss: 0.2, opacity: 0.75 });
  });
});
