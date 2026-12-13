import { describe, expect, it } from 'vitest';
import {
  applyCommand as aplicar,
  buildFurnitureAsset,
  createEmptyProject,
  FAMILIA_ARMARIO,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { ServicoSnap3D } from './servicoSnap3d.ts';
import { pontosMalha3dPerto } from './snapMalha3d.ts';
import { makeEnv } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * IMÃS 3D de componentes de família e de móveis importados (onda 2): cantos, meios de aresta e faces entram no
 * `ServicoSnap3D` pelo índice espacial, com o mesmo marcador dos outros snaps e sem varrer a cena inteira.
 *
 * Cenário: um bloco de 50 x 50 x 700 mm da família em (1, 1) e uma caixa de 1 x 1 x 1 m do móvel importado em (2, 2).
 */

/** Família mínima com um bloco de 50 x 50 x 700 mm (mesma peça dos testes de captura densa). */
function familiaSimples(): Familia {
  const f = structuredClone(FAMILIA_ARMARIO) as Familia;
  Object.assign(f, {
    id: 'fam_snap3d_min',
    parametros: f.parametros.filter((q) => ['L', 'A', 'P'].includes(q.id)),
    planos: [],
    aninhados: [],
    ferragens: [],
    tipos: [],
    tipoPadrao: undefined,
    caixaria: undefined,
    conectores: undefined,
    escolhas: undefined,
    pecas: [{ id: 'pe', nome: 'pe', papel: 'bloco', eixo: 'z', origem: ['350', '350', '0'], tamanho: ['50', '50'], espessura: '700' }],
  });
  return f;
}

/** Caixa de 1 x 1 x 1 m centrada em x/y com a base em z = 0 (a importação recentraliza a base). */
function assetCaixa() {
  const positions = new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    -0.5, -0.5, 1, 0.5, -0.5, 1, 0.5, 0.5, 1, -0.5, 0.5, 1,
  ]);
  return buildFurnitureAsset({
    name: 'Caixa', sourceFileName: 'caixa.glb', sourceFormat: 'glb',
    defs: [{ id: 'd', name: 'd', positions, normals: new Float32Array(24), uvs: new Float32Array(0), indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]), groups: [{ start: 0, count: 12, materialIndex: 0 }] }],
    materials: [{ name: 'm', color: [1, 1, 1], opacity: 1 }], textures: [],
  });
}

function cena(comMoveis = true) {
  const store = makeEnv();
  store.store.exec({ type: 'upsertFamily', family: familiaSimples() });
  store.store.exec({
    type: 'addComponent',
    component: { id: 'c1', kind: 'component', familyId: 'fam_snap3d_min', typeId: null, levelId: 'lv_0', x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: '' } as Component,
  });
  if (comMoveis) {
    const a = assetCaixa();
    store.store.exec({ type: 'addFurnitureAsset', asset: a });
    store.store.exec({ type: 'addFurniture', furniture: { id: 'f1', kind: 'furniture', assetId: a.id, levelId: 'lv_0', x: 2, y: 2, z: 0, rotation: 0, scale: 1, mirrored: false, name: 'Caixa' } });
  }
  return store;
}

/** Ponteiro que cai no plano do nível (z = 0), com a superfície informada. */
function ptr(x: number, y: number, superficie?: { elementId: string; ponto: [number, number, number]; dir: [number, number, number] }): PointerInfo {
  return {
    raw: { x, y },
    shift: false,
    ctrl: false,
    alt: false,
    ray3d: superficie
      ? { origem: [x, y, 0.35], direcao: superficie.dir }
      : { origem: [x, y, 6], direcao: [0, 0, -1] },
    ...(superficie ? { superficies3d: [{ elementId: superficie.elementId, ponto: superficie.ponto, distancia: 3 }], hit3d: superficie.elementId, hitZ: superficie.ponto[2] } : {}),
  };
}

