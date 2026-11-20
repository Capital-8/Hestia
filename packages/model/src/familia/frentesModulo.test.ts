import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import {
  ativarFrentesPorArea,
  definirFrente,
  definirLinhaExtra,
  gradeDaCaixaria,
  removerFrente,
  removerLinhaExtra,
  type FrenteModulo,
} from './frentesModulo.ts';

// Caixa L 800, A 720, P 560, espessura 18, sem rodapé e sem tampo.
// Interior: x de 18 a 782 (lateral + espessura); z de 18 a 702 (base + espessura até o topo).
const L = 800;
const A = 720;
const P = 560;

/** Frente de teste; o cast deixa passar tipos inválidos. */
const frente = (id: string, c0: number, c1: number, r0: number, r1: number, tipo: string = 'porta'): FrenteModulo => ({
  id,
  area: { id: `a-${id}`, c0, c1, r0, r1 },
  tipo: tipo as FrenteModulo['tipo'],
});

describe('frentesModulo: gradeDaCaixaria', () => {
  it('caixa sem divisões: xs [0,800] e zs [0,720]', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(gradeDaCaixaria(cx, L, A, P)).toEqual({ xs: [0, 800], zs: [0, 720] });
  });

  it('divisória vertical no meio: faces em 391 e 409 (interior 18..782, luz 746, meio em 391)', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    expect(gradeDaCaixaria(garantirCaixaria(f), L, A, P)).toEqual({ xs: [0, 391, 409, 800], zs: [0, 720] });
  });

  it('prateleira no meio: faces em 351 e 369 (interior 18..702, luz 666, meio em 351)', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    expect(gradeDaCaixaria(garantirCaixaria(f), L, A, P)).toEqual({ xs: [0, 800], zs: [0, 351, 369, 720] });
  });

  it('linha extra fixo_inicio em z: 360 entra na grade (1800 cairia fora de A = 720)', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 360 })).toBeNull();
    expect(gradeDaCaixaria(cx, L, A, P).zs).toEqual([0, 360, 720]);
  });

  it('linha extra fixo_fim em x: 200 mm do fim vira x = 600', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'l2', eixo: 'x', modo: 'fixo_fim', valor: 200 })).toBeNull();
    expect(gradeDaCaixaria(cx, L, A, P).xs).toEqual([0, 600, 800]);
  });

  it('sem o campo frentes, a grade é a da caixa pura; ler não cria o registro', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(cx.frentes).toBeUndefined();
    expect(gradeDaCaixaria(cx, L, A, P)).toEqual({ xs: [0, 800], zs: [0, 720] });
    expect(cx.frentes).toBeUndefined();
  });
});

describe('frentesModulo: definirFrente e removerFrente', () => {
  it('área válida grava (null); tipo inválido, sobreposição e remoção inexistente', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('f1', 0, 0, 1, 1), 2, 2)).toBeNull();
    expect(definirFrente(cx, frente('fx', 0, 0, 0, 0, 'x'), 2, 2)).toBe('tipo de frente inválido');
    expect(definirFrente(cx, frente('f2', 0, 1, 1, 1, 'gavetas'), 2, 2)).toBe('áreas sobrepostas');
    expect(removerFrente(cx, 'nao')).toBe('frente não existe');
    expect(cx.frentes?.frentes.map((f) => f.id)).toEqual(['f1']);
  });

  it('erro não cria o registro nem altera a caixa', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('fx', 0, 0, 0, 0, 'x'), 2, 2)).toBe('tipo de frente inválido');
    expect(cx.frentes).toBeUndefined();
  });

  it('mesmo id substitui a frente anterior, sem duplicar', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('f1', 0, 0, 0, 0), 2, 2)).toBeNull();
    expect(definirFrente(cx, frente('f1', 1, 1, 1, 1, 'gavetas'), 2, 2)).toBeNull();
    expect(cx.frentes?.frentes).toHaveLength(1);
    expect(cx.frentes?.frentes[0]?.tipo).toBe('gavetas');
  });
});

describe('frentesModulo: definirLinhaExtra e removerLinhaExtra', () => {
  it('valores inválidos recusados; id repetido substitui', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: -5 })).toBe('valor da linha inválido');
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'proporcional', valor: 1.2 })).toBe('valor da linha inválido');
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'proporcional', valor: 0 })).toBe('valor da linha inválido');
    expect(cx.frentes).toBeUndefined();
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 100 })).toBeNull();
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 200 })).toBeNull();
    expect(cx.frentes?.linhasExtras).toEqual([{ id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 200 }]);
  });

  it('linha usada por frente é recusada; sem frentes remove; id inexistente recusado', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 360 })).toBeNull();
    expect(definirFrente(cx, frente('f1', 0, 0, 1, 1), 2, 2)).toBeNull();
    expect(removerLinhaExtra(cx, 'l1')).toBe('a linha é usada por uma frente');
    expect(removerFrente(cx, 'f1')).toBeNull();
    expect(removerLinhaExtra(cx, 'l1')).toBeNull();
    expect(cx.frentes?.linhasExtras).toEqual([]);
    expect(removerLinhaExtra(cx, 'l9')).toBe('linha não existe');
  });
});

describe('frentesModulo: ativarFrentesPorArea', () => {
  it('cria uma frente nenhuma por célula, com id da célula', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(ativarFrentesPorArea(cx, 2, 2)).toBeNull();
    expect(cx.frentes?.linhasExtras).toEqual([]);
    expect(cx.frentes?.frentes.map((f) => f.id)).toEqual(['area-c0-r0', 'area-c1-r0', 'area-c0-r1', 'area-c1-r1']);
    expect(cx.frentes?.frentes[3]).toEqual({ id: 'area-c1-r1', area: { id: 'area-c1-r1', c0: 1, c1: 1, r0: 1, r1: 1 }, tipo: 'nenhuma' });
  });

  it('recusa quando já há frentes e quando a grade é vazia, sem alterar a caixa', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(ativarFrentesPorArea(cx, 0, 2)).toBe('grade sem células');
    expect(cx.frentes).toBeUndefined();
    expect(ativarFrentesPorArea(cx, 1, 1)).toBeNull();
    expect(ativarFrentesPorArea(cx, 2, 2)).toBe('frentes já ativas');
    expect(cx.frentes?.frentes).toHaveLength(1);
  });
});
