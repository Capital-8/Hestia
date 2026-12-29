import { describe, expect, it } from 'vitest';
import { makeBeam } from './beam.ts';
import { makeColumn } from './column.ts';
import { makeSlab } from './slab.ts';
import { createEmptyProject } from './defaults.ts';
import { makeFloor } from './floor.ts';
import { makeFooting } from './footing.ts';
import { ProjectStore } from './history.ts';
import { serializeProject } from './meshArrays.ts';
import { migrateProject } from './migrate.ts';
import { PLUGIN_BATCH_LIMITS, PLUGIN_ALLOWED_COMMANDS, PluginIdIssuer, applyPluginBatch, type PluginBatchOptions } from './pluginCommands.ts';
import { PLUGIN_DATA_LIMITS, pluginDataReadOnly, pluginDataSpace, pluginElementData } from './pluginData.ts';
import type { Generic, Wall } from './types.ts';
import { validateProject } from './validate.ts';
import { makeWall } from './wall.ts';

const PID = 'dev.exemplo.teste';

function setup() {
  const store = new ProjectStore(createEmptyProject());
  const issuer = new PluginIdIssuer();
  const run = (commands: unknown, extra: Partial<PluginBatchOptions> = {}) =>
    applyPluginBatch(store, { pluginId: PID, label: 'Teste: lote', commands, isIssuedId: (id) => issuer.has(PID, id), ...extra });
  const wall = (id: string, x = 0) => ({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x, y: 0 }, b: { x: x + 3, y: 0 } }) });
  return { store, issuer, run, wall };
}

describe('applyPluginBatch: sucesso', () => {
  it('aplica N comandos como UM passo de desfazer, com o rótulo do plugin', () => {
    const { store, issuer, run, wall } = setup();
    const ids = [issuer.issue(PID, 'w'), issuer.issue(PID, 'w'), issuer.issue(PID, 'w')];
    const r = run(ids.map((id, i) => wall(id, i * 4)));
    expect(r).toEqual({ ok: true, applied: 3 });
    for (const id of ids) expect(store.project.elements[id]).toBeDefined();
    expect(store.undoLabel).toBe('Teste: lote');
    store.undo();
    for (const id of ids) expect(store.project.elements[id]).toBeUndefined();
    expect(store.canUndo).toBe(false);
  });

  it('lote vazio é aceito e não cria passo', () => {
    const { store, run } = setup();
    expect(run([])).toEqual({ ok: true, applied: 0 });
    expect(store.canUndo).toBe(false);
  });
});

describe('applyPluginBatch: atomicidade', () => {
  it('um comando inválido no meio recusa o lote todo, devolve o índice e não deixa rastro', () => {
    const { store, issuer, run, wall } = setup();
    const a = issuer.issue(PID, 'w');
    const b = issuer.issue(PID, 'w');
    const before = store.project;
    const v = store.version;
    const r = run([wall(a), { type: 'deleteLevel', id: 'lv_0' }, wall(b)]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.index).toBe(1);
    expect(store.project).toBe(before);
    expect(store.version).toBe(v);
    expect(store.canUndo).toBe(false);
  });

  it('falha ao aplicar (tipo de parede inexistente) recusa o lote inteiro sem mudar o projeto', () => {
    const { store, issuer, run, wall } = setup();
    const a = issuer.issue(PID, 'w');
    const b = issuer.issue(PID, 'w');
    const ruim = wall(b) as unknown as { wall: Wall };
    ruim.wall = { ...ruim.wall, typeId: 'wt_nao_existe' } as Wall;
    const before = store.project;
    const r = run([wall(a), ruim]);
    expect(r.ok).toBe(false);
    expect(store.project).toBe(before);
    expect(store.canUndo).toBe(false);
  });
});

