// O cartão diz o que será alterado: tipo, lugar e o que muda, para os comandos das ações e para os crus.
import { describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext, type JsonValue } from '@hestia/action-api';
import { createEmptyProject, ProjectStore } from '@hestia/model';
import { detalharPedido, passoDosComandos } from '../../packages/action-api/src/chatCore/pedido.ts';
import { modelActions } from '../../apps/web/src/actions/model/index.ts';
import { createQueryActions } from '../../apps/web/src/actions/query/index.ts';
import { bibliotecaActions } from '../../apps/web/src/actions/biblioteca/index.ts';
import { instalacoesActions } from '../../apps/web/src/actions/instalacoes/index.ts';
import { resolveText } from '../../apps/web/src/editor/i18n.ts';
import { rotuloDoPasso } from '../../apps/web/src/chat/passos.ts';
import { parseChatEvent } from '../../apps/web/src/chat/client.ts';

function cenario() {
  const store = new ProjectStore(createEmptyProject('pt'));
  const registry = createActionRegistry([...modelActions, ...instalacoesActions, ...bibliotecaActions, ...createQueryActions({ selection: () => [] })]);
  let seq = 0;
  const ctx = (): ActionContext => ({
    sessionId: 'ui',
    pluginId: null,
    rev: store.version,
    read: () => structuredClone(store.project) as unknown as { readonly [key: string]: unknown },
    newId: (p: string) => `${p}_${++seq}`,
  });
  const consultar = async (kind: string, params: Readonly<Record<string, JsonValue>>) =>
    (await registry.run(kind, params, ctx())).result;
  const exec = (commands: readonly unknown[]) => commands.forEach((c) => store.exec(c as never));
  const rodar = async (id: string, params: Record<string, JsonValue>) => {
    const saida = await registry.run(id, params, ctx());
    exec(saida.commands ?? []);
    return saida;
  };
  const levelId = store.project.levels[0]!.id;
  return { store, registry, ctx, consultar, exec, rodar, levelId };
}

/** Sala 4 x 3 com porta, janela e uma peça. */
async function sala() {
  const c = cenario();
  const { levelId } = c;
  const cantos = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
  const paredes: string[] = [];
  for (let i = 0; i < 4; i++) {
    const s = await c.rodar('parede.criar', { levelId, a: cantos[i]!, b: cantos[(i + 1) % 4]! });
    paredes.push((s.result as { id: string }).id);
  }
  await c.rodar('ambiente.criar', { levelId, nome: 'Sala', contorno: cantos });
  const tipos = Object.values(c.store.project.openingTypes);
  const criar = async (kind: string, hostId: string) =>
    c.rodar('abertura.criar', { hostId, typeId: tipos.find((t) => t.kind === kind)!.id });
  const porta = ((await criar('door', paredes[0]!)).result as { id: string }).id;
  const janela = ((await criar('window', paredes[2]!)).result as { id: string }).id;
  const peca = ((await c.rodar('componente.inserir', { familyId: 'fam_vaso_sanitario', levelId, x: 1, y: 1 })).result as { id: string }).id;
  const ambiente = Object.values(c.store.project.elements).find((e) => e.kind === 'room')!.id;
  return { ...c, ids: { parede: paredes[2]!, porta, janela, ambiente, peca }, paredes };
}

const TIPOS = ['parede', 'porta', 'janela', 'ambiente', 'peca'] as const;
const PATCH_DE_ALTERAR = {
  parede: { height: 3.2 },
  porta: { mark: 'P9' },
  janela: { sillOverride: 1.2 },
  ambiente: { name: 'Estar' },
  peca: { rotation: Math.PI / 2 },
};
const PATCH_DE_MOVER = {
  parede: { a: { x: 4, y: 3.5 }, b: { x: 0, y: 3.5 } },
  porta: { offset: 1 },
  janela: { offset: 1 },
  ambiente: { point: { x: 1, y: 1 } },
  peca: { x: 2, y: 1.5 },
};
const comando = (tipo: (typeof TIPOS)[number], id: string, patch: object): unknown =>
  tipo === 'ambiente' ? { type: 'updateRoom', id, patch } : tipo === 'peca' ? { type: 'updateComponent', id, patch } : { type: 'updateElements', ids: [id], patch };

