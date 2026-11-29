import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATERIALS,
  ProjectStore,
  comandosAplicarMaterialNoElemento,
  comandosEditarMaterialNaInstancia,
  comandosTornarMaterialUnico,
  createEmptyProject,
  hashCacheEsferaMaterial,
  listarMateriaisNaCena,
  normalizarMaterial,
  resolverSlotInstancia,
  slotDeBloco,
  slotDeComponente,
  type Component,
  type Furniture,
  type FurnitureAsset,
  type Wall,
} from './index.ts';

function parede(id: string, order: number, levelId = 'lv_0', typeId = 'wt_alv14'): Wall {
  return {
    id,
    kind: 'wall',
    typeId,
    levelId,
    a: { x: 0, y: order },
    b: { x: 4, y: order },
    baseOffset: 0,
    topLevelId: null,
    height: 2.8,
    topOffset: 0,
    locationLine: 'wallCenter',
    flipped: false,
    noJoinStart: false,
    noJoinEnd: false,
    joinStart: { kind: 'butt', flip: false },
    joinEnd: { kind: 'butt', flip: false },
    sag: 0,
    topProfile: null,
    mark: '',
    comments: '',
    order,
  };
}

function assetBloco(id = 'fa_mesa'): FurnitureAsset {
  return {
    id,
    name: 'Mesa de Jantar',
    sourceFileName: 'mesa.glb',
    sourceFormat: 'glb',
    contentHash: 'abcdef0123456789abcdef0123456789',
    defs: [],
    materials: [
      {
        id: 'fm_tampo',
        name: 'Tampo Carvalho',
        color: '#b48a5a',
        opacity: 1,
        category: 'wood',
        useEmbeddedTexture: true,
      },
    ],
    textures: [],
    bbox: { min: [0, 0, 0], max: [1.6, 0.9, 0.75] },
    stats: {
      vertices: 24,
      triangles: 12,
      definitions: 1,
      textures: 0,
      sourceBytes: 1024,
      assetBytes: 1024,
    },
  };
}

function bloco(id: string, order: number, assetId = 'fa_mesa', levelId = 'lv_0'): Furniture {
  return {
    id,
    kind: 'furniture',
    assetId,
    levelId,
    x: order * 2,
    y: 0,
    z: 0,
    rotation: 0,
    scale: 1,
    mirrored: false,
    name: `Mesa ${id}`,
    order,
  };
}

function componente(id: string, order: number, levelId = 'lv_0'): Component {
  return {
    id,
    kind: 'component',
    familyId: 'fam_armario',
    typeId: null,
    levelId,
    order,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: '',
    values: { corpo: 'comp_carvalho' },
  } as unknown as Component;
}