describe('applyPluginBatch: lista branca e argumentos', () => {
  it('recusa comando fora da lista branca', () => {
    const { run } = setup();
    for (const type of ['deleteLevel', 'setProjectName', 'batch', 'ensurePluginProjectUid', 'setPluginViewOverride', 'resetDxfLayers']) {
      const r = run([{ type }]);
      expect(r.ok, type).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/não é permitido/);
    }
  });

  it('recusa item que não é objeto com type e valores não JSON', () => {
    const { run } = setup();
    expect(run(['x']).ok).toBe(false);
    expect(run([{ type: 'deleteElements', ids: [() => 1] }]).ok).toBe(false);
    expect(run([{ type: 'deleteElements', ids: [Number.NaN] }]).ok).toBe(false);
    expect(run('nao-lista').ok).toBe(false);
  });

  it('recusa id que o host não emitiu e id repetido', () => {
    const { store, issuer, run, wall } = setup();
    const r = run([wall('w_inventado')]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/não foi emitido/);
    const id = issuer.issue(PID, 'w');
    expect(run([wall(id)]).ok).toBe(true);
    // Mesmo id de novo: já existe.
    const again = run([wall(id)]);
    expect(again.ok).toBe(false);
    expect(store.undoLabel).toBe('Teste: lote');
  });

  it('id emitido para outro plugin não vale', () => {
    const { issuer, run, wall } = setup();
    const outro = issuer.issue('dev.outro.plugin', 'w');
    expect(run([wall(outro)]).ok).toBe(false);
  });

  it('só adiciona tipos sob o prefixo <pluginId>: e só os apaga sob ele', () => {
    const { store, run } = setup();
    const base = store.project.wallTypes['wt_alv14']!;
    const sem = run([{ type: 'upsertWallType', wallType: { ...base, id: 'wt_novo' } }]);
    expect(sem.ok).toBe(false);
    const sobre = run([{ type: 'upsertWallType', wallType: { ...base, id: 'wt_alv14' } }]);
    expect(sobre.ok).toBe(false);
    const alheio = run([{ type: 'upsertWallType', wallType: { ...base, id: 'dev.outro.plugin:x' } }]);
    expect(alheio.ok).toBe(false);
    const ok = run([{ type: 'upsertWallType', wallType: { ...base, id: `${PID}:parede` } }]);
    expect(ok).toEqual({ ok: true, applied: 1 });
    expect(store.project.wallTypes[`${PID}:parede`]).toBeDefined();
    expect(run([{ type: 'deleteWallType', id: 'wt_alv14' }]).ok).toBe(false);
    expect(run([{ type: 'deleteWallType', id: `${PID}:parede` }]).ok).toBe(true);
  });

  it('patch não pode trocar id, kind nem order; ids precisam existir', () => {
    const { issuer, run, wall } = setup();
    const id = issuer.issue(PID, 'w');
    expect(run([wall(id)]).ok).toBe(true);
    expect(run([{ type: 'updateElements', ids: [id], patch: { id: 'x' } }]).ok).toBe(false);
    expect(run([{ type: 'updateElements', ids: ['nao_existe'], patch: { height: 3 } }]).ok).toBe(false);
    expect(run([{ type: 'updateElements', ids: [id], patch: { height: 3 } }]).ok).toBe(true);
  });

  it('um comando pode usar elemento criado antes, no mesmo lote', () => {
    const { store, issuer, run, wall } = setup();
    const id = issuer.issue(PID, 'w');
    expect(run([wall(id), { type: 'updateElements', ids: [id], patch: { height: 3.1 } }]).ok).toBe(true);
    expect((store.project.elements[id] as Wall).height).toBe(3.1);
  });

  it('o plugin não guarda referência ao que o host aplicou', () => {
    const { store, issuer, run, wall } = setup();
    const id = issuer.issue(PID, 'w');
    const cmd = wall(id);
    expect(run([cmd]).ok).toBe(true);
    cmd.wall.height = 99;
    expect((store.project.elements[id] as Wall).height).not.toBe(99);
  });
});

describe('applyPluginBatch: limites', () => {
  it('recusa mais de 5000 comandos e respeita teto menor do manifesto', () => {
    const { run } = setup();
    const muitos = Array.from({ length: PLUGIN_BATCH_LIMITS.maxCommands + 1 }, () => ({ type: 'deleteElements', ids: ['a'] }));
    const r = run(muitos);
    expect(r).toMatchObject({ ok: false, index: -1 });
    const poucos = run([{ type: 'deleteElements', ids: ['a'] }, { type: 'deleteElements', ids: ['a'] }], { maxCommands: 1 });
    expect(poucos).toMatchObject({ ok: false, index: -1 });
    // Teto do manifesto nunca amplia o do host.
    const ampliar = run(muitos, { maxCommands: 999_999 });
    expect(ampliar).toMatchObject({ ok: false, index: -1 });
  });

  it('recusa lote com mais de 8 MiB', () => {
    const { run } = setup();
    const r = run([{ type: 'setPluginData', key: 'k', value: 'x'.repeat(PLUGIN_BATCH_LIMITS.maxBytes) }]);
    expect(r).toMatchObject({ ok: false, index: -1 });
    if (!r.ok) expect(r.error).toMatch(/8 MiB/);
  });
});

describe('applyPluginBatch: espaço de dados', () => {
  it('o host força pluginId, schema e versão: o plugin não escreve no espaço alheio', () => {
    const { store, run } = setup();
    const r = run([{ type: 'setPluginData', pluginId: 'dev.alheio.x', key: 'a', value: { n: 1 } }], { dataSchema: 2, version: '1.2.3' });
    expect(r.ok).toBe(true);
    expect(pluginDataSpace(store.project, 'dev.alheio.x')).toBeUndefined();
    expect(pluginDataSpace(store.project, PID)).toEqual({ schema: 2, version: '1.2.3', values: { a: { n: 1 } } });
  });
});

