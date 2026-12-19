import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, garantirCaixaria } from './caixaria.ts';
import { compilarFrentesCompleto } from './caixariaFrentesCompilar.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { preencherVao } from './caixariaEstrutura.ts';
import { tentar } from './expressao.ts';
import {
  conflitoComPreenchimento,
  desenharPortaNaFachada,
  idDaParteVao,
  parteNaPosicao,
  retanguloDaParteDaFachada,
} from './fachada.ts';
import { definirFrente, type FrenteModulo } from './frentesModulo.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import { MODELOS_PARTIDA } from './modelosPartida.ts';
import type { Peca } from './tipos.ts';

const M = { L: 1800, A: 2400, esp: 18 };
const VAL = (formula: string, env: Record<string, number>): number => {
  const r = tentar(formula, env);
  if (!r.ok) throw new Error(r.erro.message);
  return Number(r.valor);
};

describe('F6 D5: a fachada reconhece a porta de preenchimento dos modelos prontos', () => {
  it('o roupeiro de 3 portas de correr mostra a porta do vão raiz como parte selecionável e recusa segunda porta sobreposta', () => {
    const f = MODELOS_PARTIDA.find((m) => m.id === 'fam_partida_roupeiro')!.construir();
    const cx = garantirCaixaria(f);
    const parte = parteNaPosicao(cx, 900, 1200, M);
    expect(parte).not.toBeNull();
    expect(parte!.parteId).toBe(idDaParteVao('raiz'));
    expect(parte!.frente).toBeNull();
    expect(parte!.preenchimento).toMatchObject({ tipo: 'porta', estilo: 'correr', folhasCorrer: 3 });
    expect(retanguloDaParteDaFachada(cx, parte!.parteId, M)).toEqual({ x0: 18, x1: 1782, z0: 88, z1: 2382 });
    expect(conflitoComPreenchimento(cx, { x0: 0, x1: 1800, z0: 0, z1: 2400 }, M, ['porta'])).toBe(true);

    const antes = f.pecas.filter((p) => p.papel === 'porta').length;
    const r = desenharPortaNaFachada(cx, { x0: 0, x1: 1800, z0: 0, z1: 2400 }, { folhas: 2 }, M);
    expect(r.erro).toMatch(/já existe uma porta/);
    expect(cx.frentes).toBeUndefined();
    expect(f.pecas.filter((p) => p.papel === 'porta')).toHaveLength(antes);
  });
});

describe('F6 D10: porta de correr completa e limite do basculante', () => {
  function correrPreenchimento(folhas: number): { f: ReturnType<typeof criarFamiliaCaixaria>; pecas: Peca[] } {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'correr', montagem: 'sobreposta', folhasCorrer: folhas })).toBeNull();
    sincronizarCaixaria(f);
    return { f, pecas: f.pecas };
  }

  it('correr gera trilho inferior e superior, sem dobradiça, e aceita as folhas escolhidas', () => {
    const { f, pecas } = correrPreenchimento(3);
    expect(pecas.filter((p) => p.nome === 'Porta de correr 1' || p.nome === 'Porta de correr 2' || p.nome === 'Porta de correr 3')).toHaveLength(3);
    expect(pecas.find((p) => p.id === 'cx_trilho_inf_raiz')?.nome).toBe('Trilho inferior');
    expect(pecas.find((p) => p.id === 'cx_trilho_sup_raiz')?.nome).toBe('Trilho superior');
    expect(f.ferragens.some((g) => /dobradi/i.test(g.nome))).toBe(false);
    expect(f.ferragens.some((g) => g.nome === 'Kit porta de correr')).toBe(true);
  });

  it('frentes de correr também geram trilho e não geram dobradiça', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const cx = garantirCaixaria(f);
    const frente: FrenteModulo = { id: 'c', area: { id: 'a-c', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'porta', folhas: 3, correr: true };
    expect(definirFrente(cx, frente, 1, 1)).toBeNull();
    const { pecas, ferragens } = compilarFrentesCompleto(cx, 800, 720, 560, 18);
    expect(pecas.filter((p) => p.nome === 'Trilho inferior' || p.nome === 'Trilho superior')).toHaveLength(2);
    expect(ferragens.some((g) => /dobradi/i.test(g.nome))).toBe(false);
    expect(ferragens.some((g) => g.nome === 'Kit porta de correr')).toBe(true);
  });

  it('recusa basculante acima do limite de altura e aceita uma porta baixa', () => {
    const alta = criarFamiliaCaixaria({ L: 800, A: 2400, P: 600 });
    const erro = preencherVao(alta, 'raiz', { tipo: 'porta', estilo: 'basculante', montagem: 'sobreposta' });
    expect(erro).toMatch(/basculante passa de 900 mm/);
    expect(alta.caixaria!.raiz.preenchimento).toBeUndefined();

    const baixa = criarFamiliaCaixaria({ L: 800, A: 600, P: 350 });
    expect(preencherVao(baixa, 'raiz', { tipo: 'porta', estilo: 'basculante', montagem: 'sobreposta' })).toBeNull();
    expect(baixa.caixaria!.raiz.preenchimento).toMatchObject({ tipo: 'porta', estilo: 'basculante' });
  });
});

describe('F6 D11: 3 folhas de correr terminam dentro da caixa', () => {
  function folhasDoRoupeiro(L: number): void {
    const f = MODELOS_PARTIDA.find((m) => m.id === 'fam_partida_roupeiro')!.construir();
    if (L !== 1800) expect(definirMedidaFinal(f, 'L', L)).toBeNull();
    const env = { L, A: 2400, P: 600, esp: 18 };
    const folhas = f.pecas.filter((p) => p.id.startsWith('cx_porta_raiz_'));
    expect(folhas).toHaveLength(3);
    const xs = folhas.map((p) => VAL(p.origem[0]!, env));
    const ws = folhas.map((p) => VAL(p.tamanho[0]!, env));
    for (let k = 0; k < 3; k++) {
      expect(xs[k]!).toBeGreaterThanOrEqual(0);
      expect(xs[k]! + ws[k]!).toBeLessThanOrEqual(L);
    }
    expect(xs[2]! + ws[2]!).toBeCloseTo(L - 2, 3);
  }

  it('em 1800 mm a terceira folha termina em 1798, não em 1813', () => {
    folhasDoRoupeiro(1800);
  });

  it('em 2400 mm a terceira folha termina em 2398, não em 2413', () => {
    folhasDoRoupeiro(2400);
  });
});
