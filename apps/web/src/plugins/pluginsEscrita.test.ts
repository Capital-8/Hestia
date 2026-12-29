import { describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext, type ActionResult, type ProjectSnapshot } from '@hestia/action-api';
import { ligacoesAbertas } from '@hestia/tools';
import { PluginIdIssuer, ProjectStore, createEmptyProject, makeWall, migrateProject, serializeProject } from '@hestia/model';
import { pluginModelApi } from '@hestia/plugin-api';
import { contentActions } from '../actions/content/index.ts';
import { instalacoesActions } from '../actions/instalacoes/index.ts';
import { projectActions } from '../actions/project/index.ts';
import { createModelPort, setPluginInfoResolver } from './appModelPort.ts';

const PID = 'dev.exemplo.escrita';
const registry = createActionRegistry([...instalacoesActions, ...contentActions, ...projectActions]);

function setup() {
  const store = new ProjectStore(createEmptyProject('pt'));
  const issuer = new PluginIdIssuer();
  const { model } = createModelPort(() => store, issuer);
  setPluginInfoResolver(() => ({ name: 'Teste', dataSchema: 1, version: '1.0.0' }));
  const ctx = (): ActionContext => ({
    sessionId: 'plugin',
    pluginId: PID,
    rev: 1,
    read: () => structuredClone(store.project) as unknown as ProjectSnapshot,
    newId: (prefix) => issuer.issue(PID, prefix),
  });
  const raw = (id: string, params: Record<string, unknown> = {}): Promise<ActionResult> => registry.run(id, params, ctx());
  const run = async (id: string, params: Record<string, unknown> = {}): Promise<ActionResult> => {
    const r = await raw(id, params);
    const commands = [...(r.commands ?? [])];
    const res = model.apply(PID, id, commands);
    expect(res, `${id}: ${JSON.stringify(res)}`).toEqual({ ok: true, applied: commands.length });
    return r;
  };
  return { store, issuer, model, raw, run };
}