describe('espaço de dados por plugin', () => {
  const set = (store: ProjectStore, key: string, value: unknown, schema = 1) =>
    store.exec({ type: 'setPluginData', pluginId: PID, key, value: value as never, schema, version: '1.0.0' });

  it('grava, desfaz e apaga', () => {
    const store = new ProjectStore(createEmptyProject());
    set(store, 'k', { a: [1, 2] });
    expect(pluginDataSpace(store.project, PID)?.values.k).toEqual({ a: [1, 2] });
    store.undo();
    expect(pluginDataSpace(store.project, PID)).toBeUndefined();
    set(store, 'k', 1);
    store.exec({ type: 'deletePluginData', pluginId: PID, key: 'k', schema: 1 });
    expect(pluginDataSpace(store.project, PID)?.values).toEqual({});
  });

  it('valida chave e JSON puro e profundidade', () => {
    const store = new ProjectStore(createEmptyProject());
    expect(() => set(store, '', 1)).toThrow();
    expect(() => set(store, 'x'.repeat(65), 1)).toThrow();
    expect(() => set(store, 'k', undefined)).toThrow();
    expect(() => set(store, 'k', Number.POSITIVE_INFINITY)).toThrow();
    expect(() => set(store, 'k', () => 1)).toThrow();
    let fundo: unknown = 1;
    for (let i = 0; i < PLUGIN_DATA_LIMITS.maxDepth + 2; i++) fundo = { f: fundo };
    expect(() => set(store, 'k', fundo)).toThrow(/profundidade/);
    expect(store.canUndo).toBe(false);
  });

  it('limita 1 MiB por plugin e 4 MiB no projeto', () => {
    const store = new ProjectStore(createEmptyProject());
    const meio = 'x'.repeat(600 * 1024);
    set(store, 'a', meio);
    expect(() => set(store, 'b', meio)).toThrow(/1 MiB/);
    // Três plugins de 900 KiB somam 3,3 MiB com o primeiro; o quarto estoura os 4 MiB do projeto.
    const grande = 'y'.repeat(900 * 1024);
    for (let i = 0; i < 3; i++) store.exec({ type: 'setPluginData', pluginId: `dev.p${i}.x`, key: 'k', value: grande, schema: 1 });
    expect(() => store.exec({ type: 'setPluginData', pluginId: 'dev.p3.x', key: 'k', value: grande, schema: 1 })).toThrow(/4 MiB/);
  });

  it('schema salvo maior que o instalado deixa o espaço somente leitura; o menor migra', () => {
    const store = new ProjectStore(createEmptyProject());
    set(store, 'k', 1, 3);
    expect(pluginDataReadOnly(store.project, PID, 2)).toBe(true);
    expect(pluginDataReadOnly(store.project, PID, 3)).toBe(false);
    expect(() => set(store, 'k', 2, 2)).toThrow(/somente leitura/);
    expect(() => store.exec({ type: 'deletePluginData', pluginId: PID, key: 'k', schema: 2 })).toThrow(/somente leitura/);
    expect(pluginDataSpace(store.project, PID)?.values.k).toBe(1);
    set(store, 'k', 5, 4);
    expect(pluginDataSpace(store.project, PID)).toMatchObject({ schema: 4, values: { k: 5 } });
  });

  it('o espaço de um plugin não aparece no de outro', () => {
    const store = new ProjectStore(createEmptyProject());
    set(store, 'k', 1);
    expect(pluginDataSpace(store.project, 'dev.outro.x')).toBeUndefined();
  });
});

