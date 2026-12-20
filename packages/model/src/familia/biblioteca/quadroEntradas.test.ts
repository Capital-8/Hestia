import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha 0.2.9 (G1): o quadro precisa de uma entrada de eletroduto por posição de disjuntor, no topo e na base, como num quadro real.
 * As entradas `a`, `b`, `c` e `d` são as dos projetos antigos e não mudam; `e` a `l` completam as doze posições padrão.
 * Junção elet-hosp (hInst): a cota z das entradas passou a ser relativa ao centro do quadro em hInst (1,50 m padrão),
 * então os literais de posição incluem (hInst - A / 2); x, y e direção não mudaram.
 */

const QUADRO = 'fam_quadro_distribuicao_eletrico';

const ANTIGAS = [
  { id: 'a', nome: 'Entrada superior esquerda', posicao: ['L / 3', 'P / 2', '(hInst - A / 2) + (A)'], direcao: ['0', '0', '1'] },
  { id: 'b', nome: 'Entrada superior direita', posicao: ['2 * L / 3', 'P / 2', '(hInst - A / 2) + (A)'], direcao: ['0', '0', '1'] },
  { id: 'c', nome: 'Entrada inferior esquerda', posicao: ['L / 3', 'P / 2', '(hInst - A / 2) + (0)'], direcao: ['0', '0', '-1'] },
  { id: 'd', nome: 'Entrada inferior direita', posicao: ['2 * L / 3', 'P / 2', '(hInst - A / 2) + (0)'], direcao: ['0', '0', '-1'] },
] as const;

const TOPO_NOVAS = [
  { id: 'e', nome: 'Entrada superior 1', posicao: ['0', 'P / 2', '(hInst - A / 2) + (A)'] },
  { id: 'f', nome: 'Entrada superior 2', posicao: ['L / 6', 'P / 2', '(hInst - A / 2) + (A)'] },
  { id: 'g', nome: 'Entrada superior 3', posicao: ['L / 2', 'P / 2', '(hInst - A / 2) + (A)'] },
  { id: 'h', nome: 'Entrada superior 4', posicao: ['5 * L / 6', 'P / 2', '(hInst - A / 2) + (A)'] },
] as const;

const BASE_NOVAS = [
  { id: 'i', nome: 'Entrada inferior 1', posicao: ['0', 'P / 2', '(hInst - A / 2) + (0)'] },
  { id: 'j', nome: 'Entrada inferior 2', posicao: ['L / 6', 'P / 2', '(hInst - A / 2) + (0)'] },
  { id: 'k', nome: 'Entrada inferior 3', posicao: ['L / 2', 'P / 2', '(hInst - A / 2) + (0)'] },
  { id: 'l', nome: 'Entrada inferior 4', posicao: ['5 * L / 6', 'P / 2', '(hInst - A / 2) + (0)'] },
] as const;

describe('quadro de distribuição: uma entrada por posição de disjuntor', () => {
  it('tem doze entradas, com a, b, c e d dos projetos antigos iguais e e a l acrescentadas', () => {
    const f = familiaDaBiblioteca(QUADRO);
    expect(f).toBeTruthy();
    const ligacoes = f!.ligacoes ?? [];
    expect(ligacoes).toHaveLength(12);
    expect(ligacoes.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']);
    expect(new Set(ligacoes.map((l) => l.id)).size).toBe(12);
  });

  it('as quatro entradas antigas mantêm nome, posição e direção', () => {
    const f = familiaDaBiblioteca(QUADRO);
    for (const literal of ANTIGAS) {
      const l = f!.ligacoes?.find((x) => x.id === literal.id);
      expect(l).toBeTruthy();
      expect(l!.nome).toBe(literal.nome);
      expect(l!.posicao).toEqual(literal.posicao);
      expect(l!.direcao).toEqual(literal.direcao);
      expect(l!.dominio).toBe('eletroduto');
      expect(l!.diametro).toBe('DN');
    }
  });

  it('seis entradas no topo e seis na base, em posições distintas ao longo da largura', () => {
    const f = familiaDaBiblioteca(QUADRO);
    for (const literal of TOPO_NOVAS) {
      const l = f!.ligacoes?.find((x) => x.id === literal.id);
      expect(l).toBeTruthy();
      expect(l!.nome).toBe(literal.nome);
      expect(l!.posicao).toEqual(literal.posicao);
      expect(l!.direcao).toEqual(['0', '0', '1']);
    }
    for (const literal of BASE_NOVAS) {
      const l = f!.ligacoes?.find((x) => x.id === literal.id);
      expect(l).toBeTruthy();
      expect(l!.nome).toBe(literal.nome);
      expect(l!.posicao).toEqual(literal.posicao);
      expect(l!.direcao).toEqual(['0', '0', '-1']);
    }
    const xs = (ids: readonly string[]): string[] => ids.map((id) => f!.ligacoes!.find((l) => l.id === id)!.posicao[0]!);
    expect(xs(['e', 'f', 'a', 'g', 'b', 'h'])).toEqual(['0', 'L / 6', 'L / 3', 'L / 2', '2 * L / 3', '5 * L / 6']);
    expect(xs(['i', 'j', 'c', 'k', 'd', 'l'])).toEqual(['0', 'L / 6', 'L / 3', 'L / 2', '2 * L / 3', '5 * L / 6']);
  });

  it('a descrição avisa que são doze entradas, seis em cima e seis embaixo', () => {
    const f = familiaDaBiblioteca(QUADRO);
    expect(f!.descricao).toContain('Doze entradas');
    expect(f!.descricao).toContain('seis em cima e seis embaixo');
  });
});
