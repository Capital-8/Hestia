import { describe, expect, it } from 'vitest';
import { montarForma } from './formas.ts';
import { bancada } from './apoioTeste.ts';
import { solidosDe } from './geometria.ts';

const anel = [[280, 0], [310, 0], [310, 180], [280, 180], [280, 0]];
const pontosDoPerfil = (pontos: number[][], resto: object = {}) => {
  const f = montarForma({ tipo: 'torneado', pontos, ...resto }).forma as { perfil: { pontos: [string, string][] } };
  return f.perfil.pontos.map((p) => p.map(Number));
};

/** Há face (triângulo) com vértice no eixo do torneado = tampa fechando o furo. */
async function tocaOEixo(pontos: number[][], resto: object = {}): Promise<boolean> {
  const b = bancada();
  await b.chamar('criador.criar', { tipo: 'livre', nome: 'Aro', largura: 620, altura: 180, profundidade: 620 });
  await b.chamar('criador.corpo', { id: 'aro', forma: { tipo: 'torneado', pontos, ...resto }, material: 'comp_grafite', posicao: [0, 0, 0] });
  const s = solidosDe(b.familia()).solidos[0]!;
  for (let i = 0; i < s.posicoes.length; i += 3) if (Math.hypot(s.posicoes[i]! * 1000 - 310, s.posicoes[i + 1]! * 1000 - 310) < 100) return true;
  return false;
}

describe('torneado em anel', () => {
  it('perfil que volta ao primeiro ponto não ganha tampa', async () => {
    expect(pontosDoPerfil(anel).every((p) => p[0]! >= 280)).toBe(true);
    expect(await tocaOEixo(anel)).toBe(false);
  });
  it('"fechado": true também, sem repetir o ponto', async () => {
    expect(await tocaOEixo(anel.slice(0, 4), { fechado: true })).toBe(false);
  });
  it('perfil aberto continua fechando no eixo (vaso, pé)', () => {
    expect(pontosDoPerfil([[60, 0], [90, 100]])).toEqual([[0, 0], [60, 0], [90, 100], [0, 100]]);
  });
});

describe('casca de grade 2x2', () => {
  const grade = [[[0, 0, 0], [400, 0, 0]], [[0, 0, 300], [400, 0, 300]]];
  it('sai plana e com as bordas retas, sem virar bolha', () => {
    const f = montarForma({ tipo: 'casca', grade, espessura: 6 }).forma as { subdivisao?: number };
    expect(f.subdivisao ?? 0).toBe(0);
  });
  it('a subdivisão pedida continua valendo', () => {
    expect((montarForma({ tipo: 'casca', grade, espessura: 6, subdivisao: 2 }).forma as { subdivisao?: number }).subdivisao).toBe(2);
  });
});
