import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import { makePile } from './footing.ts';
import { DEFAULT_GRID_TYPE_ID, type GridType } from './grid.ts';
import { ProjectStore } from './history.ts';
import { makeLevel } from './level.ts';
import { PluginIdIssuer, applyPluginBatch, rehearsePluginBatch, type PluginBatchOptions } from './pluginCommands.ts';
import type { Component } from './types.ts';

const PID = 'dev.exemplo.mep';

function setup() {
  const store = new ProjectStore(createEmptyProject('pt'));
  const issuer = new PluginIdIssuer();
  const opts = (commands: unknown, extra: Partial<PluginBatchOptions> = {}): PluginBatchOptions => ({
    pluginId: PID,
    label: 'Teste: mep',
    commands,
    isIssuedId: (id) => issuer.has(PID, id),
    ...extra,
  });
  const run = (commands: unknown, extra: Partial<PluginBatchOptions> = {}) => applyPluginBatch(store, opts(commands, extra));
  return { store, issuer, run, opts };
}

const component = (id: string, familyId: string, typeId: string | null = null): Omit<Component, 'order'> => ({
  id,
  kind: 'component',
  familyId,
  typeId,
  levelId: 'lv_0',
  x: 1,
  y: 2,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: id,
});

describe('pluginCommandsMep: famílias e componentes', () => {
  it('upsertFamily aceita família nova com prefixo do plugin e biblioteca igual; recusa conteúdo alterado e sobrescrita', () => {
    const { store, run } = setup();
    const daBiblioteca = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    expect(run([{ type: 'upsertFamily', family: structuredClone(daBiblioteca) }]).ok).toBe(true);
    expect(store.project.componentFamilies?.['fam_tomada']).toEqual(daBiblioteca);

    const alterada = structuredClone(daBiblioteca);
    alterada.nome = 'Outra';
    const antes = store.project;
    const r1 = run([{ type: 'upsertFamily', family: alterada }]);
    expect(r1.ok).toBe(false);
    expect(store.project).toBe(antes);

    const propria = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    propria.id = `${PID}:minha`;
    expect(run([{ type: 'upsertFamily', family: propria }]).ok).toBe(true);
    expect(store.project.componentFamilies?.[`${PID}:minha`]?.id).toBe(`${PID}:minha`);

    // A pessoa editou a família do projeto: o plugin não pode sobrescrever.
    const editada = structuredClone(daBiblioteca);
    editada.nome = 'Editada pela pessoa';
    store.exec({ type: 'upsertFamily', family: editada });
    const r2 = run([{ type: 'upsertFamily', family: structuredClone(daBiblioteca) }]);
    expect(r2.ok).toBe(false);

    const deOutro = structuredClone(propria);
    deOutro.id = 'dev.outro.plugin:x';
    expect(run([{ type: 'upsertFamily', family: deOutro }]).ok).toBe(false);
    expect(run([{ type: 'deleteFamily', id: 'fam_tomada' }]).ok).toBe(false);
    expect(run([{ type: 'deleteFamily', id: `${PID}:minha` }]).ok).toBe(true);
    expect(store.project.componentFamilies?.[`${PID}:minha`]).toBeUndefined();
  });

  it('addComponent/updateComponent/connect e disconnect usam ids emitidos e exigem referências existentes', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tubo_esgoto')!);
    expect(run([{ type: 'upsertFamily', family: fam }]).ok).toBe(true);
    const a = issuer.issue(PID, 'cm');
    const b = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'addComponent', component: component(a, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(b, fam.id, fam.tipoPadrao ?? null) },
    ]).ok).toBe(true);
    expect(run([{ type: 'connectComponents', a, ligacaoA: 'a', b, ligacaoB: 'b' }]).ok).toBe(true);
    expect((store.project.elements[a] as Component).ligacoes?.a?.componenteId).toBe(b);
    expect(run([{ type: 'disconnectComponents', a, ligacaoA: 'a' }]).ok).toBe(true);
    expect((store.project.elements[a] as Component).ligacoes).toBeUndefined();

    expect(run([{ type: 'updateComponent', id: a, patch: { groupId: 'g' } }]).ok).toBe(false);
    expect(run([{ type: 'updateComponent', id: a, patch: { x: 2.5 } }]).ok).toBe(true);
    expect((store.project.elements[a] as Component).x).toBe(2.5);
    expect(run([{ type: 'updateComponent', id: 'inexistente', patch: { x: 1 } }]).ok).toBe(false);
    expect(run([{ type: 'connectComponents', a: 'inexistente', ligacaoA: 'a', b, ligacaoB: 'b' }]).ok).toBe(false);
    expect(run([{ type: 'addComponent', component: component('inventado', fam.id) }]).ok).toBe(false);
    const c = issuer.issue(PID, 'cm');
    const antes = store.project;
    const meio = run([
      { type: 'addComponent', component: component(c, fam.id) },
      { type: 'addComponent', component: component(issuer.issue(PID, 'cm'), 'familia_inexistente') },
    ]);
    expect(meio.ok).toBe(false);
    expect(store.project).toBe(antes);
  });
});

