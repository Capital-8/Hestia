/**
 * W9o/B4.2/B4.5 — comando `setSobreposicao`: um passo de desfazer, `aplicarATodas` e validações.
 * Valores literais: cor `#ff0000`, slot derivado do contentHash do asset de teste e materiais do catálogo.
 */
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  buildFurnitureAsset,
  createEmptyProject,
  migrateProject,
  serializeProject,
  slotDeBloco,
  type Component,
  type Furniture,
  type FurnitureImportInput,
} from './index.ts';
import { FAMILIA_ARMARIO } from './familia/exemplos.ts';

function entrada(cor: [number, number, number] = [0.5, 0.25, 0.1]): FurnitureImportInput {
  return {
    name: 'Mesa',
    sourceFileName: 'mesa.glb',
    sourceFormat: 'glb',
    defs: [
      {
        id: 'd1',
        name: 'Corpo',
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        groups: [{ start: 0, count: 3, materialIndex: 0 }],
      },
    ],
    materials: [
      { name: 'Madeira', color: cor, opacity: 1, category: 'wood' },
      { name: 'Tecido', color: [1, 1, 1], opacity: 1, category: 'fabric' },
    ],
    textures: [],
    stats: { sourceBytes: 0 },
  };
}

function instancia(id: string, assetId: string, levelId: string, x = 0): Omit<Furniture, 'order'> {
  return { id, kind: 'furniture', assetId, levelId, x, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: 'Mesa' };
}

function loja(): { store: ProjectStore; slot: string; nivel: string; asset: ReturnType<typeof buildFurnitureAsset> } {
  const store = new ProjectStore(createEmptyProject('Sobreposições'));
  const nivel = store.project.levels[0]!.id;
  const asset = buildFurnitureAsset(entrada(), 'fa1');
  store.exec({ type: 'addFurnitureAsset', asset });
  for (const [i, id] of ['f1', 'f2', 'f3'].entries()) store.exec({ type: 'addFurniture', furniture: instancia(id, 'fa1', nivel, i) });
  return { store, slot: slotDeBloco(asset, 0), nivel, asset };
}

const sobrepor = (id: string, slot: string, valor: { tipo: 'ajuste'; cor?: string } | null, todas = false) =>
  ({ type: 'setSobreposicao', alvo: { kind: 'furniture', id }, slot, valor, ...(todas ? { aplicarATodas: true } : {}) }) as const;

describe('W9o — setSobreposicao em móvel importado', () => {
  it('aplica em UMA de três instâncias do mesmo asset e um undo volta ao estado anterior', () => {
    const { store, slot } = loja();
    const antes = structuredClone(store.project.elements.f1);
    store.exec(sobrepor('f1', slot, { tipo: 'ajuste', cor: '#ff0000' }));
    expect((store.project.elements.f1 as Furniture).sobreposicoes).toEqual({ [slot]: { tipo: 'ajuste', cor: '#ff0000' } });
    expect((store.project.elements.f2 as Furniture).sobreposicoes).toBeUndefined();
    expect((store.project.elements.f3 as Furniture).sobreposicoes).toBeUndefined();
    expect(store.undoLabel).toBe('Sobrepor material');
    store.undo();
    expect(store.project.elements.f1).toEqual(antes);
    expect((store.project.elements.f1 as Furniture).sobreposicoes).toBeUndefined();
    store.redo();
    expect((store.project.elements.f1 as Furniture).sobreposicoes).toEqual({ [slot]: { tipo: 'ajuste', cor: '#ff0000' } });
  });

  it('aplicarATodas põe nas três e UM undo desfaz as três', () => {
    const { store, slot } = loja();
    store.exec(sobrepor('f1', slot, { tipo: 'ajuste', cor: '#ff0000' }, true));
    for (const id of ['f1', 'f2', 'f3']) {
      expect((store.project.elements[id] as Furniture).sobreposicoes).toEqual({ [slot]: { tipo: 'ajuste', cor: '#ff0000' } });
    }
    store.undo();
    for (const id of ['f1', 'f2', 'f3']) expect((store.project.elements[id] as Furniture).sobreposicoes).toBeUndefined();
  });

  it('valor null remove só o slot; o campo desaparece quando o mapa esvazia', () => {
    const { store, slot } = loja();
    store.exec(sobrepor('f1', slot, { tipo: 'ajuste', cor: '#ff0000' }));
    expect(store.undoLabel).toBe('Sobrepor material');
    store.exec(sobrepor('f1', slot, null));
    expect(store.undoLabel).toBe('Remover sobreposição de material');
    expect('sobreposicoes' in (store.project.elements.f1 as Furniture)).toBe(false);
  });

  it('cor inválida lança e não altera o projeto', () => {
    const { store, slot } = loja();
    const antes = serializeProject(store.project);
    expect(() => store.exec(sobrepor('f1', slot, { tipo: 'ajuste', cor: 'vermelho' }))).toThrow(/inválida/i);
    expect(serializeProject(store.project)).toBe(antes);
  });

  it('slot de outro asset lança; slot de componente num móvel lança; índice fora do asset lança', () => {
    const { store, nivel } = loja();
    const outro = buildFurnitureAsset(entrada([0, 0, 0]), 'fa2');
    store.exec({ type: 'addFurnitureAsset', asset: outro });
    store.exec({ type: 'addFurniture', furniture: instancia('f4', 'fa2', nivel) });
    expect(() => store.exec(sobrepor('f1', slotDeBloco(outro, 0), { tipo: 'ajuste', cor: '#ff0000' }))).toThrow(/outro móvel/i);
    expect(() => store.exec(sobrepor('f1', 'c:comp_corpo', { tipo: 'ajuste', cor: '#ff0000' }))).toThrow(/componente/i);
    expect(() => store.exec(sobrepor('f1', slotDeBloco({ contentHash: '0123456789ab' }, 0), { tipo: 'ajuste', cor: '#ff0000' }))).toThrow(/outro móvel/i);
    expect(() => store.exec(sobrepor('f1', slotDeBloco(store.project.furniture!.assets.fa1!, 9), { tipo: 'ajuste', cor: '#ff0000' }))).toThrow(/não existe no móvel/i);
  });

  it('ref para material inexistente lança; ref existente grava o id', () => {
    const { store, slot } = loja();
    expect(() => store.exec(sobrepor('f1', slot, { tipo: 'ref', materialId: 'mat_nao_existe' } as never))).toThrow(/Material inexistente/i);
    const materialId = Object.keys(store.project.materials)[0]!;
    store.exec(sobrepor('f1', slot, { tipo: 'ref', materialId } as never));
    expect((store.project.elements.f1 as Furniture).sobreposicoes).toEqual({ [slot]: { tipo: 'ref', materialId } });
  });

  it('serialização e structuredClone preservam o campo', () => {
    const { store, slot } = loja();
    store.exec(sobrepor('f1', slot, { tipo: 'ajuste', cor: '#ff0000' }));
    const esperado = { [slot]: { tipo: 'ajuste', cor: '#ff0000' } };
    expect((structuredClone(store.project).elements.f1 as Furniture).sobreposicoes).toEqual(esperado);
    const texto = serializeProject(store.project);
    const lido = migrateProject(JSON.parse(texto));
    expect((lido.elements.f1 as Furniture).sobreposicoes).toEqual(esperado);
    expect(lido).toEqual(store.project);
  });
});

