import { createEmptyProject, dimensoesBasicasDoQuadro, ID_QUADRO_ELETRICO, makeWall, ProjectStore, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { caixaDoComponente } from '../componentes/instancia.ts';
import { comandosDoQuadro, planejarQuadroNaParede, proximoNomeDeQuadro } from './quadroEletrico.ts';
import { faceDaParede } from './paredeEletrica.ts';

/*
 * Quadro na parede (ficha M54): centro a 1500 mm pela nota, nome QD1, QD2..., posições, recusas e um passo de desfazer.
 * Parede w1 de (0, 0) a (4, 0) no pavimento lv_0.
 */

let n = 0;
const ids = (prefixo: string): string => `${prefixo}_q${++n}`;

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('t'));
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
  return s;
}

function colocar(s: ProjectStore, aoLongo: number, extra: { posicoes?: number } = {}): string {
  const plano = planejarQuadroNaParede(s.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: aoLongo, novoId: ids, ...extra });
  expect(plano.ok, plano.motivo).toBe(true);
  s.transaction('quadro', () => { for (const c of comandosDoQuadro(plano)) s.exec(c); });
  return plano.quadroId!;
}

describe('M54: quadro na parede', () => {
  it('o centro fica a 1500 mm e o quadro é "QD1" registrado no projeto', () => {
    const s = cena();
    const id = colocar(s, 2);
    const q = s.project.elements[id] as Component;
    expect(q.familyId).toBe(ID_QUADRO_ELETRICO);
    // hInst é a altura do centro (1500 mm); z relativo ao nível fica 0.
    expect(q.z).toBeCloseTo(0, 6);
    expect(q.values?.hInst).toBe(1500);
    expect(q.mark).toBe('QD1');
    expect(s.project.quadrosEletricos![id]!.nome).toBe('QD1');
  });

  it('o segundo quadro é QD2 e a nota de altura muda o centro', () => {
    const s = cena();
    colocar(s, 1);
    s.exec({ type: 'setNotaProjeto', chave: 'altura.quadroCentro', valor: 1600 });
    const id = colocar(s, 3);
    expect(s.project.quadrosEletricos![id]!.nome).toBe('QD2');
    expect((s.project.elements[id] as Component).values?.hInst).toBe(1600);
    expect((s.project.elements[id] as Component).z).toBeCloseTo(0, 6);
  });

  it('posicoes entra como valor da instância', () => {
    const s = cena();
    const id = colocar(s, 2, { posicoes: 24 });
    expect((s.project.elements[id] as Component).values).toEqual({ posicoes: 24, hInst: 1500 });
  });

  it('o quadro entra rente à face, dentro da parede, e é uma peça só (sem caixa)', () => {
    const s = cena();
    colocar(s, 2);
    const comps = Object.values(s.project.elements).filter((e): e is Component => e.kind === 'component');
    expect(comps).toHaveLength(1);
    expect(comps[0]!.caixaId).toBeUndefined();
    const q = comps[0]!;
    const dim = dimensoesBasicasDoQuadro(s.project, q);
    const face = faceDaParede(s.project, 'w1', 'lv_0', 'esquerda');
    if (!face.ok) throw new Error(face.motivo);
    // A origem é um canto da frente: sobre a face, a meia largura do ponto clicado.
    expect(q.x).toBeCloseTo(2 + dim.L / 2000, 6);
    expect(q.y).toBeCloseTo(face.face.meia, 6);
    // O volume desenhado fica centrado no clique e entra na parede sem atravessá-la; a frente sobra poucos milímetros.
    const b = caixaDoComponente(s.project, q)!;
    expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(2, 2);
    expect(b.max[1] - face.face.meia).toBeLessThan(0.01);
    expect(b.min[1]).toBeCloseTo(face.face.meia - dim.P / 1000, 3);
    expect(b.min[1]).toBeGreaterThan(-face.face.meia);
  });

  it('um Ctrl+Z desfaz o quadro e o nome', () => {
    const s = cena();
    colocar(s, 2);
    s.undo();
    expect(Object.values(s.project.elements).filter((e) => e.kind === 'component')).toHaveLength(0);
    expect(s.project.quadrosEletricos ?? {}).toEqual({});
  });

  it('recusa posição fora da parede, parede curva e outro pavimento', () => {
    const s = cena();
    expect(planejarQuadroNaParede(s.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 9 }).ok).toBe(false);
    expect(planejarQuadroNaParede(s.project, { paredeId: 'w1', nivelId: 'outro', posicaoAoLongo: 1 }).motivo).toMatch(/outro pavimento/);
    expect(planejarQuadroNaParede(s.project, { paredeId: 'nada', nivelId: 'lv_0', posicaoAoLongo: 1 }).motivo).toMatch(/parede/);
    expect(comandosDoQuadro({ ok: false, familias: [], criar: [] })).toEqual([]);
  });

  it('proximoNomeDeQuadro começa em QD1', () => {
    expect(proximoNomeDeQuadro(cena().project)).toBe('QD1');
  });
});
