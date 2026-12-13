import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  comandosSubstituirMaterial,
  comandosTornarMaterialUnico,
  createEmptyProject,
  normalizarMaterial,
  resumirUsoMaterial,
  type Wall,
} from './index.ts';

function parede(id: string, order: number, levelId: string, typeId = 'wt_alv14'): Wall {
  return {
    id, kind: 'wall', typeId, levelId,
    a: { x: 0, y: order }, b: { x: 4, y: order },
    baseOffset: 0, topLevelId: null, height: 2.8, topOffset: 0, locationLine: 'wallCenter', flipped: false,
    noJoinStart: false, noJoinEnd: false,
    joinStart: { kind: 'butt', flip: false }, joinEnd: { kind: 'butt', flip: false },
    sag: 0, topProfile: null, mark: '', comments: '', order,
  };
}

function cena() {
  const p = createEmptyProject('Escopo');
  p.elements.w1 = parede('w1', 1, 'lv_0');
  p.elements.w2 = parede('w2', 2, 'lv_0');
  p.elements.w3 = parede('w3', 3, 'lv_1');
  return p;
}

const alvoMat = normalizarMaterial({
  id: 'mat_novo', name: 'Novo', color: '#336699', hatch: 'none', gloss: 0.3, opacity: 1, cost: 0, unit: 'm2',
});

describe('resumirUsoMaterial', () => {
  it('conta faces, elementos e pavimentos distintos', () => {
    const r = resumirUsoMaterial(cena(), 'mat_tinta');
    expect(r.elementos).toBe(3);
    expect(r.pavimentos).toBe(2);
    expect(r.faces).toBeGreaterThanOrEqual(3);
    expect(r.elementIds).toEqual(['w1', 'w2', 'w3']);
    expect(r.levelIds).toEqual(['lv_0', 'lv_1']);
  });

  it('material sem uso devolve zeros', () => {
    const r = resumirUsoMaterial(cena(), 'mat_inexistente');
    expect([r.faces, r.elementos, r.pavimentos]).toEqual([0, 0, 0]);
  });

  it('ignora sufixos sintéticos de render', () => {
    expect(resumirUsoMaterial(cena(), 'mat_tinta~abc12').elementos).toBe(3);
  });
});

describe('Tornar único com nome de cópia', () => {
  it('cria "… (cópia)" na biblioteca do projeto só para o elemento clicado e desfaz em 1 passo', () => {
    const store = new ProjectStore(cena());
    const res = comandosTornarMaterialUnico(
      store.project,
      { entityId: 'w1', materialId: 'mat_tinta', origem: 'projeto' },
      { novoNome: 'Tinta (cópia)', escopo: 'elemento' },
    );
    expect(res).not.toBeNull();
    store.exec({ type: 'batch', commands: res!.commands }, 'unico');
    expect(store.project.materials[res!.novoMaterial.id]?.name).toBe('Tinta (cópia)');
    expect(resumirUsoMaterial(store.project, res!.novoMaterial.id).elementIds).toEqual(['w1']);
    expect(resumirUsoMaterial(store.project, 'mat_tinta').elementIds).toEqual(['w2', 'w3']);
    store.undo();
    expect(resumirUsoMaterial(store.project, 'mat_tinta').elementos).toBe(3);
    expect(store.project.materials[res!.novoMaterial.id]).toBeUndefined();
  });
});

describe('comandosSubstituirMaterial', () => {
  it('substitui em todos, edita o tipo no lugar (sem clonar) e desfaz em 1 passo', () => {
    const store = new ProjectStore(cena());
    const cmds = comandosSubstituirMaterial(store.project, 'mat_tinta', alvoMat);
    expect(cmds.length).toBeGreaterThan(0);
    const tiposAntes = Object.keys(store.project.wallTypes).length;
    store.exec({ type: 'batch', commands: cmds }, 'substituir');
    expect(Object.keys(store.project.wallTypes).length).toBe(tiposAntes);
    expect(resumirUsoMaterial(store.project, 'mat_tinta').elementos).toBe(0);
    expect(resumirUsoMaterial(store.project, 'mat_novo').elementos).toBe(3);
    expect(store.project.materials.mat_novo).toBeDefined();
    store.undo();
    expect(resumirUsoMaterial(store.project, 'mat_tinta').elementos).toBe(3);
    expect(store.project.materials.mat_novo).toBeUndefined();
  });

  it('substitui só nos selecionados, clonando o tipo uma vez para o grupo', () => {
    const store = new ProjectStore(cena());
    const tiposAntes = Object.keys(store.project.wallTypes).length;
    const cmds = comandosSubstituirMaterial(store.project, 'mat_tinta', alvoMat, { elementIds: ['w1', 'w2'] });
    store.exec({ type: 'batch', commands: cmds }, 'substituir');
    expect(Object.keys(store.project.wallTypes).length).toBe(tiposAntes + 1);
    expect(resumirUsoMaterial(store.project, 'mat_novo').elementIds).toEqual(['w1', 'w2']);
    expect(resumirUsoMaterial(store.project, 'mat_tinta').elementIds).toEqual(['w3']);
    expect((store.project.elements.w1 as Wall).typeId).toBe((store.project.elements.w2 as Wall).typeId);
    store.undo();
    expect(Object.keys(store.project.wallTypes).length).toBe(tiposAntes);
    expect(resumirUsoMaterial(store.project, 'mat_tinta').elementos).toBe(3);
  });

  it('trocar por si mesmo ou sem uso não gera comandos', () => {
    const p = cena();
    expect(comandosSubstituirMaterial(p, 'mat_tinta', normalizarMaterial({ ...alvoMat, id: 'mat_tinta' }))).toEqual([]);
    expect(comandosSubstituirMaterial(p, 'mat_nada', alvoMat)).toEqual([]);
  });
});