describe('applyPluginBatch: DirectShape (addGeneric/updateGeneric)', () => {
  const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
  const generic = (id: string) => ({
    type: 'addGeneric',
    generic: {
      id, kind: 'generic', levelId: 'lv_0', name: 'Viga', sourceClass: 'IFCBEAM', predefinedType: 'BEAM', objectType: 'Viga IFC',
      mesh: { ...mesh }, outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }], color: '#336699', opacity: 0.5,
      ifcProperties: [{ name: 'Peso', value: 12.5, pset: 'Pset_Viga' }],
    },
  });

  it('cria com id emitido, campos validados, undo e serialização/migração', () => {
    const { store, issuer, run } = setup();
    const id = issuer.issue(PID, 'g');
    const r = run([generic(id)]);
    expect(r).toEqual({ ok: true, applied: 1 });
    const g = store.project.elements[id] as Generic;
    expect(g).toMatchObject({ id, kind: 'generic', levelId: 'lv_0', name: 'Viga', sourceClass: 'IFCBEAM', color: '#336699', opacity: 0.5 });
    expect(g.order).toBeTypeOf('number');
    expect(g.mesh.positions).toEqual(mesh.positions);
    expect(g.mesh.indices).toEqual(mesh.indices);
    expect(validateProject(store.project).filter((i) => i.code === 'generic-invalid')).toEqual([]);
    expect(store.undoLabel).toBe('Teste: lote');

    // Serializa como arrays JSON e reabre normalizando para arrays tipados sem mudar o esquema.
    const texto = serializeProject(store.project);
    const json = JSON.parse(texto) as { elements: Record<string, { mesh: { positions: number[]; indices: number[] } }> };
    expect(json.elements[id]!.mesh).toEqual(mesh);
    const reaberto = migrateProject(json);
    const g2 = reaberto.elements[id] as Generic;
    expect(g2.mesh.positions).toBeInstanceOf(Float32Array);
    expect(g2.mesh.indices).toBeInstanceOf(Uint32Array);
    expect(validateProject(reaberto).filter((i) => i.code === 'generic-invalid')).toEqual([]);

    store.undo();
    expect(store.project.elements[id]).toBeUndefined();
    expect(store.canUndo).toBe(false);
  });

  it('updateGeneric aceita patch parcial, valida o resultado e desfaz', () => {
    const { store, issuer, run } = setup();
    const id = issuer.issue(PID, 'g');
    expect(run([generic(id)]).ok).toBe(true);
    expect(run([{ type: 'updateGeneric', id, patch: { name: 'Viga 2', color: '#ff0000', opacity: 0.25 } }]).ok).toBe(true);
    const g = store.project.elements[id] as Generic;
    expect(g).toMatchObject({ name: 'Viga 2', color: '#ff0000', opacity: 0.25 });
    expect(g.mesh.positions).toEqual(mesh.positions);
    expect(run([{ type: 'updateGeneric', id, patch: { mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] } } }]).ok).toBe(true);
    store.undo();
    store.undo();
    expect((store.project.elements[id] as Generic).name).toBe('Viga');
  });

  it('recusa Generic inválido, mantém o projeto intacto e devolve o índice', () => {
    const { store, issuer, run } = setup();
    const validoId = issuer.issue(PID, 'g');
    const invalidos: Array<[string, (id: string) => unknown]> = [
      ['sourceClass', (id) => ({ ...generic(id), generic: { ...generic(id).generic, sourceClass: '' } })],
      ['kind', (id) => ({ ...generic(id), generic: { ...generic(id).generic, kind: 'wall' } })],
      ['levelId', (id) => ({ ...generic(id), generic: { ...generic(id).generic, levelId: 'lv_inexistente' } })],
      ['name', (id) => ({ ...generic(id), generic: { ...generic(id).generic, name: '  ' } })],
      ['positions', (id) => ({ ...generic(id), generic: { ...generic(id).generic, mesh: { positions: [0, 0], indices: [0, 1, 2] } } })],
      ['indices', (id) => ({ ...generic(id), generic: { ...generic(id).generic, mesh: { positions: mesh.positions, indices: [0, 1, 4] } } })],
      ['color', (id) => ({ ...generic(id), generic: { ...generic(id).generic, color: 'azul' } })],
      ['opacity', (id) => ({ ...generic(id), generic: { ...generic(id).generic, opacity: 1.5 } })],
      ['outline', (id) => ({ ...generic(id), generic: { ...generic(id).generic, outline: [{ x: 0, y: 0 }] } })],
      ['ifcProperties', (id) => ({ ...generic(id), generic: { ...generic(id).generic, ifcProperties: [{ name: 'X', value: Number.NaN }] } })],
      ['order', (id) => ({ ...generic(id), generic: { ...generic(id).generic, order: 0 } })],
    ];
    for (const [nome, build] of invalidos) {
      const id = issuer.issue(PID, 'g');
      const before = store.project;
      const r = run([{ ...(build(id) as object) }]);
      expect(r.ok, nome).toBe(false);
      expect(store.project, nome).toBe(before);
      expect(store.canUndo, nome).toBe(false);
    }
    // Atômico: um comando válido seguido de um inválido não deixa rastro.
    const a = issuer.issue(PID, 'g');
    const b = issuer.issue(PID, 'g');
    const r = run([generic(a), { ...(invalidos[5]![1](b) as object) }]);
    expect(r).toMatchObject({ ok: false, index: 1 });
    expect(store.project.elements[a]).toBeUndefined();
    expect(store.canUndo).toBe(false);
    expect(run([generic(validoId)]).ok).toBe(true);
  });

  it('recusa updateGeneric inválido ou sobre elemento que não é generic sem alterar nada', () => {
    const { store, issuer, run, wall } = setup();
    const gid = issuer.issue(PID, 'g');
    expect(run([generic(gid)]).ok).toBe(true);
    const wid = issuer.issue(PID, 'w');
    expect(run([wall(wid)]).ok).toBe(true);
    const before = store.project;
    const v = store.version;
    expect(run([{ type: 'updateGeneric', id: gid, patch: { color: 'azul' } }]).ok).toBe(false);
    expect(run([{ type: 'updateGeneric', id: gid, patch: { mesh: { positions: mesh.positions, indices: [0, 1, 9] } } }]).ok).toBe(false);
    expect(run([{ type: 'updateGeneric', id: wid, patch: { name: 'x' } }]).ok).toBe(false);
    expect(run([{ type: 'updateGeneric', id: 'nao_existe', patch: { name: 'x' } }]).ok).toBe(false);
    expect(run([{ type: 'updateGeneric', id: gid, patch: { id: 'outro' } }]).ok).toBe(false);
    expect(store.project).toBe(before);
    expect(store.version).toBe(v);
  });

  it('aceita malha grande dentro do teto de 8 MiB e recusa acima do teto', () => {
    const { issuer, run } = setup();
    const triangles = 4000;
    const positions = Array.from({ length: triangles * 9 }, (_, i) => (i % 3 === 2 ? 0 : (i % 7) * 0.1));
    const indices = Array.from({ length: triangles * 3 }, (_, i) => i % (triangles * 3));
    const id = issuer.issue(PID, 'g');
    const r = run([{ type: 'addGeneric', generic: { ...generic(id).generic, mesh: { positions, indices } } }]);
    expect(r).toEqual({ ok: true, applied: 1 });
    const id2 = issuer.issue(PID, 'g');
    const grande = run([{ type: 'addGeneric', generic: { ...generic(id2).generic, mesh: { positions: ['x'.repeat(PLUGIN_BATCH_LIMITS.maxBytes)], indices: [0, 1, 2] } } }]);
    expect(grande).toMatchObject({ ok: false, index: -1 });
  });
});

