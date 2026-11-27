/**
 * W9j — rugosidade e metal do material do projeto chegam ao render com a MESMA relação do 3D.
 *
 * O 3D usa `aparencia.rugosidade` como `roughness` (`materiais3d.ts:135`) e `aparencia.metal` como `metalness`; o
 * contrato guarda o brilho, complemento da rugosidade (`roughness = 1 − gloss`, `material.rs:104-106`). Valores
 * literais calculados à mão: 1 − 0,2 = 0,8. Sem `aparencia.rugosidade` vale a regra da W9r (`gloss = 0,75 × brilho`).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, type FurnitureAsset, type Material, type Project } from '@hestia/model';
import type { SceneContent } from '@hestia/plugin-api';
import { buildSceneContent, materialDaCena, propriedadesPbr } from './sceneExport.ts';
import { resolverMaterial, type ContextoMaterial } from './resolverMaterial.ts';
import { auditarMateriais } from '../render/integracao/auditoriaMateriais.ts';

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
    expect(m).toEqual({
      id: 'meu',
      name: 'Aço escovado',
      color: '#b9bec4',
      gloss: 0.8,
      opacity: 1,
      metalness: 0.9,
      anisotropy: { strength: 0.7, rotationDeg: 0 },
    });
  });

  it('sem aparencia o gloss vai para o contrato como 0,75 × brilho e o aço vira metalness 1 (W9r/W50)', () => {
    const m = materialDaCena(aco, semCatalogo).material;
    // W9r: 3D `roughness = 1 − 0,5·0,75 = 0,625`; contrato `gloss = 0,75·0,5 = 0,375` ⇒ `1 − 0,375 = 0,625`.
    // W50: "Aço escovado" é categoria metal sem `aparencia.metal` ⇒ `metalness` 1; W55: "escovado" ⇒ anisotropia 0,7.
    expect(m).toEqual({
      id: 'meu',
      name: 'Aço escovado',
      color: '#b9bec4',
      gloss: 0.375,
      opacity: 1,
      metalness: 1,
      anisotropy: { strength: 0.7, rotationDeg: 0 },
    });
  });

  it('valores fora de 0..1 são grampeados no contrato (gloss e metalness em 0..1)', () => {
    // Rugosidade negativa ⇒ brilho > 1; rugosidade > 1 ⇒ brilho < 0; metal fora de 0..1 nos dois lados.
    expect(propriedadesPbr({ ...aco, aparencia: { rugosidade: -0.5, metal: 1.4 } })).toEqual({ gloss: 1, opacity: 1, metalness: 1 });
    expect(propriedadesPbr({ ...aco, aparencia: { rugosidade: 1.5, metal: -0.2 } })).toEqual({ gloss: 0, opacity: 1, metalness: 0 });
  });

  it('buildSceneContent leva a aparência ao SceneMaterial do material do projeto', () => {
    const c = contrato(projetoCom({ ...aco, aparencia: { rugosidade: 0.2, metal: 0.9 } }), 'meu');
    expect(c.materials.find((x) => x.id === 'meu')).toEqual({
      id: 'meu',
      name: 'Aço escovado',
      color: '#b9bec4',
      gloss: 0.8,
      opacity: 1,
      metalness: 0.9,
      anisotropy: { strength: 0.7, rotationDeg: 0 },
    });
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
      gloss: 0.1875,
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
    expect(v).toEqual({ id: 'mat_vidro#smoke', name: 'Vidro', color: '#5f6368', gloss: 0.8, opacity: 0.55, metalness: 0.9, alphaMode: 'blend' });
  });

  it('vidro com gloss próprio no tipo (frosted) leva o gloss da tabela pela regra do 3D (0,2 ⇒ 0,15)', () => {
    const vidro: Material = { id: 'mat_vidro', name: 'Vidro', color: '#88ccdd', hatch: 'none', gloss: 0.5, opacity: 0.3, cost: 0, unit: 'm2' };
    const c = contrato(projetoCom(vidro), 'mat_vidro#frosted');
    const v = c.materials.find((x) => x.id === 'mat_vidro#frosted')!;
    // W9r: `APARENCIA_VIDRO.frosted.gloss = 0,2` ⇒ 3D `roughness = 1 − 0,2·0,75 = 0,85`; contrato 0,75·0,2 = 0,15.
    expect(v).toEqual({ id: 'mat_vidro#frosted', name: 'Vidro', color: '#eef2f4', gloss: 0.15, opacity: 0.75, alphaMode: 'blend' });
  });
});

/**
 * W9r — rugosidade padrão do 3D = rugosidade do render. Sem `aparencia.rugosidade`, o 3D usa
 * `roughness = 1 − gloss·0,75` (`materiais3d.ts:135`) e o sidecar `roughness = 1 − gloss` (`material.rs:104-106`); o
 * contrato leva `gloss = 0,75·gloss` por `glossDoContrato` (função única do resolvedor). Com rugosidade explícita,
 * `gloss = 1 − rugosidade` como antes.
 */