function paredes(store: ProjectStore): void {
  const pts = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % 4]!;
    store.exec({ type: 'addWall', wall: makeWall({ id: `w${i + 1}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b }) });
  });
}

describe('plugins escrevem instalações pela porta real', () => {
  it('cada ação de instalações com pluginId passa no lote e deixa o projeto salvo/reaberto válido', async () => {
    const { store, run } = setup();
    paredes(store);
    const casos: Array<[string, Record<string, unknown>]> = [
      ['tubo.criar', { dominio: 'agua_fria', dn: 25, a: { x: 0, y: 8, z: 0.5 }, b: { x: 2, y: 8, z: 0.5 } }],
      ['tubo.criar', { dominio: 'agua_quente', dn: 22, a: { x: 0, y: 9, z: 0.5 }, b: { x: 2, y: 9, z: 0.5 } }],
      ['tubo.criar', { dominio: 'esgoto', dn: 100, a: { x: 0, y: 10, z: 0.5 }, b: { x: 2, y: 10, z: 0.5 }, declividade: 0 }],
      ['tubo.criar', { dominio: 'ventilacao', dn: 50, a: { x: 0, y: 11, z: 0.5 }, b: { x: 2, y: 11, z: 0.5 } }],
      ['tubo.criar', { dominio: 'pluvial', dn: 100, a: { x: 0, y: 12, z: 0.5 }, b: { x: 2, y: 12, z: 0.5 }, declividade: 0 }],
      ['tubo.criar', { dominio: 'gas', dn: 20, a: { x: 0, y: 13, z: 0.5 }, b: { x: 2, y: 13, z: 0.5 } }],
      ['eletroduto.criar', { dn: 20, a: { x: 0, y: 14, z: 0.5 }, b: { x: 2, y: 14, z: 0.5 } }],
      ['duto.criar', { dominio: 'ar_insuflamento', dn: 200, a: { x: 0, y: 15, z: 2.7 }, b: { x: 2, y: 15, z: 2.7 } }],
      ['eletrocalha.criar', { largura: 100, a: { x: 0, y: 16, z: 2.6 }, b: { x: 2, y: 16, z: 2.6 } }],
    ];
    for (const [id, params] of casos) await run(id, params);
    await run('caixa.criar', { levelId: 'lv_0', paredeId: 'w1', posicaoAoLongo: 0.4, lado: 'esquerda' });
    const tomada = await run('ponto.criar', { tipo: 'tomada', levelId: 'lv_0', paredeId: 'w1', posicaoAoLongo: 1.0, lado: 'esquerda' });
    const tomadaId = (tomada.result as { id: string }).id;
    const quadro = await run('quadro.criar', { levelId: 'lv_0', paredeId: 'w1', posicaoAoLongo: 2.0, lado: 'esquerda', posicoes: 8 });
    const quadroId = (quadro.result as { id: string }).id;
    const circuito = await run('circuito.criar', { nome: 'C1', tipo: 'tomadas_uso_geral', quadroId, pontos: [{ componenteId: tomadaId, potenciaVA: 600 }] });
    const circuitoId = (circuito.result as { id: string }).id;
    expect(store.project.elements[tomadaId]).toBeDefined();
    expect(store.project.circuitosEletricos?.[circuitoId]?.pontos).toHaveLength(1);

    const vaso = await run('aparelho.criar', { tipo: 'vaso', levelId: 'lv_0', x: 2, y: 2 });
    expect(store.project.elements[(vaso.result as { id: string }).id]).toBeDefined();

    // Abrir e salvar depois do lote mantém tudo.
    const texto = serializeProject(store.project);
    const reaberto = migrateProject(JSON.parse(texto));
    expect(Object.keys(reaberto.elements).length).toBe(Object.keys(store.project.elements).length);
    expect(reaberto.circuitosEletricos?.[circuitoId]?.nome).toBe('C1');

    // Um passo de desfazer do modelo por ação.
    const antes = Object.keys(store.project.elements).length;
    const r = await run('caixa.criar', { levelId: 'lv_0', paredeId: 'w2', posicaoAoLongo: 1, lado: 'esquerda' });
    expect(Object.keys(store.project.elements).length).toBeGreaterThan(antes);
    store.undo();
    expect(Object.keys(store.project.elements).length).toBe(antes);
    expect(r.commands?.length).toBeGreaterThan(0);
  });

  it('estaca, eixo e nível criam pelo lote do plugin; editar/apagar nível e id inventado recusam', async () => {
    const { store, issuer, model, run, raw } = setup();
    const estacaId = issuer.issue(PID, 'pl');
    const pile = { id: estacaId, kind: 'pile', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 1, y: 1 }, rotation: 0, length: 4, topOffset: 0, mark: '', comments: '' };
    expect(model.apply(PID, 'estaca', [{ type: 'addPile', pile }])).toEqual({ ok: true, applied: 1 });
    expect(store.project.elements[estacaId]?.kind).toBe('pile');

    await run('grade.criar', { points: [{ x: 0, y: 0 }, { x: 0, y: 5 }] });
    expect(store.project.grids?.length).toBe(1);
    const nivel = await run('nivel.criar', { name: 'Pavimento 2', elevation: 3 });
    const nivelId = (nivel.result as { id: string }).id;
    expect(store.project.levels.some((l) => l.id === nivelId)).toBe(true);
    const editar = await raw('nivel.editar', { levelId: nivelId, name: 'Editado' });
    const rejeita = model.apply(PID, 'editar nível', [...(editar.commands ?? [])]);
    expect(rejeita.ok).toBe(false);
    if (!rejeita.ok) expect(rejeita.error).toMatch(/nível/i);
    expect(store.project.levels.find((l) => l.id === nivelId)?.name).toBe('Pavimento 2');
    const apagar = model.apply(PID, 'apagar nível', [{ type: 'deleteLevel', id: nivelId }]);
    expect(apagar.ok).toBe(false);
    if (!apagar.ok) expect(apagar.error).toMatch(/permitido/);
    const inventado = model.apply(PID, 'inventado', [{ type: 'addPile', pile: { ...pile, id: 'inventado' } }]);
    expect(inventado.ok).toBe(false);
  });

  it('pórtico: pilar, viga, sapata, estaca e armadura num lote só, desfeito com um desfazer', async () => {
    const { store, issuer, model, raw } = setup();
    const p = (await raw('pilar.criar', { levelId: 'lv_0', at: { x: 0, y: 0 } })).commands?.[0] as { type: 'addColumn'; column: { id: string; typeId: string; levelId: string } };
    const v = (await raw('viga.criar', { levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } })).commands?.[0] as { type: 'addBeam'; beam: { id: string; typeId: string; levelId: string } };
    const s = (await raw('sapata.criar', { levelId: 'lv_0', at: { x: 0, y: 0 } })).commands?.[0] as { type: 'addFooting'; footing: { id: string; typeId: string; levelId: string } };
    const estacaId = issuer.issue(PID, 'pl');
    const pile = { id: estacaId, kind: 'pile', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 0, y: 0 }, rotation: 0, length: 5, topOffset: 0, mark: '', comments: '', armadura: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 }] };
    const commands = [p, v, s, { type: 'addPile', pile }];
    const antes = store.project;
    expect(model.apply(PID, 'pórtico', commands)).toEqual({ ok: true, applied: 4 });
    expect(store.project.elements[p.column.id]?.kind).toBe('column');
    expect(store.project.elements[v.beam.id]?.kind).toBe('beam');
    expect(store.project.elements[s.footing.id]?.kind).toBe('footing');
    expect(store.project.elements[estacaId]?.kind).toBe('pile');
    store.undo();
    expect(store.project).toEqual(antes);
    expect(store.canUndo).toBe(false);
  });

  it('sem permissão model.write nada passa pelo portão da porta', async () => {
    const { store, issuer } = setup();
    const { model } = createModelPort(() => store, issuer);
    const sem = pluginModelApi(model, PID, () => ['model.read']);
    const r = sem.apply('x', [{ type: 'upsertLevel', level: { id: issuer.issue(PID, 'lv'), name: 'X', elevation: 3, viewRange: { top: 2.3, cut: 1.2, bottom: 0, depth: 0, direction: 'down' } } }]);
    expect(r).toMatchObject({ ok: false, index: -1 });
    if (!r.ok) expect(r.error).toMatch(/permission_denied: model.write/);
    expect(store.project.levels.length).toBe(2);
  });

  it('instalacao.ligar liga porta aberta e achata batch interno em comandos permitidos', async () => {
    const { store, model, raw, run } = setup();
    const vaso = await run('aparelho.criar', { tipo: 'vaso', levelId: 'lv_0', x: 3.5, y: 1.5 });
    const vasoId = (vaso.result as { id: string }).id;
    const port = ligacoesAbertas(store.project).find((l) => l.componentId === vasoId && l.lig.dominio === 'esgoto');
    expect(port).toBeDefined();
    const pos = port!.lig.posicaoMundo;
    await run('tubo.criar', { dominio: 'esgoto', dn: 100, declividade: 0, a: { x: pos[0] - 1, y: pos[1], z: pos[2] }, b: { x: pos[0] + 2, y: pos[1], z: pos[2] } });
    const r = await raw('instalacao.ligar', { ids: [vasoId] });
    expect((r.commands ?? []).some((c) => (c as { type?: string }).type === 'batch')).toBe(false);
    const res = model.apply(PID, 'ligar', [...(r.commands ?? [])]);
    expect(res).toMatchObject({ ok: true });
    expect((r.result as { ligadas: number }).ligadas).toBeGreaterThanOrEqual(1);
  });
});