describe('materialUso (G-materiais-vivo)', () => {
  it('lista materiais realmente usados na cena por origem e contagem', () => {
    const p = createEmptyProject('Uso de Materiais');
    const levelId = Object.keys(p.levels)[0] ?? 'lv_0';
    p.furniture = { assets: { fa_mesa: assetBloco() } };
    p.elements.w1 = parede('w1', 1, levelId, 'wt_alv14');
    p.elements.w2 = parede('w2', 2, levelId, 'wt_alv14');
    p.elements.f1 = bloco('f1', 3, 'fa_mesa', levelId);
    p.elements.c1 = componente('c1', 4, levelId);

    const lista = listarMateriaisNaCena(p);
    const tinta = lista.find((u) => u.materialId === 'mat_tinta');
    expect(tinta?.count).toBe(2);
    expect(tinta?.filtros).toEqual(['arquitetura']);
    expect(tinta?.origemPrincipal).toBe('projeto');

    const carvalho = lista.find((u) => u.materialId === 'comp_carvalho');
    expect(carvalho?.count).toBe(1);
    expect(carvalho?.filtros).toEqual(['componentes']);

    const tampo = lista.find((u) => u.name === 'Tampo Carvalho');
    expect(tampo?.count).toBe(1);
    expect(tampo?.filtros).toEqual(['blocos']);
  });

  it('Tornar único em parede clona material e reatribui SÓ o elemento clicado (1 undo)', () => {
    const p = createEmptyProject('Parede Única');
    const levelId = Object.keys(p.levels)[0] ?? 'lv_0';
    p.elements.w1 = parede('w1', 1, levelId, 'wt_alv14');
    p.elements.w2 = parede('w2', 2, levelId, 'wt_alv14');

    const store = new ProjectStore(p);
    const res = comandosTornarMaterialUnico(store.project, {
      entityId: 'w1',
      materialId: 'mat_tinta',
      origem: 'projeto',
    });
    expect(res).not.toBeNull();

    store.exec({ type: 'batch', commands: res!.commands }, 'makeUnique');
    const w1 = store.project.elements.w1 as Wall;
    const w2 = store.project.elements.w2 as Wall;
    expect(w1.typeId).not.toBe('wt_alv14');
    expect(w2.typeId).toBe('wt_alv14');
    expect(store.project.materials[res!.novoMaterial.id]).toBeDefined();
    const novoTipo = store.project.wallTypes[w1.typeId]!;
    expect(novoTipo.layers.some((l) => l.materialId === res!.novoMaterial.id)).toBe(true);

    store.undo();
    expect((store.project.elements.w1 as Wall).typeId).toBe('wt_alv14');
    expect(store.project.materials[res!.novoMaterial.id]).toBeUndefined();
  });

  it('Tornar único em bloco importado e componente v0.2.7 usa setSobreposicao(ref) só na instância', () => {
    const p = createEmptyProject('Instâncias');
    const levelId = Object.keys(p.levels)[0] ?? 'lv_0';
    const asset = assetBloco();
    p.furniture = { assets: { [asset.id]: asset } };
    p.elements.f1 = bloco('f1', 1, asset.id, levelId);
    p.elements.f2 = bloco('f2', 2, asset.id, levelId);
    p.elements.c1 = componente('c1', 3, levelId);

    const store = new ProjectStore(p);
    const slotF = slotDeBloco(asset, 0);
    const resBloco = comandosTornarMaterialUnico(store.project, {
      entityId: 'f1#0',
      materialId: 'Tampo Carvalho',
      origem: 'bloco',
      slotId: slotF,
    });
    expect(resBloco).not.toBeNull();
    store.exec({ type: 'batch', commands: resBloco!.commands }, 'uniqueBlock');

    const f1 = store.project.elements.f1 as Furniture;
    const f2 = store.project.elements.f2 as Furniture;
    expect(f1.sobreposicoes?.[slotF]).toEqual({ tipo: 'ref', materialId: resBloco!.novoMaterial.id });
    expect(f2.sobreposicoes).toBeUndefined();
    expect(store.project.furniture?.assets[asset.id]?.materials[0]?.color).toBe('#b48a5a');

    const slotC = slotDeComponente('comp_carvalho');
    const resComp = comandosTornarMaterialUnico(store.project, {
      entityId: 'c1',
      materialId: 'comp_carvalho',
      origem: 'componente',
      slotId: slotC,
    });
    expect(resComp).not.toBeNull();
    store.exec({ type: 'batch', commands: resComp!.commands }, 'uniqueComp');
    const c1 = store.project.elements.c1 as Component;
    expect(c1.sobreposicoes?.[slotC]).toEqual({ tipo: 'ref', materialId: resComp!.novoMaterial.id });
  });

  it('comandosAplicarMaterialNoElemento aplica material da biblioteca no alvo e faz upsert quando novo', () => {
    const p = createEmptyProject('Aplicar Biblioteca');
    const levelId = Object.keys(p.levels)[0] ?? 'lv_0';
    const asset = assetBloco();
    p.furniture = { assets: { [asset.id]: asset } };
    p.elements.f1 = bloco('f1', 1, asset.id, levelId);

    const store = new ProjectStore(p);
    const catMat = {
      ...DEFAULT_MATERIALS[0]!,
      id: 'mat_custom_lib',
      name: 'Madeira Nogueira Catálogo',
      color: '#5a3d28',
    };
    const slotF = slotDeBloco(asset, 0);
    const cmds = comandosAplicarMaterialNoElemento(
      store.project,
      { entityId: 'f1', materialId: 'Tampo Carvalho', origem: 'bloco', slotId: slotF },
      catMat,
    );
    expect(cmds.length).toBe(2);
    store.exec({ type: 'batch', commands: cmds }, 'apply');
    expect(store.project.materials.mat_custom_lib?.color).toBe('#5a3d28');
    expect((store.project.elements.f1 as Furniture).sobreposicoes?.[slotF]).toEqual({
      tipo: 'ref',
      materialId: 'mat_custom_lib',
    });
  });

  it('hashCacheEsferaMaterial é determinístico, ignora id/nome, reage a normalEscala/ior/emissivo e preserva legado', () => {
    const base = normalizarMaterial({ ...DEFAULT_MATERIALS[0]! });
    const renomeado = normalizarMaterial({ ...base, id: 'outro_id', name: 'Outro Nome' });
    expect(hashCacheEsferaMaterial(base)).toBe(hashCacheEsferaMaterial(renomeado));

    const comRelevo = normalizarMaterial({
      ...base,
      aparencia: { normalEscala: 1.8 },
    });
    const comIor = normalizarMaterial({
      ...base,
      opacity: 0.35,
      aparencia: { ior: 1.52 },
    });
    const comEmissivo = normalizarMaterial({
      ...base,
      aparencia: { emissivo: { cor: '#ffaa33', forca: 6 } },
    });
    expect(hashCacheEsferaMaterial(comRelevo)).not.toBe(hashCacheEsferaMaterial(base));
    expect(hashCacheEsferaMaterial(comIor)).not.toBe(hashCacheEsferaMaterial(base));
    expect(hashCacheEsferaMaterial(comEmissivo)).not.toBe(hashCacheEsferaMaterial(base));

    // Compatibilidade com projetos antigos: material sem campos novos não ganha chaves extras.
    expect(base.aparencia?.normalEscala).toBeUndefined();
    expect(base.aparencia?.ior).toBeUndefined();
    expect(base.aparencia?.emissivo).toBeUndefined();
  });

  it('resolverSlotInstancia casa fm.id de bloco e comandosEditarMaterialNaInstancia edita só a instância', () => {
    const p = createEmptyProject('Edição por Instância');
    const levelId = Object.keys(p.levels)[0] ?? 'lv_0';
    const asset = assetBloco();
    p.furniture = { assets: { [asset.id]: asset } };
    p.elements.f1 = bloco('f1', 1, asset.id, levelId);
    p.elements.f2 = bloco('f2', 2, asset.id, levelId);
    p.elements.c1 = componente('c1', 3, levelId);
    p.elements.c2 = componente('c2', 4, levelId);

    // Pick pelo id do material do asset (`fm_tampo`) resolve o mesmo slot do asset
    const slotF = resolverSlotInstancia(p, 'f1#0', 'fm_tampo');
    expect(slotF).toBe(slotDeBloco(asset, 0));

    const store = new ProjectStore(p);
    const baseBloco = normalizarMaterial({
      id: 'fm_tampo',
      name: 'Tampo Carvalho',
      color: '#b48a5a',
      hatch: 'none',
      gloss: 0.9,
      opacity: 1,
      cost: 0,
      unit: 'm2',
    });
    const res1 = comandosEditarMaterialNaInstancia(
      store.project,
      { entityId: 'f1#0', materialId: 'fm_tampo', origem: 'bloco', slotId: slotF },
      { ...baseBloco, color: '#224466' },
      baseBloco,
    );
    expect(res1.commands.length).toBe(2);
    store.exec({ type: 'batch', commands: res1.commands }, 'editBlock1');

    const f1 = store.project.elements.f1 as Furniture;
    const f2 = store.project.elements.f2 as Furniture;
    expect(f1.sobreposicoes?.[slotF!]).toEqual({ tipo: 'ref', materialId: res1.material.id });
    expect(f2.sobreposicoes).toBeUndefined();
    expect(store.project.furniture?.assets[asset.id]?.materials[0]?.color).toBe('#b48a5a');

    // Segunda edição na mesma instância reutiliza o mesmo material único sem criar duplicata
    const res2 = comandosEditarMaterialNaInstancia(
      store.project,
      { entityId: 'f1', materialId: res1.material.id, origem: 'bloco', slotId: slotF },
      { ...res1.material, color: '#883322' },
    );
    expect(res2.commands.length).toBe(1);
    expect(res2.material.id).toBe(res1.material.id);

    // Componente da biblioteca também edita só a instância clicada (c1, sem afetar c2)
    const slotC = resolverSlotInstancia(store.project, 'c1', 'comp_carvalho');
    const resComp = comandosEditarMaterialNaInstancia(
      store.project,
      { entityId: 'c1', materialId: 'comp_carvalho', origem: 'componente', slotId: slotC },
      normalizarMaterial({
        id: 'comp_carvalho',
        name: 'Carvalho Componente',
        color: '#112233',
        hatch: 'none',
        gloss: 0.4,
        opacity: 1,
        cost: 0,
        unit: 'm2',
      }),
    );
    store.exec({ type: 'batch', commands: resComp.commands }, 'editComp1');
    expect((store.project.elements.c1 as Component).sobreposicoes?.[slotC!]).toEqual({
      tipo: 'ref',
      materialId: resComp.material.id,
    });
    expect((store.project.elements.c2 as Component).sobreposicoes).toBeUndefined();
    expect(store.project.materials.comp_carvalho).toBeUndefined();
  });
});