describe('applyPluginBatch: comandos estruturais', () => {
  const setupStructural = () => {
    const base = setup();
    const ct = `${PID}:pilar`;
    const bt = `${PID}:viga`;
    const ft = `${PID}:sapata`;
    const columnType = { ...base.store.project.columnTypes!['ct_conc_20x40']!, id: ct, name: 'Pilar Plugin' };
    const beamType = { ...base.store.project.beamTypes!['bt_conc_15x40']!, id: bt, name: 'Viga Plugin' };
    const footingType = { ...base.store.project.footingTypes!['ft_iso_100x100']!, id: ft, name: 'Sapata Plugin' };
    return { ...base, ct, bt, ft, columnType, beamType, footingType };
  };

  it('cria pilar, viga e sapata com tipos sob <pluginId>:, valida e desfaz em um passo', () => {
    const { store, issuer, run, ct, bt, ft, columnType, beamType, footingType } = setupStructural();
    const cid = issuer.issue(PID, 'c');
    const bid = issuer.issue(PID, 'b');
    const fid = issuer.issue(PID, 'f');
    const r = run([
      { type: 'upsertColumnType', columnType },
      { type: 'upsertBeamType', beamType },
      { type: 'upsertFootingType', footingType },
      { type: 'addColumn', column: makeColumn({ id: cid, typeId: ct, levelId: 'lv_0', at: { x: 0, y: 0 } }) },
      { type: 'addBeam', beam: makeBeam({ id: bid, typeId: bt, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) },
      { type: 'addFooting', footing: makeFooting({ id: fid, typeId: ft, levelId: 'lv_0', at: { x: 0, y: 0 } }) },
    ]);
    expect(r).toEqual({ ok: true, applied: 6 });
    expect(store.project.elements[cid]!.kind).toBe('column');
    expect(store.project.elements[bid]!.kind).toBe('beam');
    expect(store.project.elements[fid]!.kind).toBe('footing');
    expect(store.project.columnTypes![ct]).toMatchObject({ name: 'Pilar Plugin' });
    expect(validateProject(store.project).filter((i) => i.severity === 'error')).toEqual([]);
    store.undo();
    expect(store.project.elements[cid]).toBeUndefined();
    expect(store.project.elements[bid]).toBeUndefined();
    expect(store.project.elements[fid]).toBeUndefined();
    expect(store.project.columnTypes![ct]).toBeUndefined();
    expect(store.canUndo).toBe(false);
  });

  it('recusa tipos estruturais fora de <pluginId>:, de outro plugin ou id de elemento inventado', () => {
    const { store, issuer, run, ct, columnType } = setupStructural();
    const base = store.project.columnTypes!['ct_conc_20x40']!;
    expect(run([{ type: 'upsertColumnType', columnType: { ...base, id: 'ct_novo' } }]).ok).toBe(false);
    expect(run([{ type: 'upsertColumnType', columnType: { ...base, id: 'dev.outro:x' } }]).ok).toBe(false);
    expect(run([{ type: 'upsertColumnType', columnType: { ...base, id: `${PID}:` } }]).ok).toBe(false);
    expect(run([{ type: 'deleteColumnType', id: 'ct_conc_20x40' }]).ok).toBe(false);
    expect(run([{ type: 'deleteBeamType', id: 'bt_conc_15x40' }]).ok).toBe(false);
    expect(run([{ type: 'deleteFootingType', id: 'ft_iso_100x100' }]).ok).toBe(false);
    expect(run([{ type: 'addColumn', column: { ...makeColumn({ id: 'inventado', typeId: ct, levelId: 'lv_0', at: { x: 0, y: 0 } }) } }]).ok).toBe(false);
    expect(run([{ type: 'upsertColumnType', columnType }]).ok).toBe(true);
    expect(run([{ type: 'deleteColumnType', id: `${PID}:pilar` }]).ok).toBe(true);
    // Pilar sem tipo (não fez upsert) recusa o lote inteiro.
    const cid = issuer.issue(PID, 'c');
    const before = store.project;
    const falha = run([{ type: 'addColumn', column: makeColumn({ id: cid, typeId: `${PID}:nao_existe`, levelId: 'lv_0', at: { x: 0, y: 0 } }) }]);
    expect(falha.ok).toBe(false);
    expect(store.project).toBe(before);
  });

  it('aceita e preserva estrutural, armadura e outline em upsert* e add*', () => {
    const { store, issuer, run } = setupStructural();
    const base = store.project;
    const wtId = `${PID}:parede`;
    const flId = `${PID}:piso`;
    const slId = `${PID}:laje`;
    const ctId = `${PID}:pilar`;
    const btId = `${PID}:viga`;
    const ftId = `${PID}:sapata`;
    const armMalha = [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }];
    const wallType = {
      ...base.wallTypes['wt_conc15']!, id: wtId, estrutural: true,
      armadura: [{ papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, espacamentoCm: 20 }],
    };
    const floorType = { ...base.floorTypes['ft_laje12']!, id: flId, estrutural: true, armadura: armMalha };
    const slabType = { ...base.slabTypes['ls_mac12']!, id: slId, estrutural: true, armadura: armMalha };
    const columnType = { ...base.columnTypes!['ct_conc_20x40']!, id: ctId, armadura: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 }] };
    const beamType = { ...base.beamTypes!['bt_conc_15x40']!, id: btId, armadura: [{ papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 }] };
    const footingType = { ...base.footingTypes!['ft_iso_100x100']!, id: ftId, armadura: armMalha };
    const ids = {
      w: issuer.issue(PID, 'w'), fl: issuer.issue(PID, 'fl'), sl: issuer.issue(PID, 'sl'),
      c: issuer.issue(PID, 'c'), b: issuer.issue(PID, 'b'), f: issuer.issue(PID, 'f'),
    };
    const boundary = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    const outline = [{ x: -0.5, y: -0.4 }, { x: 0.5, y: -0.4 }, { x: 0.4, y: 0.5 }, { x: -0.5, y: 0.4 }];
    const r = run([
      { type: 'upsertWallType', wallType },
      { type: 'upsertFloorType', floorType },
      { type: 'upsertSlabType', slabType },
      { type: 'upsertColumnType', columnType },
      { type: 'upsertBeamType', beamType },
      { type: 'upsertFootingType', footingType },
      { type: 'addWall', wall: makeWall({ id: ids.w, typeId: wtId, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, height: 3, estrutural: true } as never) },
      { type: 'addFloor', floor: makeFloor({ id: ids.fl, typeId: flId, levelId: 'lv_0', boundary, estrutural: true } as never) },
      { type: 'addSlab', slab: makeSlab({ id: ids.sl, typeId: slId, levelId: 'lv_0', boundary, estrutural: true } as never) },
      { type: 'addColumn', column: makeColumn({ id: ids.c, typeId: ctId, levelId: 'lv_0', at: { x: 0, y: 0 }, estrutural: true }) },
      { type: 'addBeam', beam: makeBeam({ id: ids.b, typeId: btId, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, estrutural: true }) },
      { type: 'addFooting', footing: makeFooting({ id: ids.f, typeId: ftId, levelId: 'lv_0', at: { x: 0, y: 0 }, estrutural: true, outline }) },
    ]);
    expect(r).toEqual({ ok: true, applied: 12 });
    expect(store.project.wallTypes[wtId]).toMatchObject({ estrutural: true, armadura: wallType.armadura });
    expect(store.project.floorTypes[flId]).toMatchObject({ estrutural: true, armadura: armMalha });
    expect(store.project.slabTypes[slId]).toMatchObject({ estrutural: true, armadura: armMalha });
    expect(store.project.columnTypes![ctId]).toMatchObject({ armadura: columnType.armadura });
    expect(store.project.beamTypes![btId]).toMatchObject({ armadura: beamType.armadura });
    expect(store.project.footingTypes![ftId]).toMatchObject({ armadura: armMalha });
    expect(store.project.elements[ids.f]).toMatchObject({ estrutural: true, outline });
    expect(store.project.elements[ids.c]).toMatchObject({ estrutural: true });
    expect(validateProject(store.project).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('recusa armadura inválida, estrutural não booleano e outline inválido', () => {
    const { store, issuer, run } = setupStructural();
    const base = store.project;
    const ctId = `${PID}:pilar`;
    const badColumn = {
      ...base.columnTypes!['ct_conc_20x40']!, id: ctId,
      armadura: [{ papel: 'longitudinal', bitolaMm: 3, quantidade: 4 }],
    };
    const r1 = run([{ type: 'upsertColumnType', columnType: badColumn }]);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error).toMatch(/bitolaMm/);

    const badWall = { ...base.wallTypes['wt_conc15']!, id: `${PID}:parede`, estrutural: 'sim' };
    const r2 = run([{ type: 'upsertWallType', wallType: badWall }]);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error).toMatch(/estrutural/);

    const fid = issuer.issue(PID, 'f');
    const bow = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 1, y: 0 }];
    const r3 = run([{ type: 'addFooting', footing: makeFooting({ id: fid, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, outline: bow }) }]);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.error).toMatch(/cruza/);

    const fid2 = issuer.issue(PID, 'f');
    const r4 = run([{ type: 'addFooting', footing: makeFooting({ id: fid2, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }) }]);
    expect(r4.ok).toBe(false);
  });
});