describe('W9o — setSobreposicao em componente (aplicarATodas pela família)', () => {
  function lojaComponentes(): ProjectStore {
    const store = new ProjectStore(createEmptyProject('Componentes'));
    const nivel = store.project.levels[0]!.id;
    store.exec({ type: 'upsertFamily', family: structuredClone(FAMILIA_ARMARIO) });
    const comp = (id: string, x: number): Omit<Component, 'order'> => ({
      id, kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: nivel,
      x, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
    });
    store.exec({ type: 'addComponent', component: comp('c1', 0) });
    store.exec({ type: 'addComponent', component: comp('c2', 1) });
    return store;
  }

  it('aplicarATodas copia para as duas instâncias da mesma família e um undo desfaz as duas', () => {
    const store = lojaComponentes();
    store.exec({ type: 'setSobreposicao', alvo: { kind: 'component', id: 'c1' }, slot: 'c:comp_corpo', valor: { tipo: 'ajuste', gloss: 0.5 }, aplicarATodas: true });
    const esperado = { 'c:comp_corpo': { tipo: 'ajuste', gloss: 0.5 } };
    expect((store.project.elements.c1 as Component).sobreposicoes).toEqual(esperado);
    expect((store.project.elements.c2 as Component).sobreposicoes).toEqual(esperado);
    store.undo();
    expect((store.project.elements.c1 as Component).sobreposicoes).toBeUndefined();
    expect((store.project.elements.c2 as Component).sobreposicoes).toBeUndefined();
  });

  it('slot de bloco num componente e material de grupo desconhecido lançam', () => {
    const store = lojaComponentes();
    expect(() => store.exec({ type: 'setSobreposicao', alvo: { kind: 'component', id: 'c1' }, slot: 'b:0123456789ab:0', valor: { tipo: 'ajuste', cor: '#ff0000' } })).toThrow(/móvel importado/i);
    expect(() => store.exec({ type: 'setSobreposicao', alvo: { kind: 'component', id: 'c1' }, slot: 'c:nao_existe', valor: { tipo: 'ajuste', cor: '#ff0000' } })).toThrow(/não existe no componente/i);
    store.exec({ type: 'setSobreposicao', alvo: { kind: 'component', id: 'c1' }, slot: 'c:comp_nogueira', valor: { tipo: 'ajuste', cor: '#5c3c28' } });
    expect((store.project.elements.c1 as Component).sobreposicoes).toEqual({ 'c:comp_nogueira': { tipo: 'ajuste', cor: '#5c3c28' } });
  });

  it('alvo inexistente lança', () => {
    const store = lojaComponentes();
    expect(() => store.exec({ type: 'setSobreposicao', alvo: { kind: 'component', id: 'nao' }, slot: 'c:comp_corpo', valor: null })).toThrow(/Não é um componente/i);
    expect(() => store.exec({ type: 'setSobreposicao', alvo: { kind: 'furniture', id: 'nao' }, slot: 'b:0123456789ab:0', valor: null })).toThrow(/Não é um móvel/i);
  });
});