describe('pluginCommandsMep: conjuntos, estacas, eixos, níveis e circuitos', () => {
  it('cria conjunto e move/gira com grupo emitido e membros existentes', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    expect(run([{ type: 'upsertFamily', family: fam }]).ok).toBe(true);
    const c1 = issuer.issue(PID, 'cm');
    const c2 = issuer.issue(PID, 'cm');
    const g = issuer.issue(PID, 'gr');
    expect(run([
      { type: 'addComponent', component: component(c1, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(c2, fam.id, fam.tipoPadrao ?? null) },
      { type: 'upsertComponentGroup', group: { id: g, nome: 'Fila', levelId: 'lv_0', membros: [c1, c2] } },
      { type: 'moveComponentGroup', id: g, dx: 1, dy: 2 },
      { type: 'rotateComponentGroup', id: g, centro: { x: 0, y: 0 }, angulo: 0.5 },
    ]).ok).toBe(true);
    expect(store.project.componentGroups?.[g]).toBeDefined();
    expect(run([{ type: 'moveComponentGroup', id: 'g_inventado', dx: 0, dy: 0 }]).ok).toBe(false);
    expect(run([{ type: 'upsertComponentGroup', group: { id: 'g_inventado', nome: 'X', levelId: 'lv_0', membros: [c1] } }]).ok).toBe(false);
  });

  it('addPile exige id emitido, nível/tipo existentes e comprimento finito positivo', () => {
    const { store, issuer, run } = setup();
    const pid = issuer.issue(PID, 'pl');
    const pile = makePile({ id: pid, typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 0, y: 0 } });
    expect(run([{ type: 'addPile', pile }]).ok).toBe(true);
    expect(store.project.elements[pid]?.kind).toBe('pile');
    expect(run([{ type: 'addPile', pile: { ...pile, id: 'inventado' } }]).ok).toBe(false);
    expect(run([{ type: 'addPile', pile: { ...pile, id: issuer.issue(PID, 'pl'), levelId: 'lv_x' } }]).ok).toBe(false);
    expect(run([{ type: 'addPile', pile: { ...pile, id: issuer.issue(PID, 'pl'), length: 0 } }]).ok).toBe(false);
    expect(run([{ type: 'addPile', pile: { ...pile, id: issuer.issue(PID, 'pl'), typeId: 'pt_x' } }]).ok).toBe(false);
  });

  it('eixos: addGrid com id emitido, update/remove existentes e tipos só sob prefixo do plugin', () => {
    const { store, issuer, run } = setup();
    const gid = issuer.issue(PID, 'grid');
    const grid = { id: gid, name: 'A', typeId: DEFAULT_GRID_TYPE_ID, points: [{ x: 0, y: 0 }, { x: 0, y: 5 }], sag: 0, bubbleStart: true, bubbleEnd: true };
    expect(run([{ type: 'addGrid', grid }]).ok).toBe(true);
    expect(store.project.grids?.length).toBe(1);
    expect(run([{ type: 'updateGrid', id: gid, patch: { name: 'B' } }]).ok).toBe(true);
    expect(store.project.grids?.[0]?.name).toBe('B');
    expect(run([{ type: 'updateGrid', id: 'grid_x', patch: { name: 'C' } }]).ok).toBe(false);
    expect(run([{ type: 'addGrid', grid: { ...grid, id: 'inventado' } }]).ok).toBe(false);

    const tipo: GridType = { id: `${PID}:fina`, name: 'Fina', centerSegment: 'continuous', endLengthMm: 20, weightMm: 0.2, color: null, pattern: 'solid', centerWeightMm: 0.2, centerColor: null, centerPattern: 'solid', bubbleDiameterMm: 8, bubbleTextMm: 3 };
    expect(run([{ type: 'addGridType', gridType: { ...tipo, id: 'gt_x' } }]).ok).toBe(false);
    expect(run([{ type: 'addGridType', gridType: tipo }]).ok).toBe(true);
    expect(run([{ type: 'updateGridType', id: tipo.id, patch: { name: 'Fina 2' } }]).ok).toBe(true);
    expect(store.project.gridTypes?.[tipo.id]?.name).toBe('Fina 2');
    expect(run([{ type: 'removeGrid', id: gid }]).ok).toBe(true);
    expect(run([{ type: 'removeGridType', id: tipo.id }]).ok).toBe(true);
    expect(run([{ type: 'removeGrid', id: gid }]).ok).toBe(false);
  });

  it('upsertLevel só cria com id emitido e cota/altura finitas; editar e apagar continuam recusados', () => {
    const { store, issuer, run, opts } = setup();
    const lid = issuer.issue(PID, 'lv');
    const level = makeLevel({ id: lid, name: 'Novo', elevation: 3 });
    expect(run([{ type: 'upsertLevel', level }]).ok).toBe(true);
    expect(store.project.levels.some((l) => l.id === lid)).toBe(true);
    expect(run([{ type: 'upsertLevel', level: { ...level, name: 'Editado' } }]).ok).toBe(false);
    expect(run([{ type: 'upsertLevel', level: { ...level, id: 'inventado' } }]).ok).toBe(false);
    expect(run([{ type: 'deleteLevel', id: lid }]).ok).toBe(false);
    expect(run([{ type: 'upsertLevel', level: { ...makeLevel({ id: issuer.issue(PID, 'lv'), name: 'Ruim', elevation: Number.POSITIVE_INFINITY }) } }]).ok).toBe(false);
    const ensaio = rehearsePluginBatch(store, opts([{ type: 'upsertLevel', level: makeLevel({ id: issuer.issue(PID, 'lv'), name: 'Ensaio', elevation: 6 }) }]));
    expect(ensaio.ok).toBe(true);
  });

  it('circuitos, quadro e comandos elétricos validam todos os ids citados', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
    const qid = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: fam },
      { type: 'addComponent', component: component(qid, fam.id, fam.tipoPadrao ?? null) },
      { type: 'renameQuadroEletrico', id: qid, nome: 'QD1' },
    ]).ok).toBe(true);
    const cid = issuer.issue(PID, 'cir');
    const circuito = { id: cid, nome: 'C1', tipo: 'iluminacao', quadroId: qid, tensao: 127, pontos: [], cor: '#1c7ed6' };
    expect(run([{ type: 'addCircuitoEletrico', circuito }]).ok).toBe(true);
    expect(run([{ type: 'updateCircuitoEletrico', id: cid, patch: { tensao: 220 } }]).ok).toBe(true);
    expect(run([{ type: 'updateCircuitoEletrico', id: 'cir_x', patch: { tensao: 220 } }]).ok).toBe(false);
    expect(run([{ type: 'addCircuitoEletrico', circuito: { ...circuito, id: 'inventado' } }]).ok).toBe(false);
    expect(run([{ type: 'addModuloQuadro', quadroId: qid, modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16 } }]).ok).toBe(true);
    expect(run([{ type: 'updateModuloQuadro', quadroId: qid, moduloId: 'nada', patch: { corrente: 20 } }]).ok).toBe(false);
    expect(run([{ type: 'moveModuloQuadro', quadroId: qid, moduloId: 'm1', indice: 0 }]).ok).toBe(true);
    expect(run([{ type: 'setModulosQuadro', quadroId: qid, modulos: [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16 }] }]).ok).toBe(true);
    expect(run([{ type: 'removeModuloQuadro', quadroId: qid, moduloId: 'm1' }]).ok).toBe(true);
    expect(run([{ type: 'removeModuloQuadro', quadroId: qid, moduloId: 'm1' }]).ok).toBe(false);
    expect(run([{ type: 'assignPontoCircuito', circuitoId: cid, ponto: { componenteId: 'comp_x', potenciaVA: 10 } }]).ok).toBe(false);
    expect(run([{ type: 'removeCircuitoEletrico', id: cid }]).ok).toBe(true);
    expect(run([{ type: 'removeCircuitoEletrico', id: cid }]).ok).toBe(false);
    expect(store.project.circuitosEletricos?.[cid]).toBeUndefined();
  });
});

