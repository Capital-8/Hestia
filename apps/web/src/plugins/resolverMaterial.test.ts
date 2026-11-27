/**
 * B2.3 — `resolverMaterial`: um resolvedor puro para projeto, componente, bloco e vidro (`MATERIAL-UNICO.md §2`).
 * Valores literais: cores/opacidades de `APARENCIA_VIDRO` e a chave da §1 (`8168754991c3`).
 */
import { describe, expect, it } from 'vitest';
import { montarCatalogo } from '@hestia/io';
import type { FurnitureAsset, Material } from '@hestia/model';
import { resolverMaterial, type ContextoMaterial } from './resolverMaterial.ts';

const matBase = (id: string, color: string, gloss: number, extra: Partial<Material> = {}): Material => ({
  id,
  name: id,
  color,
  hatch: 'solid',
  gloss,
  opacity: 1,
  cost: 0,
  unit: 'm2',
  ...extra,
});

const vidro: ContextoMaterial['vidro'] = {
  smoke: { color: '#5f6368', opacity: 0.55 },
  frosted: { color: '#eef2f4', opacity: 0.75, gloss: 0.2 },
};

const fm = { id: 'm1', name: 'Cinza', color: '#808080', opacity: 1, category: 'other' as const, roughness: 0.5, useEmbeddedTexture: false };

function asset(materiais = [fm], textures: FurnitureAsset['textures'] = []): FurnitureAsset {
  return { id: 'fa1', name: 'Bloco', sourceFileName: 'b.glb', sourceFormat: 'glb', contentHash: 'ab'.repeat(32), defs: [], materials: materiais, textures, bbox: { min: [0, 0, 0], max: [0, 0, 0] }, stats: { vertices: 0, triangles: 0, definitions: 0, textures: textures.length, sourceBytes: 0, assetBytes: 0 } };
}

function ctx(extra: Partial<ContextoMaterial> = {}): ContextoMaterial {
  return {
    materiais: { mat_a: matBase('mat_a', '#808080', 0.5), mat_vidro: matBase('mat_vidro', '#88ccdd', 0.5, { opacity: 0.3 }) },
    componentes: {},
    vidro,
    assets: { fa1: asset() },
    catalogo: null,
    base: '',
    ...extra,
  };
}

