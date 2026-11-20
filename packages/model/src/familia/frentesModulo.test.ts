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
/** Medidas das linhas e da ativação: L, A e espessura padrão (18 mm). */
const MED = { L, A };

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
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 360 }, MED)).toBeNull();
    expect(gradeDaCaixaria(cx, L, A, P).zs).toEqual([0, 360, 720]);
  });

  it('linha extra fixo_fim em x: 200 mm do fim vira x = 600', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'l2', eixo: 'x', modo: 'fixo_fim', valor: 200 }, MED)).toBeNull();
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
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: -5 }, MED)).toBe('valor da linha inválido');
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'proporcional', valor: 1.2 }, MED)).toBe('valor da linha inválido');
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'proporcional', valor: 0 }, MED)).toBe('valor da linha inválido');
    expect(cx.frentes).toBeUndefined();
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 100 }, MED)).toBeNull();
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 200 }, MED)).toBeNull();
    expect(cx.frentes?.linhasExtras).toEqual([{ id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 200 }]);
  });

  it('linha nova no meio de uma área única: a área atravessada cresce (c1 0 → 1)', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('u', 0, 0, 0, 0), 1, 1)).toBeNull();
    expect(definirLinhaExtra(cx, { id: 'x400', eixo: 'x', modo: 'fixo_inicio', valor: 400 }, MED)).toBeNull();
    expect(cx.frentes?.frentes[0]?.area).toEqual({ id: 'a-u', c0: 0, c1: 1, r0: 0, r1: 0 });
  });

  it('linha nova dentro da coluna direita: ela vira duas colunas (índices 2 e 3), c0 2 c1 2 → c0 2 c1 3', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f); // grade [0, 391, 409, 800]: colunas 0, 1 (faixa da divisória) e 2
    expect(definirFrente(cx, frente('dir', 2, 2, 0, 0), 3, 1)).toBeNull();
    expect(definirLinhaExtra(cx, { id: 'x600', eixo: 'x', modo: 'fixo_inicio', valor: 600 }, MED)).toBeNull();
    expect(gradeDaCaixaria(cx, L, A, P).xs).toEqual([0, 391, 409, 600, 800]);
    expect(cx.frentes?.frentes[0]?.area).toEqual({ id: 'a-dir', c0: 2, c1: 3, r0: 0, r1: 0 });
  });

  it('remover a linha de volta: c1 3 → 2, sem sobreposição', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('dir', 2, 2, 0, 0), 3, 1)).toBeNull();
    expect(definirLinhaExtra(cx, { id: 'x600', eixo: 'x', modo: 'fixo_inicio', valor: 600 }, MED)).toBeNull();
    expect(removerLinhaExtra(cx, 'x600', MED)).toBeNull();
    expect(cx.frentes?.frentes[0]?.area).toEqual({ id: 'a-dir', c0: 2, c1: 2, r0: 0, r1: 0 });
    expect(cx.frentes?.linhasExtras).toEqual([]);
  });

  it('remover linha que deixaria áreas sobrepostas é recusado e a caixa não muda', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'x400', eixo: 'x', modo: 'fixo_inicio', valor: 400 }, MED)).toBeNull();
    expect(definirFrente(cx, frente('a', 0, 0, 0, 0), 2, 1)).toBeNull();
    expect(definirFrente(cx, frente('b', 1, 1, 0, 0), 2, 1)).toBeNull();
    expect(removerLinhaExtra(cx, 'x400', MED)).toBe('remover a linha deixaria áreas sobrepostas');
    expect(cx.frentes?.linhasExtras).toHaveLength(1);
    expect(cx.frentes?.frentes.map((f) => f.area)).toEqual([
      { id: 'a-a', c0: 0, c1: 0, r0: 0, r1: 0 },
      { id: 'a-b', c0: 1, c1: 1, r0: 0, r1: 0 },
    ]);
  });

  it('remover linha com frente que a atravessa remapeia a área (r1 1 → 0); linha inexistente é recusada', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'l1', eixo: 'z', modo: 'fixo_inicio', valor: 360 }, MED)).toBeNull();
    expect(definirFrente(cx, frente('f1', 0, 0, 1, 1), 2, 2)).toBeNull();
    expect(removerLinhaExtra(cx, 'l1', MED)).toBeNull();
    expect(cx.frentes?.frentes[0]?.area).toEqual({ id: 'a-f1', c0: 0, c1: 0, r0: 0, r1: 0 });
    expect(removerLinhaExtra(cx, 'l1', MED)).toBe('linha não existe');
    expect(removerLinhaExtra(cx, 'l9', MED)).toBe('linha não existe');
  });
});

describe('frentesModulo: ativarFrentesPorArea', () => {
  it('uma área por FOLHA: divisória no meio dá duas folhas, id folha-<idDoVao>, colunas 0 e 2 (a faixa da divisória, coluna 1, fica sem área)', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    const [esq, dir] = cx.raiz.filhos!.map((v) => v.id);
    expect(ativarFrentesPorArea(cx, MED)).toBeNull();
    expect(cx.frentes?.linhasExtras).toEqual([]);
    expect(cx.frentes?.frentes).toEqual([
      { id: `folha-${esq}`, area: { id: `folha-${esq}`, c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'nenhuma' },
      { id: `folha-${dir}`, area: { id: `folha-${dir}`, c0: 2, c1: 2, r0: 0, r1: 0 }, tipo: 'nenhuma' },
    ]);
  });

  it('família sem divisões: 1 área cobrindo c0 0, c1 0, r0 0, r1 0', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(ativarFrentesPorArea(cx, MED)).toBeNull();
    expect(cx.frentes?.frentes).toEqual([
      { id: `folha-${cx.raiz.id}`, area: { id: `folha-${cx.raiz.id}`, c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'nenhuma' },
    ]);
  });

  it('recusa quando já há frentes, sem alterar a caixa', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(ativarFrentesPorArea(cx, MED)).toBeNull();
    expect(ativarFrentesPorArea(cx, MED)).toBe('frentes já ativas');
    expect(cx.frentes?.frentes).toHaveLength(1);
  });
});