describe('pluginCommandsMep: recusas e lote atômico', () => {
  it('consulta injetada de biblioteca: sem ela a família da biblioteca é recusada', () => {
    const { run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    expect(run([{ type: 'upsertFamily', family: fam }], { familyFromLibrary: () => undefined }).ok).toBe(false);
    const alterada = structuredClone(fam);
    alterada.nome = 'Outra';
    expect(run([{ type: 'upsertFamily', family: fam }], { familyFromLibrary: () => alterada }).ok).toBe(false);
  });

  it('circuitos, comandos e módulos recusam ids citados inexistentes e campos protegidos', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    const qfam = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
    const c1 = issuer.issue(PID, 'cm');
    const c2 = issuer.issue(PID, 'cm');
    const qid = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: fam },
      { type: 'upsertFamily', family: qfam },
      { type: 'addComponent', component: component(c1, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(c2, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(qid, qfam.id, qfam.tipoPadrao ?? null) },
    ]).ok).toBe(true);

    for (const key of ['id', 'kind', 'order', 'groupId']) {
      expect(run([{ type: 'updateComponent', id: c1, patch: { [key]: key === 'order' ? 9 : 'x' } }]).ok).toBe(false);
    }
    expect(run([{ type: 'addCircuitoEletrico', circuito: { id: issuer.issue(PID, 'cir'), nome: 'C', tipo: 'iluminacao', tensao: 127, pontos: [{ componenteId: 'nao_existe', potenciaVA: 10 }], cor: '#1c7ed6' } }]).ok).toBe(false);
    expect(run([{ type: 'addComandoEletrico', comando: { id: 'cmd1', interruptorId: 'nao_existe', luminariaIds: [c2], tipo: 'simples' } }]).ok).toBe(false);
    expect(run([{ type: 'updateComandoEletrico', id: 'cmd_x', patch: { tipo: 'simples' } }]).ok).toBe(false);
    expect(run([{ type: 'removeComandoEletrico', id: 'cmd_x' }]).ok).toBe(false);
    expect(run([{ type: 'addModuloQuadro', quadroId: 'q_x', modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16 } }]).ok).toBe(false);
    expect(run([{ type: 'addModuloQuadro', quadroId: qid, modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'cir_x' } }]).ok).toBe(false);

    const cmdId = 'cmd1';
    expect(run([{ type: 'addComandoEletrico', comando: { id: cmdId, interruptorId: c1, luminariaIds: [c2], tipo: 'simples' } }]).ok).toBe(true);
    expect(store.project.comandosEletricos?.[cmdId]?.interruptorId).toBe(c1);
    expect(run([{ type: 'updateComandoEletrico', id: cmdId, patch: { interruptorId: 'nao_existe' } }]).ok).toBe(false);

    const pile = { ...makePile({ id: issuer.issue(PID, 'pl'), typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 0, y: 0 } }), length: Number.POSITIVE_INFINITY };
    expect(run([{ type: 'addPile', pile }]).ok).toBe(false);
  });

  it('falha no meio do lote não deixa rastro nem desconta estado', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    expect(run([{ type: 'upsertFamily', family: fam }]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const c = issuer.issue(PID, 'cm');
    const cir = issuer.issue(PID, 'cir');
    const r = run([
      { type: 'addComponent', component: component(c, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addCircuitoEletrico', circuito: { id: cir, nome: 'C', tipo: 'iluminacao', tensao: 127, pontos: [{ componenteId: 'nao_existe', potenciaVA: 10 }], cor: '#1c7ed6' } },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.index).toBe(1);
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
    // Só existe o passo da família, gravado antes do lote recusado: desfeito ele, não sobra nada.
    expect(store.canUndo).toBe(true);
    store.undo();
    expect(store.project.componentFamilies?.[fam.id]).toBeUndefined();
    expect(store.canUndo).toBe(false);
  });
});

describe('pluginCommandsMep: ajustes da revisão', () => {
  it('updateCircuitoEletrico só aceita as chaves do comando e recusa as outras sem rastro', () => {
    const { store, issuer, run } = setup();
    const qfam = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
    const qid = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: qfam },
      { type: 'addComponent', component: component(qid, qfam.id, qfam.tipoPadrao ?? null) },
    ]).ok).toBe(true);
    const cid = issuer.issue(PID, 'cir');
    expect(run([{
      type: 'addCircuitoEletrico',
      circuito: { id: cid, nome: 'C1', tipo: 'iluminacao', quadroId: qid, tensao: 127, pontos: [], cor: '#1c7ed6' },
    }]).ok).toBe(true);
    expect(run([{
      type: 'updateCircuitoEletrico', id: cid,
      patch: { tipo: 'tomadas_uso_geral', tensao: 220, cor: '#112233', notas: 'ok', entradaQuadroId: '', neutro: true },
    }]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    for (const patch of [{ id: cid }, { pontos: [] }, { quadroId: qid }, { nome: 'Outro' }]) {
      const r = run([{ type: 'updateCircuitoEletrico', id: cid, patch }]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/^O patch do circuito não aceita a chave/);
      expect(store.project).toBe(antes);
      expect(store.version).toBe(versao);
    }
  });

  it('updateComandoEletrico recusa id no patch e chave desconhecida', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    const c1 = issuer.issue(PID, 'cm');
    const c2 = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: fam },
      { type: 'addComponent', component: component(c1, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(c2, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComandoEletrico', comando: { id: 'cmd_rev', interruptorId: c1, luminariaIds: [c2], tipo: 'simples' } },
    ]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const porId = run([{ type: 'updateComandoEletrico', id: 'cmd_rev', patch: { id: 'outro' } }]);
    expect(porId.ok).toBe(false);
    if (!porId.ok) expect(porId.error).toMatch(/^O patch do comando elétrico não pode alterar "id"/);
    const porChave = run([{ type: 'updateComandoEletrico', id: 'cmd_rev', patch: { desconhecida: 1 } }]);
    expect(porChave.ok).toBe(false);
    if (!porChave.ok) expect(porChave.error).toMatch(/^Chave desconhecida no patch do comando elétrico/);
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
  });

  it('updateModuloQuadro recusa id no patch', () => {
    const { store, issuer, run } = setup();
    const qfam = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
    const qid = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: qfam },
      { type: 'addComponent', component: component(qid, qfam.id, qfam.tipoPadrao ?? null) },
      { type: 'addModuloQuadro', quadroId: qid, modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16 } },
    ]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const r = run([{ type: 'updateModuloQuadro', quadroId: qid, moduloId: 'm1', patch: { id: 'm2' } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^O patch do módulo não pode alterar "id"/);
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
  });

  it('setModulosQuadro recusa ids de módulo repetidos', () => {
    const { store, issuer, run } = setup();
    const qfam = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
    const qid = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: qfam },
      { type: 'addComponent', component: component(qid, qfam.id, qfam.tipoPadrao ?? null) },
    ]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const r = run([{
      type: 'setModulosQuadro', quadroId: qid,
      modulos: [
        { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
        { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
      ],
    }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('Módulo repetido no quadro: m1.');
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
  });

  it('updateGrid valida a grade resultante como addGrid', () => {
    const { store, issuer, run } = setup();
    const gid = issuer.issue(PID, 'grid');
    const grid = { id: gid, name: 'A', typeId: DEFAULT_GRID_TYPE_ID, points: [{ x: 0, y: 0 }, { x: 0, y: 5 }], sag: 0, bubbleStart: true, bubbleEnd: true };
    expect(run([{ type: 'addGrid', grid }]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    for (const patch of [{ name: '   ' }, { points: [{ x: 0, y: 0 }] }, { sag: 10 }]) {
      const r = run([{ type: 'updateGrid', id: gid, patch }]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/^Grade inválida:/);
      expect(store.project).toBe(antes);
      expect(store.version).toBe(versao);
    }
  });

  it('updateComponent valida o resultado como addComponent (tipo, número, nível de topo)', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    const c = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: fam },
      { type: 'addComponent', component: component(c, fam.id, fam.tipoPadrao ?? null) },
    ]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const casos: Array<[Record<string, unknown>, RegExp]> = [
      [{ typeId: 'tipo_x' }, /^Tipo do componente inexistente:/],
      [{ x: 'x' }, /^Posição x do componente precisa ser número finito/],
      [{ topLevelId: 'lv_x' }, /^Nível de topo inexistente:/],
    ];
    for (const [patch, erro] of casos) {
      const r = run([{ type: 'updateComponent', id: c, patch }]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(erro);
      expect(store.project).toBe(antes);
      expect(store.version).toBe(versao);
    }
  });

  it('connectComponents com sistemaId aceita sistema existente ou sis_<n> e recusa id inventado', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tubo_esgoto')!);
    const a = issuer.issue(PID, 'cm');
    const b = issuer.issue(PID, 'cm');
    const c = issuer.issue(PID, 'cm');
    const d = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: fam },
      { type: 'addComponent', component: component(a, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(b, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(c, fam.id, fam.tipoPadrao ?? null) },
      { type: 'addComponent', component: component(d, fam.id, fam.tipoPadrao ?? null) },
    ]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const ruim = run([{ type: 'connectComponents', a, ligacaoA: 'a', b, ligacaoB: 'b', sistemaId: 'sistema_inventado' }]);
    expect(ruim.ok).toBe(false);
    if (!ruim.ok) expect(ruim.error).toMatch(/^Sistema de MEP inexistente:/);
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
    const bom = run([{ type: 'connectComponents', a: c, ligacaoA: 'a', b: d, ligacaoB: 'b', sistemaId: 'sis_7' }]);
    expect(bom.ok).toBe(true);
    expect(store.project.sistemasMep?.sis_7).toBeDefined();
  });

  it('deleteElements seguido de uso do mesmo id no lote recusa sem rastro', () => {
    const { store, issuer, run } = setup();
    const fam = structuredClone(familiaDaBiblioteca('fam_tomada')!);
    const c = issuer.issue(PID, 'cm');
    expect(run([
      { type: 'upsertFamily', family: fam },
      { type: 'addComponent', component: component(c, fam.id, fam.tipoPadrao ?? null) },
    ]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const r = run([
      { type: 'deleteElements', ids: [c] },
      { type: 'removePontoCircuito', componenteId: c },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.index).toBe(1);
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
  });

  it('removeGrid seguido de addGrid com o mesmo id recusa sem rastro', () => {
    const { store, issuer, run } = setup();
    const gid = issuer.issue(PID, 'grid');
    const grid = { id: gid, name: 'A', typeId: DEFAULT_GRID_TYPE_ID, points: [{ x: 0, y: 0 }, { x: 0, y: 5 }], sag: 0, bubbleStart: true, bubbleEnd: true };
    expect(run([{ type: 'addGrid', grid }]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const r = run([{ type: 'removeGrid', id: gid }, { type: 'addGrid', grid: { ...grid, name: 'B' } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.index).toBe(1);
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
  });

  it('removeCircuitoEletrico seguido de addCircuitoEletrico com o mesmo id recusa sem rastro', () => {
    const { store, issuer, run } = setup();
    const cid = issuer.issue(PID, 'cir');
    const circuito = { id: cid, nome: 'C1', tipo: 'iluminacao', tensao: 127, pontos: [], cor: '#1c7ed6' };
    expect(run([{ type: 'addCircuitoEletrico', circuito }]).ok).toBe(true);
    const antes = store.project;
    const versao = store.version;
    const r = run([{ type: 'removeCircuitoEletrico', id: cid }, { type: 'addCircuitoEletrico', circuito: { ...circuito, nome: 'C2' } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.index).toBe(1);
    expect(store.project).toBe(antes);
    expect(store.version).toBe(versao);
  });
});