describe('B2.3 — resolverMaterial: projeto, componente, vidro e malha', () => {
  it('projeto mat_a cor #808080, gloss 0.5: id e SceneMaterial literais, sem chaves extras', () => {
    const r = resolverMaterial(ctx(), { tipo: 'projeto', materialId: 'mat_a' })!;
    expect(r.id).toBe('mat_a');
    expect(r.chave).toMatch(/^[0-9a-f]{12}$/);
    expect(r.scene).toEqual({ id: 'mat_a', name: 'mat_a', color: '#808080', gloss: 0.375, opacity: 1 });
    expect(r.texturas).toEqual([]);
  });

  it('material inexistente devolve null (o chamador cai no material principal)', () => {
    expect(resolverMaterial(ctx(), { tipo: 'projeto', materialId: 'nao_existe' })).toBeNull();
  });

  it('vidro mat_vidro + smoke: id mat_vidro#smoke, cor #5f6368, opacidade 0.55 e gloss do base', () => {
    const r = resolverMaterial(ctx(), { tipo: 'projeto', materialId: 'mat_vidro', vidro: 'smoke' })!;
    expect(r.id).toBe('mat_vidro#smoke');
    expect(r.scene).toEqual({ id: 'mat_vidro#smoke', name: 'mat_vidro', color: '#5f6368', gloss: 0.375, opacity: 0.55, alphaMode: 'blend' });
  });

  it('vidro de tipo desconhecido é ignorado: id mat_vidro, sem sufixo', () => {
    expect(resolverMaterial(ctx(), { tipo: 'projeto', materialId: 'mat_vidro', vidro: 'desconhecido' })!.id).toBe('mat_vidro');
  });

  it('vidro frosted usa o gloss do tipo (0,2 ⇒ 0,15 no contrato); o metal do base continua', () => {
    const c = ctx({ materiais: { mat_vidro: matBase('mat_vidro', '#88ccdd', 0.5, { aparencia: { metal: 0.9 } }) } });
    expect(resolverMaterial(c, { tipo: 'projeto', materialId: 'mat_vidro', vidro: 'frosted' })!.scene).toEqual({ id: 'mat_vidro#frosted', name: 'mat_vidro', color: '#eef2f4', gloss: 0.15, opacity: 0.75, metalness: 0.9, alphaMode: 'blend' });
  });

  it('componente usa o material do projeto quando o id coincide e o da biblioteca quando não', () => {
    const c = ctx({ componentes: { comp_corpo: matBase('comp_corpo', '#c9a176', 0.25) }, materiais: { comp_corpo: matBase('comp_corpo', '#b9bec4', 0.65) } });
    expect(resolverMaterial(c, { tipo: 'componente', materialId: 'comp_corpo' })!.scene).toMatchObject({ color: '#b9bec4', gloss: 0.4875 });
    const semProjeto = ctx({ componentes: { comp_corpo: matBase('comp_corpo', '#c9a176', 0.25) } });
    expect(resolverMaterial(semProjeto, { tipo: 'componente', materialId: 'comp_corpo' })!.scene).toEqual({ id: 'comp_corpo', name: 'comp_corpo', color: '#c9a176', gloss: 0.1875, opacity: 1 });
    expect(resolverMaterial(semProjeto, { tipo: 'componente', materialId: 'sumiu' })).toBeNull();
  });

  it('W50: acabamento de metal da biblioteca chega com metalness 1 (alumínio e cobre)', () => {
    const c = ctx({
      componentes: {
        comp_aluminio: matBase('comp_aluminio', '#b9bec4', 0.78, { name: 'Alumínio Escovado' }),
        comp_cobre: matBase('comp_cobre', '#b47a4c', 0.78, { name: 'Bronze / Cobre' }),
      },
    });
    // Literais do cena.json do projeto de teste (gloss = 0,75 × 0,78 = 0,585) + metalness 1 (W50)
    // + anisotropia 0,7 do nome "escovado" (W55).
    expect(resolverMaterial(c, { tipo: 'componente', materialId: 'comp_aluminio' })!.scene).toEqual({
      id: 'comp_aluminio',
      name: 'Alumínio Escovado',
      color: '#b9bec4',
      gloss: 0.585,
      opacity: 1,
      metalness: 1,
      anisotropy: { strength: 0.7, rotationDeg: 0 },
    });
    expect(resolverMaterial(c, { tipo: 'componente', materialId: 'comp_cobre' })!.scene.metalness).toBe(1);
  });

  it('bloco m1 sem UV e de dois lados: id m1#nu#ds, sem textures e doubleSided', () => {
    const r = resolverMaterial(ctx(), { tipo: 'bloco', assetId: 'fa1', fmIndex: 0, semUv: true, duplaFace: true })!;
    expect(r.id).toBe('m1#nu#ds');
    expect(r.scene).toEqual({ id: 'm1#nu#ds', name: 'Cinza', color: '#808080', gloss: 0.375, opacity: 1, doubleSided: true });
    expect(r.scene.textures).toBeUndefined();
  });

  it('bloco com textura embutida aprovada: fator branco, slot color, escala do sizeM e uvSource mesh', () => {
    const t = { fileName: 'x.png', mime: 'image/png' as const, bytes: '', sha256: 'ab'.repeat(32), byteLength: 10, width: 2, height: 2 };
    const m2 = { ...fm, id: 'm2', textureIndex: 0, useEmbeddedTexture: true, sizeM: [0.5, 0.5] as [number, number] };
    const c = ctx({ assets: { fa1: asset([m2], [t]) }, embutidas: { [t.sha256]: { textureId: 'bloco-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } } });
    const r = resolverMaterial(c, { tipo: 'bloco', assetId: 'fa1', fmIndex: 0, semUv: false, duplaFace: false })!;
    expect(r.id).toBe('m2');
    expect(r.scene).toEqual({
      id: 'm2',
      name: 'Cinza',
      color: '#ffffff',
      gloss: 0.375,
      opacity: 1,
      textures: [{ slot: 'color', textureId: 'bloco-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
      textureMapping: { scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
      uvSource: 'mesh',
    });
    // Sem UVs, a embutida é removida e o id ganha #nu (a cor volta à do material).
    const nu = resolverMaterial(c, { tipo: 'bloco', assetId: 'fa1', fmIndex: 0, semUv: true, duplaFace: false })!;
    expect(nu.id).toBe('m2#nu');
    expect(nu.scene).toEqual({ id: 'm2#nu', name: 'Cinza', color: '#808080', gloss: 0.375, opacity: 1 });
  });

  it('textura de catálogo do material do projeto vence a embutida aprovada (bloco, mapeamento planar)', () => {
    const catalogo = montarCatalogo([{ key: 'textures/Bricks003/Color.jpg', size: 1, etag: 'c1' }]);
    const t = { fileName: 'x.png', mime: 'image/png' as const, bytes: '', sha256: 'cd'.repeat(32), byteLength: 10, width: 2, height: 2 };
    const m3 = { ...fm, id: 'm3', textureIndex: 0, useEmbeddedTexture: true };
    const projeto = matBase('m3', '#112233', 0.6, { aparencia: { textura: { imagemId: 'catalogo:Bricks003', escalaMetros: 0.5, rotacao: 0, deslocamento: [0, 0], repetir: true } } });
    const c = ctx({
      materiais: { m3: projeto },
      catalogo,
      base: 'app://texturas',
      assets: { fa1: asset([m3], [t]) },
      embutidas: { [t.sha256]: { textureId: 'bloco-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' } },
    });
    const r = resolverMaterial(c, { tipo: 'bloco', assetId: 'fa1', fmIndex: 0, semUv: false, duplaFace: false })!;
    expect(r.scene).toMatchObject({
      color: '#112233',
      textures: [{ slot: 'color', textureId: 'Bricks003:color' }],
      textureMapping: { scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    });
    expect(r.scene.uvSource).toBeUndefined();
    expect(r.scene.color).not.toBe('#ffffff');
  });

  it('B3.6: acabamento comp_* com receita ganha Color procedural planar (sizeM 1/1,35), sem tocar a cor', () => {
    const c = ctx({
      procedurais: true,
      acabamentosProcedurais: new Set(['comp_corpo']),
      componentes: { comp_corpo: matBase('comp_corpo', '#c9a176', 0.25), comp_porta: matBase('comp_porta', '#ede7dc', 0.4) },
    });
    const corpo = resolverMaterial(c, { tipo: 'componente', materialId: 'comp_corpo' })!;
    expect(corpo.scene).toEqual({
      id: 'comp_corpo',
      name: 'comp_corpo',
      color: '#c9a176',
      gloss: 0.1875,
      opacity: 1,
      textures: [{ slot: 'color', textureId: expect.stringMatching(/^proc-[0-9a-f]{16}$/) }],
      textureMapping: { scaleMeters: 1 / 1.35, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    });
    // Sem receita (fora do conjunto injetado), continua só na cor.
    expect(resolverMaterial(c, { tipo: 'componente', materialId: 'comp_porta' })!.scene.textures).toBeUndefined();
    // Material do projeto sobrescrevendo o acabamento sem textura de catálogo: o 3D ainda usa a receita pelo id.
    const cProjeto = ctx({
      procedurais: true,
      acabamentosProcedurais: new Set(['comp_corpo']),
      materiais: { comp_corpo: matBase('comp_corpo', '#b9bec4', 0.65) },
    });
    const sobrescrito = resolverMaterial(cProjeto, { tipo: 'componente', materialId: 'comp_corpo' })!;
    expect(sobrescrito.scene.color).toBe('#b9bec4');
    expect(sobrescrito.scene.textures).toEqual([{ slot: 'color', textureId: expect.stringMatching(/^proc-[0-9a-f]{16}$/) }]);
    // E com a chave desligada (`procedurais` ausente), nada muda em relação à B2.
    expect(resolverMaterial(ctx({ componentes: { comp_corpo: matBase('comp_corpo', '#c9a176', 0.25) } }), { tipo: 'componente', materialId: 'comp_corpo' })!.scene.textures).toBeUndefined();
  });

  it('B3.6: material do projeto com basica:/proc: ganha Color procedural com a escala da aparência', () => {
    const basica = matBase('mat_carvalho', '#ceaa74', 0.45, { aparencia: { textura: { imagemId: 'basica:Wood022', escalaMetros: 1.2, rotacao: 0, deslocamento: [0.1, 0.2], repetir: true } } });
    const brick = matBase('mat_tijolo', '#a7705e', 0.1, { aparencia: { textura: { imagemId: 'proc:brick:#a84e38:#d6cfc4', escalaMetros: 1.2, rotacao: 30, deslocamento: [0, 0], repetir: false } } });
    const c = ctx({ procedurais: true, materiais: { mat_carvalho: basica, mat_tijolo: brick } });
    expect(resolverMaterial(c, { tipo: 'projeto', materialId: 'mat_carvalho' })!.scene).toEqual({
      id: 'mat_carvalho',
      name: 'mat_carvalho',
      color: '#ceaa74',
      gloss: 0.3375,
      opacity: 1,
      textures: [{ slot: 'color', textureId: expect.stringMatching(/^proc-[0-9a-f]{16}$/) }],
      textureMapping: { scaleMeters: 1.2, rotationDeg: 0, offsetMeters: [0.1, 0.2], repeat: true },
    });
    expect(resolverMaterial(c, { tipo: 'projeto', materialId: 'mat_tijolo' })!.scene.textureMapping).toEqual({
      scaleMeters: 1.2,
      rotationDeg: 30,
      offsetMeters: [0, 0],
      repeat: false,
    });
    // Bloco com material do projeto procedural: sem `SceneTexture` registrada no caminho de bloco, segue na cor.
    const fmCarvalho = { ...fm, id: 'mat_carvalho' };
    const cBloco = ctx({ procedurais: true, materiais: { mat_carvalho: basica }, assets: { fa1: asset([fmCarvalho]) } });
    const bloco = resolverMaterial(cBloco, { tipo: 'bloco', assetId: 'fa1', fmIndex: 0, semUv: false, duplaFace: false })!;
    expect(bloco.scene.textures).toBeUndefined();
    expect(bloco.scene.color).toBe('#ceaa74');
  });

  it('sobreposição ajuste {cor:#ff0000} sobre cinza #808080 gloss 0.5 opaco: id m1~8168754991c3', () => {
    const alvo = { tipo: 'bloco' as const, assetId: 'fa1', fmIndex: 0, semUv: false, duplaFace: false, instancia: { 'b:abc:0': { tipo: 'ajuste' as const, cor: '#ff0000' } } };
    const r = resolverMaterial(ctx(), alvo, 'b:abc:0')!;
    expect(r.id).toBe('m1~8168754991c3');
    expect(r.chave).toBe('8168754991c3');
    expect(r.scene.color).toBe('#ff0000');
    // Sem o slot, nada muda.
    expect(resolverMaterial(ctx(), alvo, 'b:outro:0')!.id).toBe('m1');
  });

  it('sobreposição ref troca o material e mantém duplaFace/semUv; ref órfã avisa e é ignorada', () => {
    const avisos: string[] = [];
    const alvo = { tipo: 'bloco' as const, assetId: 'fa1', fmIndex: 0, semUv: true, duplaFace: true, instancia: { 'b:x:0': { tipo: 'ref' as const, materialId: 'mat_a' } } };
    const r = resolverMaterial(ctx({ aviso: (a) => avisos.push(a.codigo) }), alvo, 'b:x:0')!;
    expect(r.scene).toMatchObject({ color: '#808080', doubleSided: true });
    expect(r.scene.textures).toBeUndefined();
    expect(avisos).toEqual([]);
    const orfa = { ...alvo, instancia: { 'b:x:0': { tipo: 'ref' as const, materialId: 'nao_existe' } } };
    expect(resolverMaterial(ctx({ aviso: (a) => avisos.push(a.codigo) }), orfa, 'b:x:0')!.id).toBe('m1#nu#ds');
    expect(avisos).toEqual(['sobreposicao_orfa']);
  });
});

/** Congela em profundidade (objetos e arrays) para provar que o resolvedor não muta a entrada. */
function congelar<T>(v: T): T {
  if (v && typeof v === 'object') {
    for (const x of Object.values(v as Record<string, unknown>)) congelar(x);
    Object.freeze(v);
  }
  return v;
}

describe('B2.3 — idempotência e pureza', () => {
  it('duas chamadas com a mesma entrada devolvem objetos iguais e não mutam a entrada congelada', () => {
    const c = congelar(ctx());
    const alvo = congelar({ tipo: 'bloco' as const, assetId: 'fa1', fmIndex: 0, semUv: false, duplaFace: true });
    const um = resolverMaterial(c, alvo);
    const dois = resolverMaterial(c, alvo);
    expect(dois).toEqual(um);
    expect(um!.id).toBe('m1#ds');
  });

  it('determinístico: 3 execuções dão a mesma chave', () => {
    const c = ctx();
    const alvo = { tipo: 'projeto' as const, materialId: 'mat_a' };
    const chaves = Array.from({ length: 3 }, () => resolverMaterial(c, alvo)!.chave);
    // Determinismo: as três iguais e no formato do hash (o valor literal da cor #808080 não é um dos travados da §1).
    expect(new Set(chaves).size).toBe(1);
    expect(chaves[0]).toMatch(/^[0-9a-f]{12}$/);
  });
});
