import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Decisão do dono (11/12): a caixa de embutir tem furos para romper em TODAS as faces. As entradas laterais `a` e `b` são as dos
 * projetos antigos (mesmos ids, posições e direções); `c`, `d` e `e` são topo, base e fundo. As posições são literais das
 * famílias, não contas do código testado. A ficha elet-caixas acrescentou os knockouts de 1/2" e 1" (c12..e1) ao redor do
 * 3/4" central (a..e), cada um com a sua ligação no mesmo centro.
 */

const CAIXAS = ['fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal'] as const;

const LITERAIS = [
  { id: 'a', nome: 'Entrada esquerda', posicao: ['0', 'P / 2', 'hInst + A / 2'], direcao: ['-1', '0', '0'] },
  { id: 'b', nome: 'Entrada direita', posicao: ['L', 'P / 2', 'hInst + A / 2'], direcao: ['1', '0', '0'] },
  { id: 'c', nome: 'Entrada superior', posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] },
  { id: 'd', nome: 'Entrada inferior', posicao: ['L / 2', 'P / 2', 'hInst'], direcao: ['0', '0', '-1'] },
  { id: 'e', nome: 'Entrada de fundo', posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] },
] as const;

const EXTRAS = [
  { id: 'c12', nome: 'Entrada superior esquerda (1/2 polegada)', posicao: ['max(12.5, L * 0.2)', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'], diametro: '20' },
  { id: 'c1', nome: 'Entrada superior direita (1 polegada)', posicao: ['min(L - 18.5, L * 0.8)', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'], diametro: '32' },
  { id: 'd12', nome: 'Entrada inferior esquerda (1/2 polegada)', posicao: ['max(12.5, L * 0.2)', 'P / 2', 'hInst'], direcao: ['0', '0', '-1'], diametro: '20' },
  { id: 'd1', nome: 'Entrada inferior direita (1 polegada)', posicao: ['min(L - 18.5, L * 0.8)', 'P / 2', 'hInst'], direcao: ['0', '0', '-1'], diametro: '32' },
  { id: 'e12', nome: 'Entrada de fundo esquerda (1/2 polegada)', posicao: ['max(12.5, L * 0.2)', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'], diametro: '20' },
  { id: 'e1', nome: 'Entrada de fundo direita (1 polegada)', posicao: ['min(L - 18.5, L * 0.8)', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'], diametro: '32' },
] as const;

describe('caixas de embutir: saídas em todas as faces', () => {
  for (const familiaId of CAIXAS) {
    it(`${familiaId}: ligações nas cinco faces, com a/b dos projetos antigos iguais e c/d/e nas faces novas`, () => {
      const f = familiaDaBiblioteca(familiaId);
      expect(f).toBeTruthy();
      const ligacoes = f!.ligacoes ?? [];
      expect(ligacoes.map((l) => l.id)).toEqual(familiaId === 'fam_caixa_octogonal' ? ['a', 'b', 'c', 'd', 'e'] : ['a', 'b', 'c', 'd', 'e', 'c12', 'c1', 'd12', 'd1', 'e12', 'e1']);
      const octogonal = familiaId === 'fam_caixa_octogonal';
      const esperado = (posicao: readonly string[]): readonly string[] =>
        octogonal ? [posicao[0]!, posicao[1]!, posicao[2]!.replace(/^hInst \+ /, '').replace(/^hInst$/, '0')] : posicao;
      for (const literal of LITERAIS) {
        const l = ligacoes.find((x) => x.id === literal.id);
        expect(l).toBeTruthy();
        expect(l!.nome).toBe(literal.nome);
        expect(l!.dominio).toBe('eletroduto');
        expect(l!.posicao).toEqual(esperado(literal.posicao));
        expect(l!.direcao).toEqual(literal.direcao);
        expect(l!.diametro).toBe('De');
      }
      if (!octogonal) {
        for (const extra of EXTRAS) {
          const l = ligacoes.find((x) => x.id === extra.id);
          expect(l, extra.id).toBeTruthy();
          expect(l!.nome).toBe(extra.nome);
          expect(l!.dominio).toBe('eletroduto');
          expect(l!.posicao).toEqual(esperado(extra.posicao));
          expect(l!.direcao).toEqual(extra.direcao);
          expect(l!.diametro).toBe(extra.diametro);
        }
      }
    });

    it(`${familiaId}: a descrição cita as entradas de fundo`, () => {
      const f = familiaDaBiblioteca(familiaId);
      expect(f!.descricao).toContain('fundo');
    });
  }
});