describe('o que o cartão diz de cada elemento', () => {
  it.each(TIPOS)('alterar %s', async (tipo) => {
    const c = await sala();
    const d = await detalharPedido(c.consultar, 'mutate', {}, [comando(tipo, c.ids[tipo], PATCH_DE_ALTERAR[tipo])]);
    expect(d.itens).toEqual([{ op: 'alterar', tipo, n: 1 }]);
    expect(d.alvos).toMatchObject([{ op: 'alterar', tipo, lugar: { pavimento: expect.any(String) } }]);
    expect(d.alvos?.[0]?.mudancas?.map((m) => m.campo)).toEqual([
      { parede: 'altura', porta: 'marca', janela: 'peitoril', ambiente: 'nome', peca: 'rotacao' }[tipo],
    ]);
  });

  it.each(TIPOS)('mover %s', async (tipo) => {
    const c = await sala();
    const d = await detalharPedido(c.consultar, 'mutate', {}, [comando(tipo, c.ids[tipo], PATCH_DE_MOVER[tipo])]);
    expect(d.itens).toEqual([{ op: 'mover', tipo, n: 1 }]);
    expect(d.alvos?.[0]?.mudancas).toEqual([
      tipo === 'porta' || tipo === 'janela'
        ? { campo: 'posicao', de: expect.any(Number), para: expect.any(Number), canto: 'oeste' }
        : { campo: 'deslocamento', leste: expect.any(Number), norte: expect.any(Number) },
    ]);
  });

  it.each(TIPOS)('apagar %s (ação)', async (tipo) => {
    const c = await sala();
    const saida = await c.registry.run('elemento.apagar', { ids: [c.ids[tipo]] }, c.ctx());
    const d = await detalharPedido(c.consultar, 'elemento.apagar', { ids: [c.ids[tipo]] }, saida.commands ?? []);
    expect(d.itens).toEqual([{ op: 'excluir', tipo, n: 1 }]);
    expect(d.alvos).toMatchObject([{ op: 'excluir', tipo }]);
  });

  it.each(TIPOS)('criar %s', async (tipo) => {
    const c = await sala();
    const elemento = c.store.project.elements[c.ids[tipo]] as unknown as Record<string, unknown>;
    const d = await detalharPedido(c.consultar, 'mutate', {}, [
      tipo === 'parede' ? { type: 'addWall', wall: elemento } :
      tipo === 'ambiente' ? { type: 'addRoom', room: elemento } :
      tipo === 'peca' ? { type: 'addComponent', component: elemento } : { type: 'addOpening', opening: elemento },
    ]);
    expect(d.itens).toEqual([{ op: 'criar', tipo, n: 1 }]);
    expect(d.alvos).toBeUndefined();
    expect(d.lugar?.pavimento).toEqual(expect.any(String));
  });

  it('parede.editar: diz o lado, o ambiente e a espessura antes e depois', async () => {
    const c = await sala();
    const atual = c.store.project.elements[c.ids.parede] as { typeId: string };
    const espessura = (t: { layers: { thickness: number }[] }) => t.layers.reduce((s, l) => s + l.thickness, 0);
    const outro = Object.values(c.store.project.wallTypes).find(
      (t) => t.family !== 'curtain' && Math.abs(espessura(t) - espessura(c.store.project.wallTypes[atual.typeId]!)) > 0.001,
    )!;
    const params = { id: c.ids.parede, patch: { typeId: outro.id } };
    const saida = await c.registry.run('parede.editar', params, c.ctx());
    const d = await detalharPedido(c.consultar, 'parede.editar', params, saida.commands ?? []);
    expect(d.alvos).toMatchObject([{ op: 'alterar', tipo: 'parede', lugar: { ambiente: 'Sala', parede: 'norte' } }]);
    expect(d.alvos?.[0]?.mudancas?.[0]).toMatchObject({ campo: 'espessura', para: expect.any(Number), de: expect.any(Number) });
    expect(parseChatEvent({ type: 'proposal', threadId: 't', proposalId: 'p', title: 'x', summary: '', detalhe: d })).toMatchObject({ detalhe: d });
  });

  it('muitos elementos viram contagem por tipo', async () => {
    const c = await sala();
    const d = await detalharPedido(c.consultar, 'mutate', {}, [{ type: 'deleteElements', ids: [...c.paredes, c.ids.peca] }]);
    expect(d.alvos).toBeUndefined();
    expect(d.itens).toEqual([{ op: 'excluir', tipo: 'parede', n: 4 }, { op: 'excluir', tipo: 'peca', n: 1 }]);
  });
});

