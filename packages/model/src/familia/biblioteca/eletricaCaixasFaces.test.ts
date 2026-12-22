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

const extra = (id: string, nome: string, face: 'c' | 'd' | 'e', x: string, z: string, diametro: string) => ({
  id, nome, diametro,
  posicao: [x, face === 'e' ? 'P' : 'P / 2', face === 'c' ? 'hInst + A' : face === 'd' ? 'hInst' : `hInst + ${z}`],
  direcao: face === 'c' ? ['0', '0', '1'] : face === 'd' ? ['0', '0', '-1'] : ['0', '1', '0'],
});

// 4×2: topo e base de 50 × 50 mm só comportam o central; no fundo, 1/2" abaixo e 1" acima dele.
const EXTRAS_4X2 = [
  extra('e12', 'Entrada de fundo inferior (1/2 polegada)', 'e', 'L / 2', 'max(11.5, A * 0.2)', '20'),
  extra('e1', 'Entrada de fundo superior (1 polegada)', 'e', 'L / 2', 'A - 17.5', '32'),
];
const ESQ = 'max(11.5, L * 0.18)';
const DIR = 'min(L - 17.5, L * 0.825)';
const EXTRAS_4X4 = [
  extra('c12', 'Entrada superior esquerda (1/2 polegada)', 'c', ESQ, '', '20'),
  extra('c1', 'Entrada superior direita (1 polegada)', 'c', DIR, '', '32'),
  extra('d12', 'Entrada inferior esquerda (1/2 polegada)', 'd', ESQ, '', '20'),
  extra('d1', 'Entrada inferior direita (1 polegada)', 'd', DIR, '', '32'),
  extra('e12', 'Entrada de fundo esquerda (1/2 polegada)', 'e', ESQ, 'A / 2', '20'),
  extra('e1', 'Entrada de fundo direita (1 polegada)', 'e', DIR, 'A / 2', '32'),
];

describe('caixas de embutir: saídas em todas as faces', () => {
  for (const familiaId of CAIXAS) {
    it(`${familiaId}: ligações nas cinco faces, com a/b dos projetos antigos iguais e c/d/e nas faces novas`, () => {
      const f = familiaDaBiblioteca(familiaId);
      expect(f).toBeTruthy();
      const ligacoes = f!.ligacoes ?? [];
      const extras = familiaId === 'fam_caixa_4x2' ? EXTRAS_4X2 : familiaId === 'fam_caixa_4x4' ? EXTRAS_4X4 : [];
      expect(ligacoes.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd', 'e', ...extras.map((x) => x.id)]);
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
      for (const e of extras) {
        const l = ligacoes.find((x) => x.id === e.id);
        expect(l, e.id).toBeTruthy();
        expect(l!.nome).toBe(e.nome);
        expect(l!.dominio).toBe('eletroduto');
        expect(l!.posicao).toEqual(e.posicao);
        expect(l!.direcao).toEqual(e.direcao);
        expect(l!.diametro).toBe(e.diametro);
      }
    });

    it(`${familiaId}: a descrição cita as entradas de fundo`, () => {
      const f = familiaDaBiblioteca(familiaId);
      expect(f!.descricao).toContain('fundo');
    });
  }
});
