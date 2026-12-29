import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makePile,
  makeSlab,
  renumerarMarcasEstruturais,
  validateProject,
  type Column,
  type Footing,
  type Id,
} from './index.ts';

const novo = (): ProjectStore => new ProjectStore(createEmptyProject('renumeracao'));

const mapa = (atribuicoes: ReturnType<typeof renumerarMarcasEstruturais>): Map<Id, string> =>
  new Map(atribuicoes.map((a) => [a.id, a.marcaNova]));

const aplicar = (s: ProjectStore, atribuicoes: ReturnType<typeof renumerarMarcasEstruturais>): void => {
  s.exec({ type: 'setMarcasEstruturais', assignments: atribuicoes.map((a) => ({ id: a.id, marca: a.marcaNova })) });
};

describe('renumeração de marcas estruturais', () => {
  it('ordem de leitura: esquerda→direita/cima→baixo e cima→baixo/esquerda→direita', () => {
    const s = novo();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_bl', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_tr', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 2 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_br', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_tl', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 2 } }) });

    const horizontal = mapa(renumerarMarcasEstruturais(s.project, { escopo: 'columns', ordem: 'horizontal' }));
    expect(horizontal.get('c_tl')).toBe('P1');
    expect(horizontal.get('c_tr')).toBe('P2');
    expect(horizontal.get('c_bl')).toBe('P3');
    expect(horizontal.get('c_br')).toBe('P4');

    const vertical = mapa(renumerarMarcasEstruturais(s.project, { escopo: 'columns', ordem: 'vertical' }));
    expect(vertical.get('c_tl')).toBe('P1');
    expect(vertical.get('c_bl')).toBe('P2');
    expect(vertical.get('c_tr')).toBe('P3');
    expect(vertical.get('c_br')).toBe('P4');

    const invertidoX = mapa(renumerarMarcasEstruturais(s.project, { escopo: 'columns', ordem: 'horizontal', direcaoX: 'decrescente' }));
    expect(invertidoX.get('c_tr')).toBe('P1');
    expect(invertidoX.get('c_tl')).toBe('P2');
    expect(invertidoX.get('c_br')).toBe('P3');
    expect(invertidoX.get('c_bl')).toBe('P4');
  });

  it('lances do mesmo pilar (mesma posição x,y, níveis consecutivos) recebem a mesma marca', () => {
    const s = novo();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_p2_topo', typeId: 'ct_conc_20x40', levelId: 'lv_1', at: { x: 2, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_p1_topo', typeId: 'ct_conc_20x40', levelId: 'lv_1', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_p1_base', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_p2_base', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 } }) });

    const a = renumerarMarcasEstruturais(s.project, { escopo: 'columns' });
    const m = mapa(a);
    expect(m.get('c_p1_base')).toBe('P1');
    expect(m.get('c_p1_topo')).toBe('P1');
    expect(m.get('c_p2_base')).toBe('P2');
    expect(m.get('c_p2_topo')).toBe('P2');
  });

  it('fundação segue o pilar quando ligado (S1 sob P1, B2 sob P2) e usa sequência própria quando desligado', () => {
    const s = novo();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 } }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 's1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c1' }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'b2', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 2, y: 0 }, columnId: 'c2' }) });
    s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 0, y: 0 } }) });

    const ligado = mapa(renumerarMarcasEstruturais(s.project, { escopo: 'todaEstrutura', fundacaoSeguePilar: true }));
    expect(ligado.get('c1')).toBe('P1');
    expect(ligado.get('c2')).toBe('P2');
    expect(ligado.get('s1')).toBe('S1');
    expect(ligado.get('b2')).toBe('B2');
    expect(ligado.get('e1')).toBe('E1');

    const proprio = mapa(renumerarMarcasEstruturais(s.project, { escopo: 'todaEstrutura', fundacaoSeguePilar: false }));
    expect(proprio.get('s1')).toBe('S1');
    expect(proprio.get('b2')).toBe('B1');
    expect(proprio.get('e1')).toBe('E1');
  });

  it('formato por pavimento: dígito pelo índice do nível, sequência de 2 dígitos e passa de 99 para 3 dígitos', () => {
    const s = novo();
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v_b', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 2, y: 0 }, b: { x: 4, y: 0 } }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v_a', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 2, y: 0 } }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v_c', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 2, y: 0 } }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }] }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }] }) });

    const m = mapa(renumerarMarcasEstruturais(s.project, { escopo: 'todaEstrutura', formato: 'por-pavimento' }));
    expect(m.get('v_a')).toBe('V101');
    expect(m.get('v_b')).toBe('V102');
    expect(m.get('v_c')).toBe('V201');
    expect(m.get('l1')).toBe('LJ101');
    expect(m.get('l2')).toBe('LJ201');

    for (let i = 0; i < 100; i++) {
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `vb${String(i).padStart(3, '0')}`, typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: i * 3, y: -5 }, b: { x: i * 3 + 1, y: -5 } }) });
    }
    // Já existia v_c como V201 no nível 2; os 100 novos começam em V202 e o 99º deles vira V2100.
    const muitos = mapa(renumerarMarcasEstruturais(s.project, { escopo: 'beams', formato: 'por-pavimento' }));
    expect(muitos.get('v_c')).toBe('V201');
    expect(muitos.get('vb000')).toBe('V202');
    expect(muitos.get('vb097')).toBe('V299');
    expect(muitos.get('vb098')).toBe('V2100');
  });

  it('marcas fixas nunca mudam e reservam o número; os outros pulam', () => {
    const s = novo();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P2', marcaFixa: true }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 } }) });
    const a = renumerarMarcasEstruturais(s.project, { escopo: 'columns' });
    const m = mapa(a);
    expect(m.get('c1')).toBe('P2');
    expect(m.get('c2')).toBe('P1');
    expect(m.get('c3')).toBe('P3');
    expect(a.find((x) => x.id === 'c1')).toEqual({ id: 'c1', marcaAtual: 'P2', marcaNova: 'P2' });
    aplicar(s, a);
    expect((s.project.elements.c1 as Column).marcaFixa).toBe(true);
    expect((s.project.elements.c2 as Column).marca).toBe('P1');
  });

  it('mantém unicidade sempre (fora as pilhas, que compartilham a marca do pilar)', () => {
    const s = novo();
    for (let i = 0; i < 6; i++) {
      s.exec({ type: 'addColumn', column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i, y: 0 }, marca: i % 2 === 0 ? 'P1' : '' }) });
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i * 2, y: 3 }, b: { x: i * 2 + 1, y: 3 }, marca: 'V1' }) });
    }
    const a = renumerarMarcasEstruturais(s.project, { escopo: 'todaEstrutura' });
    aplicar(s, a);
    const marcasCol = Object.values(s.project.elements).filter((e): e is Column => e.kind === 'column').map((e) => e.marca);
    const marcasViga = Object.values(s.project.elements).filter((e) => e.kind === 'beam').map((e) => (e as { marca?: string }).marca);
    expect(new Set(marcasCol).size).toBe(marcasCol.length);
    expect(new Set(marcasViga).size).toBe(marcasViga.length);
  });

  it('é idempotente: renumerar duas vezes não muda nada na segunda', () => {
    const s = novo();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_1', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 } }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 2, y: 1 } }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v2', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 1 }, b: { x: 2, y: 1 } }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c1' }) });
    const opcoes = { escopo: 'todaEstrutura' as const, formato: 'por-pavimento' as const };
    const a1 = renumerarMarcasEstruturais(s.project, opcoes);
    aplicar(s, a1);
    const a2 = renumerarMarcasEstruturais(s.project, opcoes);
    expect(a2.every((x) => x.marcaNova === x.marcaAtual)).toBe(true);
  });

  it('não altera elementos fora do escopo', () => {
    const s = novo();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P9' }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 2, y: 1 }, marca: 'V9' }) });
    const a = renumerarMarcasEstruturais(s.project, { escopo: 'columns' });
    expect(a.map((x) => x.id)).toEqual(['c1']);
    aplicar(s, a);
    expect((s.project.elements.c1 as Column).marca).toBe('P1');
    expect((s.project.elements.v1 as { marca?: string }).marca).toBe('V9');
  });

  it('400 elementos em menos de 50 ms', () => {
    const s = novo();
    for (let i = 0; i < 200; i++) {
      s.exec({ type: 'addColumn', column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: (i % 20) * 2, y: Math.floor(i / 20) * 2 } }) });
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i * 3, y: 10 }, b: { x: i * 3 + 2, y: 10 } }) });
    }
    const t0 = performance.now();
    const a = renumerarMarcasEstruturais(s.project, { escopo: 'todaEstrutura', formato: 'por-pavimento' });
    const dt = performance.now() - t0;
    expect(a).toHaveLength(400);
    expect(dt).toBeLessThan(50);
  });

  it('um comando = um passo de desfazer (renumerar, editar e trocar)', () => {
    const s = novo();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P5', marcaFixa: true }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'P7' }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'S7' }) });
    const a = renumerarMarcasEstruturais(s.project, { escopo: 'todaEstrutura' });
    aplicar(s, a);
    expect((s.project.elements.c2 as Column).marca).toBe('P1');
    expect((s.project.elements.f1 as Footing).marca).toBe('S5');
    s.undo();
    expect((s.project.elements.c2 as Column).marca).toBe('P7');
    expect((s.project.elements.f1 as Footing).marca).toBe('S7');
    s.redo();
    expect((s.project.elements.c2 as Column).marca).toBe('P1');

    s.exec({ type: 'setMarcaEstrutural', id: 'c2', marca: 'P9', marcaFixa: true });
    expect((s.project.elements.c2 as Column).marca).toBe('P9');
    expect((s.project.elements.c2 as Column).marcaFixa).toBe(true);
    s.undo();
    expect((s.project.elements.c2 as Column).marca).toBe('P1');
    expect((s.project.elements.c2 as Column).marcaFixa).not.toBe(true);
    s.redo();

    s.exec({ type: 'trocarMarcasEstruturais', idA: 'c1', idB: 'c2' });
    expect((s.project.elements.c1 as Column).marca).toBe('P9');
    expect((s.project.elements.c2 as Column).marca).toBe('P5');
    s.undo();
    expect((s.project.elements.c1 as Column).marca).toBe('P5');
    expect((s.project.elements.c2 as Column).marca).toBe('P9');
  });

  it('valida marcaFixa aditiva no projeto', () => {
    const p = createEmptyProject('validacao');
    p.elements.c1 = {
      ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }),
      order: 1,
      marcaFixa: 'sim' as unknown as boolean,
    };
    const issues = validateProject(p);
    expect(issues.some((i) => i.code === 'marca-fixa-invalid' && i.elementId === 'c1')).toBe(true);
  });
});