describe('posição e tamanho do vão', () => {
  it('mover porta diz de onde para onde, do canto oeste, qualquer que seja o sentido da parede', async () => {
    const c = await sala();
    // A parede sul vai de oeste para leste; a norte, ao contrário.
    const porta = await detalharPedido(c.consultar, 'mutate', {}, [{ type: 'updateElements', ids: [c.ids.porta], patch: { offset: 1 } }]);
    expect(porta.alvos?.[0]?.mudancas?.[0]).toEqual({ campo: 'posicao', de: 2, para: 1, canto: 'oeste' });
    const janela = await detalharPedido(c.consultar, 'mutate', {}, [{ type: 'updateElements', ids: [c.ids.janela], patch: { offset: 1 } }]);
    expect(janela.alvos?.[0]?.mudancas?.[0]).toEqual({ campo: 'posicao', de: 2, para: 3, canto: 'oeste' });
  });

  it('criar porta traz largura, altura e posição', async () => {
    const c = await sala();
    const tipo = Object.values(c.store.project.openingTypes).find((t) => t.kind === 'door')!;
    const params = { hostId: c.paredes[1]!, typeId: tipo.id, offset: 1 };
    const saida = await c.registry.run('abertura.criar', params, c.ctx());
    const d = await detalharPedido(c.consultar, 'abertura.criar', params, saida.commands ?? []);
    expect(d.medidas).toEqual([
      { campo: 'largura', para: tipo.width },
      { campo: 'altura', para: tipo.height },
      { campo: 'posicao', para: 1, canto: 'sul' },
    ]);
  });
});

describe('componentes dizem o que são', () => {
  it('nome da família, marca antes e depois e posição ao longo da parede', async () => {
    const c = await sala();
    const familia = c.store.project.componentFamilies!['fam_vaso_sanitario']!.nome;
    // A peça passa a ficar encostada na parede sul.
    c.exec([{ type: 'updateComponent', id: c.ids.peca, patch: { x: 3, y: 0.1 } }]);
    const d = await detalharPedido(c.consultar, 'mutate', {}, [{ type: 'updateComponent', id: c.ids.peca, patch: { x: 1, mark: 'T1' } }]);
    expect(d.alvos?.[0]?.item).toBe(familia);
    expect(d.alvos?.[0]?.mudancas).toEqual([
      { campo: 'posicao', de: 3, para: 1, canto: 'oeste' },
      { campo: 'marca', de: '', para: 'T1' },
    ]);
    const passo = passoDosComandos([{ type: 'updateComponent', id: c.ids.peca, patch: { mark: 'T1' } }], () => 'component', () => familia);
    expect(resolveText(rotuloDoPasso(passo), 'pt')).toBe(`Alterar ${familia}`);
  });

  it('criar um componente diz o nome dele', async () => {
    const c = await sala();
    const params = { familyId: 'fam_vaso_sanitario', levelId: c.levelId, x: 2, y: 2 };
    const saida = await c.registry.run('componente.inserir', params, c.ctx());
    const d = await detalharPedido(c.consultar, 'componente.inserir', params, saida.commands ?? []);
    expect(d.nome).toBe(c.store.project.componentFamilies!['fam_vaso_sanitario']!.nome);
  });
});