describe('W9r — rugosidade do 3D no contrato (brilho 0,75 ×, literais à mão)', () => {
  it('gloss 0,8 sem aparencia ⇒ 0,6 (1 − 0,6 = 0,4 = 1 − 0,8·0,75)', () => {
    expect(propriedadesPbr({ ...aco, gloss: 0.8 }).gloss).toBe(0.6);
  });

  it('gloss 0 ⇒ 0; gloss 1 ⇒ 0,75', () => {
    expect(propriedadesPbr({ ...aco, gloss: 0 }).gloss).toBe(0);
    expect(propriedadesPbr({ ...aco, gloss: 1 }).gloss).toBe(0.75);
  });

  it('aparencia.rugosidade 0,2 ⇒ gloss 0,8 (inalterado, a rugosidade explícita manda)', () => {
    expect(propriedadesPbr({ ...aco, gloss: 0.4, aparencia: { rugosidade: 0.2 } }).gloss).toBe(0.8);
  });

  it('fora de 0..1 no gloss é grampeado: 1,5 ⇒ 1; −0,5 ⇒ 0', () => {
    expect(propriedadesPbr({ ...aco, gloss: 1.5 }).gloss).toBe(1);
    expect(propriedadesPbr({ ...aco, gloss: -0.5 }).gloss).toBe(0);
  });

  it('bloco com fm.roughness 0,5 ⇒ gloss 0,375 (3D: gloss 0,5 e roughness 1 − 0,5·0,75 = 0,625)', () => {
    const asset: FurnitureAsset = {
      id: 'fa1',
      name: 'Bloco',
      sourceFileName: 'b.glb',
      sourceFormat: 'glb',
      contentHash: 'ab'.repeat(32),
      defs: [],
      materials: [{ id: 'm1', name: 'Cinza', color: '#808080', opacity: 1, category: 'other', roughness: 0.5, useEmbeddedTexture: false }],
      textures: [],
      bbox: { min: [0, 0, 0], max: [0, 0, 0] },
      stats: { vertices: 0, triangles: 0, definitions: 0, textures: 0, sourceBytes: 0, assetBytes: 0 },
    };
    const ctx: ContextoMaterial = { materiais: {}, componentes: {}, vidro: {}, assets: { fa1: asset }, catalogo: null, base: '' };
    expect(resolverMaterial(ctx, { tipo: 'bloco', assetId: 'fa1', fmIndex: 0, semUv: false, duplaFace: false })!.scene.gloss).toBe(0.375);
  });

  it('componente sem aparencia usa a mesma regra (comp_corpo gloss 0,25 ⇒ 0,1875); com aparencia não muda', () => {
    const semAparencia: ContextoMaterial = {
      materiais: {},
      componentes: { comp_corpo: { id: 'comp_corpo', name: 'Componente · corpo', color: '#c9a176', hatch: 'solid', gloss: 0.25, opacity: 1, cost: 0, unit: 'm2' } },
      vidro: {},
      assets: {},
      catalogo: null,
      base: '',
    };
    expect(resolverMaterial(semAparencia, { tipo: 'componente', materialId: 'comp_corpo' })!.scene.gloss).toBe(0.1875);
    const comAparencia: ContextoMaterial = { ...semAparencia, materiais: { comp_corpo: { ...semAparencia.componentes.comp_corpo!, aparencia: { rugosidade: 0.35 } } } };
    expect(resolverMaterial(comAparencia, { tipo: 'componente', materialId: 'comp_corpo' })!.scene.gloss).toBe(0.65);
  });
});

/**
 * W50 — os metais da biblioteca chegam ao render com `metalness` 1. Literais de `~/hestia-tools/banco/teste/cena.json`
 * (gloss do contrato = 0,75 × brilho da biblioteca): `mat_aco` 0,45 e `mat_aluminio` 0,525, cores da biblioteca.
 */
describe('W50 — metais do projeto de teste chegam com metalness 1', () => {
  const cena = buildSceneContent(createEmptyProject(), null);
  const material = (id: string) => cena.materials.find((m) => m.id === id)!;

  it('mat_aco e mat_aluminio: cor/gloss do cena.json + metalness 1', () => {
    expect(material('mat_aco')).toEqual({ id: 'mat_aco', name: 'Aço', color: '#7b8189', gloss: 0.45, opacity: 1, metalness: 1 });
    expect(material('mat_aluminio')).toEqual({ id: 'mat_aluminio', name: 'Alumínio', color: '#b8bdc2', gloss: 0.525, opacity: 1, metalness: 1 });
  });

  it('tinta e madeira continuam sem metalness; o espelho mantém o 0,95 da biblioteca', () => {
    expect('metalness' in material('mat_tinta')).toBe(false);
    expect('metalness' in material('mat_madeira')).toBe(false);
    expect(material('mat_espelho_prata').metalness).toBe(0.95);
  });

  it('a auditoria deixa de acusar metal_sem_metalness na cena do projeto', () => {
    expect(auditarMateriais(cena.materials).resumo.porCodigo.metal_sem_metalness).toBe(0);
  });
});
