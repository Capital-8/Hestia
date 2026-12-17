import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore } from './history.ts';
import { makeWall } from './wall.ts';
import { makeEspalhamento, makePlanta, makeTrepadeira, portePorAltura, ventoDoProjeto } from './vegetacao.ts';
import { categoriaDoElemento } from './graphics.ts';
import { validateProject } from './validate.ts';
import { isPlanta, type Espalhamento, type Planta } from './types.ts';

const mistura = [{ especieId: 'ipe_amarelo', peso: 1, altura: 8, copa: 6 }];

describe('planta como elemento do projeto', () => {
  it('inserir, alterar, copiar, mover e apagar viram passos de desfazer', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'pl1', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 1, y: 2 }, altura: 8, copa: 6 }) });
    expect(s.undoLabel).toBe('Inserir planta');
    s.exec({ type: 'updatePlanta', id: 'pl1', patch: { altura: 9, giro: 1 } });
    expect(s.project.elements.pl1).toMatchObject({ altura: 9, giro: 1 });
    s.exec({ type: 'transform', ids: ['pl1'], transform: { kind: 'translate', d: { x: 3, y: 0 } } });
    expect((s.project.elements.pl1 as Planta).at).toEqual({ x: 4, y: 2 });
    s.exec({ type: 'transform', ids: ['pl1'], transform: { kind: 'translate', d: { x: 0, y: 5 } }, copy: { idMap: { pl1: 'pl2' } } });
    expect(isPlanta(s.project.elements.pl2)).toBe(true);
    expect((s.project.elements.pl2 as Planta).at).toEqual({ x: 4, y: 7 });
    s.exec({ type: 'deletePlanta', id: 'pl1' });
    expect(s.project.elements.pl1).toBeUndefined();
    s.undo();
    expect(s.project.elements.pl1).toBeDefined();
    s.undo(); s.undo(); s.undo(); s.undo();
    expect(s.project.elements.pl1).toBeUndefined();
  });

  it('recusa altura, copa e nível inválidos sem gravar nada', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    expect(() => s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'x', levelId: 'lv_0', especieId: 'a', at: { x: 0, y: 0 }, altura: 0 }) })).toThrow();
    expect(() => s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'x', levelId: 'nao_existe', especieId: 'a', at: { x: 0, y: 0 } }) })).toThrow();
    expect(() => s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'x', levelId: 'lv_0', especieId: 'a', at: { x: NaN, y: 0 } }) })).toThrow();
    expect(Object.keys(s.project.elements)).toHaveLength(0);
  });

  it('planta numa laje volta ao terreno quando a laje é apagada', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    s.exec({ type: 'addSlab', slab: { id: 'sl', kind: 'slab', typeId: Object.keys(s.project.slabTypes)[0]!, levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }], holes: [], heightOffset: 0, slope: null, mark: '', comments: '' } as never });
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'pl', levelId: 'lv_0', especieId: 'a', at: { x: 1, y: 1 }, hospedeiro: 'laje', hospedeiroId: 'sl' }) });
    s.exec({ type: 'deleteElements', ids: ['sl'] });
    expect(s.project.elements.pl).toMatchObject({ hospedeiro: 'terreno' });
  });

  it('categoria gráfica e porte', () => {
    const p = createEmptyProject('T');
    const pl = { ...makePlanta({ id: 'pl', levelId: 'lv_0', especieId: 'a', at: { x: 0, y: 0 } }), order: 0 };
    expect(categoriaDoElemento(pl, p)).toBe('vegetacao');
    expect(portePorAltura(0.4)).toBe('pequeno');
    expect(portePorAltura(3)).toBe('medio');
    expect(portePorAltura(12)).toBe('grande');
  });
});

describe('espalhamento guarda regra, semente e exceções', () => {
  it('uma pincelada é um passo de desfazer e a borracha é só um acréscimo à lista', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    s.exec({ type: 'addEspalhamento', espalhamento: makeEspalhamento({ id: 'e1', levelId: 'lv_0', forma: 'pincelada', tracado: [{ x: 0, y: 0 }, { x: 5, y: 0 }], mistura }) });
    expect(s.undoLabel).toBe('Espalhar plantas');
    s.exec({ type: 'updateEspalhamento', id: 'e1', patch: { borrachas: [{ at: { x: 1, y: 0 }, raio: 1 }] } });
    expect((s.project.elements.e1 as Espalhamento).borrachas).toHaveLength(1);
    s.undo();
    expect((s.project.elements.e1 as Espalhamento).borrachas).toHaveLength(0);
    s.undo();
    expect(s.project.elements.e1).toBeUndefined();
  });

  it('recusa mistura vazia, peso zero e traçado curto', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    const base = { id: 'e', levelId: 'lv_0', forma: 'regiao' as const, tracado: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], mistura };
    expect(() => s.exec({ type: 'addEspalhamento', espalhamento: makeEspalhamento({ ...base, mistura: [] }) })).toThrow();
    expect(() => s.exec({ type: 'addEspalhamento', espalhamento: makeEspalhamento({ ...base, mistura: [{ ...mistura[0]!, peso: 0 }] }) })).toThrow();
    expect(() => s.exec({ type: 'addEspalhamento', espalhamento: makeEspalhamento({ ...base, tracado: [{ x: 0, y: 0 }] }) })).toThrow();
    expect(() => s.exec({ type: 'addEspalhamento', espalhamento: makeEspalhamento({ ...base, densidade: 0 }) })).toThrow();
  });

  it('mover o espalhamento move traçado e borrachas, não a semente', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    s.exec({ type: 'addEspalhamento', espalhamento: makeEspalhamento({ id: 'e1', levelId: 'lv_0', forma: 'pincelada', tracado: [{ x: 0, y: 0 }], mistura, semente: 77, borrachas: [{ at: { x: 1, y: 1 }, raio: 1 }] }) });
    s.exec({ type: 'transform', ids: ['e1'], transform: { kind: 'translate', d: { x: 10, y: 0 } } });
    expect(s.project.elements.e1).toMatchObject({ tracado: [{ x: 10, y: 0 }], semente: 77, borrachas: [{ at: { x: 11, y: 1 }, raio: 1 }] });
  });
});

describe('trepadeira e vento', () => {
  it('a trepadeira precisa de parede, e some junto com ela', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    expect(() => s.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't', levelId: 'lv_0', hostId: 'w', especieId: 'a' }) })).toThrow();
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: Object.keys(s.project.wallTypes)[0]!, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 } }) });
    s.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't', levelId: 'lv_0', hostId: 'w', especieId: 'a' }) });
    expect(validateProject(s.project).filter((i) => i.severity === 'error')).toHaveLength(0);
    s.exec({ type: 'deleteElements', ids: ['w'] });
    expect(s.project.elements.t).toBeUndefined();
    s.undo();
    expect(s.project.elements.t).toBeDefined();
  });

  it('vento: arquivo antigo sem o campo abre com o padrão; comando valida e desfaz', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    delete (s.project as { vento?: unknown }).vento;
    expect(ventoDoProjeto(s.project)).toMatchObject({ ativo: true, velocidadeKmh: 12 });
    s.exec({ type: 'setVento', vento: { velocidadeKmh: 60, direcaoGraus: 90 } });
    expect(ventoDoProjeto(s.project)).toMatchObject({ velocidadeKmh: 60, direcaoGraus: 90 });
    expect(() => s.exec({ type: 'setVento', vento: { velocidadeKmh: 500 } })).toThrow();
    s.undo();
    expect(s.project.vento).toBeUndefined();
  });
});