describe('applyPluginBatch: mais comandos nativos seguros', () => {
  it('lista branca inclui as famílias pedidas e mantém fora os comandos administrativos', () => {
    for (const type of [
      'addColumn', 'addBeam', 'addFooting', 'upsertColumnType', 'upsertBeamType', 'upsertFootingType',
      'deleteColumnType', 'deleteBeamType', 'deleteFootingType', 'addGeneric', 'updateGeneric',
      'removeRoom', 'setRoomReference', 'setRoomLabel', 'removeCeiling', 'detachCeilingRoom', 'relinkCeilingRoom',
      'deleteGuardaCorpo', 'addGridLine', 'setCellPanel', 'setCellOpening', 'setCurtainHost',
      'addText', 'updateText', 'removeText', 'addDimension', 'updateDimension', 'removeDimension',
      'setElementPluginData', 'deleteElementPluginData',
      'addComponent', 'updateComponent', 'upsertFamily', 'addCircuitoEletrico', 'addPile', 'addGrid', 'upsertLevel',
    ]) expect(PLUGIN_ALLOWED_COMMANDS.has(type), type).toBe(true);
    for (const type of ['deleteLevel', 'setProjectName', 'batch', 'ensurePluginProjectUid', 'setPluginViewOverride', 'resetDxfLayers', 'setDefaults', 'setSettings']) {
      expect(PLUGIN_ALLOWED_COMMANDS.has(type), type).toBe(false);
    }
  });

  it('anotações: cria com id emitido, atualiza e remove; id inventado é recusado', () => {
    const { store, issuer, run } = setup();
    const id = issuer.issue(PID, 'txt');
    const texto = { id, at: { x: 1, y: 2 }, text: 'Olá', height: 2.5, rotation: 0 };
    expect(run([{ type: 'addText', text: texto, levelId: 'lv_0' }]).ok).toBe(true);
    expect(store.project.levels[0]!.texts?.map((t) => t.id)).toContain(id);
    expect(run([{ type: 'updateText', id, levelId: 'lv_0', patch: { text: 'Editado' } }]).ok).toBe(true);
    expect(store.project.levels[0]!.texts?.find((t) => t.id === id)?.text).toBe('Editado');
    expect(run([{ type: 'addText', text: { ...texto, id: 'inventado' }, levelId: 'lv_0' }]).ok).toBe(false);
    expect(run([{ type: 'removeText', id, levelId: 'lv_0' }]).ok).toBe(true);
    expect(store.project.levels[0]!.texts ?? []).toEqual([]);
  });

  it('dados do plugin por elemento: criação no lote, pluginId forçado, undo e rejeições', () => {
    const { store, issuer, run, wall } = setup();
    const id = issuer.issue(PID, 'w');
    const r = run([
      wall(id),
      { type: 'setElementPluginData', pluginId: 'dev.alheio.x', elementId: id, key: 'peso', value: { kg: 12 } },
    ], { dataSchema: 2, version: '1.2.3' });
    expect(r).toEqual({ ok: true, applied: 2 });
    expect(pluginElementData(store.project, 'dev.alheio.x', id)).toBeUndefined();
    expect(pluginElementData(store.project, PID, id)).toEqual({ peso: { kg: 12 } });
    expect(pluginDataSpace(store.project, PID)).toMatchObject({ schema: 2, version: '1.2.3' });
    expect(run([{ type: 'setElementPluginData', elementId: id, key: 'nota', value: 'ok' }], { dataSchema: 2, version: '1.2.3' }).ok).toBe(true);
    expect(pluginElementData(store.project, PID, id)).toEqual({ peso: { kg: 12 }, nota: 'ok' });
    expect(run([{ type: 'deleteElementPluginData', elementId: id, key: 'peso' }], { dataSchema: 2 }).ok).toBe(true);
    expect(pluginElementData(store.project, PID, id)).toEqual({ nota: 'ok' });

    expect(run([{ type: 'setElementPluginData', elementId: 'nao_existe', key: 'k', value: 1 }]).ok).toBe(false);
    expect(run([{ type: 'deleteElementPluginData', elementId: 'nao_existe', key: 'k' }]).ok).toBe(false);
    expect(run([{ type: 'setElementPluginData', elementId: id, key: '', value: 1 }]).ok).toBe(false);
    expect(run([{ type: 'setElementPluginData', elementId: id, key: 'k', value: undefined }]).ok).toBe(false);

    // Undo desfaz o lote inteiro (parede + dado) em um passo.
    const before = store.project;
    const v = store.version;
    expect(run([{ type: 'setElementPluginData', elementId: id, key: 'x', value: Number.NaN }]).ok).toBe(false);
    expect(store.project).toBe(before);
    expect(store.version).toBe(v);

    store.undo(); // desfaz a remoção de 'peso'
    expect(pluginElementData(store.project, PID, id)).toEqual({ peso: { kg: 12 }, nota: 'ok' });
    store.undo(); // remove a gravação de 'nota'
    expect(pluginElementData(store.project, PID, id)).toEqual({ peso: { kg: 12 } });
    store.undo(); // desfaz o lote inteiro (parede + dado) em um passo
    expect(store.project.elements[id]).toBeUndefined();
    expect(pluginElementData(store.project, PID, id)).toBeUndefined();
  });

  it('limites somam projeto + elementos no teto de 1 MiB por plugin e 4 MiB no projeto', () => {
    const { store, issuer, run, wall } = setup();
    const id = issuer.issue(PID, 'w');
    expect(run([wall(id)]).ok).toBe(true);
    const meio = 'x'.repeat(600 * 1024);
    expect(run([{ type: 'setPluginData', key: 'projeto', value: meio }]).ok).toBe(true);
    const r = run([{ type: 'setElementPluginData', elementId: id, key: 'elemento', value: meio }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/1 MiB/);
    expect(pluginElementData(store.project, PID, id)).toBeUndefined();
  });

  it('schema maior deixa os dados por elemento somente leitura', () => {
    const { store, issuer, run, wall } = setup();
    const id = issuer.issue(PID, 'w');
    expect(run([wall(id), { type: 'setElementPluginData', elementId: id, key: 'k', value: 1 }], { dataSchema: 3 }).ok).toBe(true);
    expect(pluginDataReadOnly(store.project, PID, 3)).toBe(false);
    expect(pluginDataReadOnly(store.project, PID, 2)).toBe(true);
    const r = run([{ type: 'setElementPluginData', elementId: id, key: 'k', value: 2 }], { dataSchema: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/somente leitura/);
    expect(run([{ type: 'deleteElementPluginData', elementId: id, key: 'k' }], { dataSchema: 2 }).ok).toBe(false);
    expect(pluginElementData(store.project, PID, id)).toEqual({ k: 1 });
  });

  it('apagar o elemento remove em cascata os dados de plugin ligados a ele', () => {
    const { store, issuer, run, wall } = setup();
    const id = issuer.issue(PID, 'w');
    expect(run([wall(id), { type: 'setElementPluginData', elementId: id, key: 'k', value: 1 }]).ok).toBe(true);
    expect(pluginElementData(store.project, PID, id)).toEqual({ k: 1 });
    expect(run([{ type: 'deleteElements', ids: [id] }]).ok).toBe(true);
    expect(pluginElementData(store.project, PID, id)).toBeUndefined();
    store.undo();
    expect(pluginElementData(store.project, PID, id)).toEqual({ k: 1 });
  });
});