describe('Imãs 3D de componente de família', () => {
  it('o canto do bloco em (1,35; 1,35; 0) é capturado como extremidade, com o marcador do serviço', () => {
    const ctx = cena();
    const r = new ServicoSnap3D().resolver(ctx.env, ptr(1.36, 1.36), { tolM: 0.15, lang: 'pt' });
    expect(r.tipo).toBe('extremidade');
    expect(r.ponto[0]).toBeCloseTo(1.35, 6);
    expect(r.ponto[1]).toBeCloseTo(1.35, 6);
    expect(r.ponto[2]).toBeCloseTo(0, 6);
    expect(r.rotulo).toBe('Extremidade');
    expect(r.guias.some((g) => g.point && g.label === 'Extremidade')).toBe(true);
  });

  it('o meio da aresta de baixo em (1,375; 1,35; 0) também é capturado', () => {
    const ctx = cena();
    const r = new ServicoSnap3D().resolver(ctx.env, ptr(1.378, 1.353), { tolM: 0.15, lang: 'pt' });
    expect(r.tipo).toBe('meio');
    expect(r.ponto[0]).toBeCloseTo(1.375, 6);
    expect(r.ponto[1]).toBeCloseTo(1.35, 6);
  });

  it('a face lateral do componente entra no cálculo: o ponto é projetado no plano da malha', () => {
    const ctx = cena();
    const r = new ServicoSnap3D().resolver(ctx.env, ptr(1.1, 1.375, { elementId: 'c1', ponto: [1.35, 1.375, 0.55], dir: [1, 0, 0] }), { tolM: 0.005, semSnaps: true, lang: 'pt' });
    expect(r.tipo).toBe('face');
    expect(r.face?.tipo).toBe('componente');
    expect(r.ponto[0]).toBeCloseTo(1.35, 6);
    expect(r.ponto[2]).toBeCloseTo(0.55, 6);
  });
});

describe('Imãs 3D de móvel importado (malha)', () => {
  it('o canto da caixa em (1,5; 1,5; 0) é capturado como extremidade', () => {
    const ctx = cena();
    const r = new ServicoSnap3D().resolver(ctx.env, ptr(1.51, 1.51), { tolM: 0.15, lang: 'pt' });
    expect(r.tipo).toBe('extremidade');
    expect(r.ponto[0]).toBeCloseTo(1.5, 6);
    expect(r.ponto[1]).toBeCloseTo(1.5, 6);
    expect(r.ponto[2]).toBeCloseTo(0, 6);
    expect(r.rotulo).toBe('Extremidade');
  });

  it('o índice só devolve os pontos perto do cursor (o resto da cena não entra na consulta)', () => {
    const ctx = cena();
    // 500 componentes longe do cursor: o índice inteiro tem milhares de pontos, mas a consulta perto do canto é curta.
    const p: Project = ctx.store.project;
    for (let i = 0; i < 500; i++) {
      ctx.store.exec({
        type: 'addComponent',
        component: { id: `longe${i}`, kind: 'component', familyId: 'fam_snap3d_min', typeId: null, levelId: 'lv_0', x: 100 + i, y: 100, z: 0, rotation: 0, mirrored: false, mark: '' } as Component,
      });
    }
    void p;
    let n = 0;
    pontosMalha3dPerto(ctx.store.project, [1.36, 1.36, 0], 0.15, () => { n += 1; });
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(10);
  });
});

describe('Imãs 3D sem componentes nem móveis', () => {
  it('a cena vazia não cria referências de malha nem quebra o serviço', () => {
    const p = createEmptyProject('vazio');
    aplicar(p, { type: 'upsertFamily', family: familiaSimples() });
    const ctx = makeEnv();
    const r = new ServicoSnap3D().resolver(ctx.env, ptr(1.36, 1.36), { tolM: 0.15, lang: 'pt' });
    expect(r.tipo).toBe('plano');
    expect(p.elements).toEqual({});
  });
});
