import { describe, expect, it } from 'vitest';
import {
  decisaoDoClique,
  encaixeNaDivisoria,
  fantasmaDaFrente,
  folhaDoVaoNaGrade,
  frenteDosMarcados,
  frenteDoClique,
  type FolhaVao,
} from './frenteModoTres.ts';

/*
 * Caixa L 800, A 720, esp 18, com divisória vertical em 391..409 e prateleira em 351..369.
 * Grade: xs [0, 391, 409, 800] e zs [0, 351, 369, 720].
 * Colunas: 0 = 0..391, 1 = faixa 391..409, 2 = 409..800. Linhas: 0 = 0..351, 1 = faixa 351..369, 2 = 369..720.
 */
const GRADE = { xs: [0, 391, 409, 800], zs: [0, 351, 369, 720] };
const ESP = 18;

/*
 * Grade 2x2 de vãos com faixas: v1 = (c0, r0), v2 = (c2, r0), v3 = (c2, r2), v4 = (c0, r2). A célula c1 e a r1 são as
 * faixas das divisórias; ali não há vão.
 */
const FOLHAS: FolhaVao[] = [
  { id: 'v1', c0: 0, c1: 0, r0: 0, r1: 0 },
  { id: 'v2', c0: 2, c1: 2, r0: 0, r1: 0 },
  { id: 'v3', c0: 2, c1: 2, r0: 2, r1: 2 },
  { id: 'v4', c0: 0, c1: 0, r0: 2, r1: 2 },
];

describe('frenteDoClique', () => {
  it('um clique: a área é a própria folha (coluna 0, linha 0)', () => {
    expect(frenteDoClique('v1', null, FOLHAS)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 0, r0: 0, r1: 0 });
  });

  it('dois cliques na mesma linha: cobre da coluna 0 à 2; a coluna 1 é faixa e entra como célula de faixa', () => {
    // A coluna 1 (391..409) não é vão, mas fica ENTRE os dois cliques: a frente cobre a divisória até o meio (F1),
    // então a área é o retângulo cheio c0 0..2 e não um par de colunas soltas.
    expect(frenteDoClique('v1', 'v2', FOLHAS)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 2, r0: 0, r1: 0 });
  });

  it('dois vãos em diagonal não formam retângulo', () => {
    expect(frenteDoClique('v1', 'v3', FOLHAS)).toBe('os vãos marcados não formam um retângulo');
  });

  it('vão desconhecido no início ou no fim é recusado', () => {
    expect(frenteDoClique('nao', null, FOLHAS)).toBe('vão não existe');
    expect(frenteDoClique('v1', 'nao', FOLHAS)).toBe('vão não existe');
  });
});

describe('fantasmaDaFrente', () => {
  it('coluna 0, linha 0: borda direita 391 + 9 - 1 = 399; externas recuam 2; topo na prateleira 351 + 9 - 1 = 359', () => {
    const area = { id: 'area-c0-r0', c0: 0, c1: 0, r0: 0, r1: 0 };
    // F1: face externa recua a folga (2 mm, padrão) e não estende; divisória avança esp/2 (9) e recua folga/2 (1).
    expect(fantasmaDaFrente(area, GRADE, ESP)).toEqual({ x0: 2, x1: 399, z0: 2, z1: 359 });
  });
});

describe('encaixeNaDivisoria', () => {
  it('355 encosta em 351 (4 <= 6)', () => {
    expect(encaixeNaDivisoria(355, [351], 6)).toBe(351);
  });

  it('500 fica longe de 351 e arredonda a 1 mm', () => {
    expect(encaixeNaDivisoria(500, [351], 6)).toBe(500);
  });

  it('357,4 está a 6,4 de 351 (fora da tolerância 6) e arredonda para 357', () => {
    expect(encaixeNaDivisoria(357.4, [351], 6)).toBe(357);
  });

  it('sem divisórias, -1 permanece -1', () => {
    expect(encaixeNaDivisoria(-1, [], 6)).toBe(-1);
  });
});

describe('frenteDosMarcados', () => {
  it('nenhum vão marcado: recusado (Enter sem marcação não chega aqui)', () => {
    expect(frenteDosMarcados([], FOLHAS)).toBe('nenhum vão marcado');
  });

  it('um vão marcado: a própria folha (c0 0, linha 0)', () => {
    expect(frenteDosMarcados(['v1'], FOLHAS)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 0, r0: 0, r1: 0 });
  });

  it('v1 e v2 na mesma linha: c0 0 a c2 2 (a faixa do meio entra); a ordem da marcação não muda nada', () => {
    expect(frenteDosMarcados(['v1', 'v2'], FOLHAS)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 2, r0: 0, r1: 0 });
    expect(frenteDosMarcados(['v2', 'v1'], FOLHAS)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 2, r0: 0, r1: 0 });
  });

  it('v2 e v3 na mesma coluna: c2 2, linhas 0 a 2 (a prateleira do meio entra)', () => {
    expect(frenteDosMarcados(['v2', 'v3'], FOLHAS)).toEqual({ id: 'area-c2-r0', c0: 2, c1: 2, r0: 0, r1: 2 });
  });

  it('2x2 com os quatro marcados: área c0 0 a c2 2, linhas r0 0 a r2 2 (faixas das divisórias incluídas)', () => {
    expect(frenteDosMarcados(['v1', 'v2', 'v3', 'v4'], FOLHAS)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 2, r0: 0, r1: 2 });
  });

  it('um vão só num canto da grade 2x2: a própria folha (c2, r2)', () => {
    expect(frenteDosMarcados(['v3'], FOLHAS)).toEqual({ id: 'area-c2-r2', c0: 2, c1: 2, r0: 2, r1: 2 });
  });

  it('linha de três vãos (a, m, b nas células 0, 2, 4) com só a e b marcados: mesma linha, a caixa vale inteira (c0 0 a c4)', () => {
    const LINHA: FolhaVao[] = [
      { id: 'a', c0: 0, c1: 0, r0: 0, r1: 0 },
      { id: 'm', c0: 2, c1: 2, r0: 0, r1: 0 },
      { id: 'b', c0: 4, c1: 4, r0: 0, r1: 0 },
    ];
    expect(frenteDosMarcados(['a', 'b'], LINHA)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 4, r0: 0, r1: 0 });
  });

  it('duas diagonais (2 de 4) não formam retângulo, nas duas direções', () => {
    expect(frenteDosMarcados(['v1', 'v3'], FOLHAS)).toBe('os vãos marcados não formam um retângulo');
    expect(frenteDosMarcados(['v2', 'v4'], FOLHAS)).toBe('os vãos marcados não formam um retângulo');
  });

  it('três de quatro (L) não formam retângulo: o quarto vão cai dentro da caixa', () => {
    expect(frenteDosMarcados(['v1', 'v2', 'v3'], FOLHAS)).toBe('os vãos marcados não formam um retângulo');
    expect(frenteDosMarcados(['v1', 'v2', 'v4'], FOLHAS)).toBe('os vãos marcados não formam um retângulo');
  });

  it('id desconhecido é recusado', () => {
    expect(frenteDosMarcados(['v1', 'nao'], FOLHAS)).toBe('vão não existe');
  });
});

describe('decisaoDoClique', () => {
  it('clique sem Alt marca o vão', () => {
    expect(decisaoDoClique('v1', false)).toBe('marcar');
  });

  it('Alt+clique cria a linha, sem marcar', () => {
    expect(decisaoDoClique('v1', true)).toBe('linha');
  });

  it('clique fora de vão (sem id) não faz nada', () => {
    expect(decisaoDoClique(null, false)).toBe('nada');
    expect(decisaoDoClique(null, true)).toBe('nada');
  });
});

describe('folhaDoVaoNaGrade', () => {
  it('vão entre a divisória e a direita, embaixo: coluna 1, linha 0', () => {
    expect(folhaDoVaoNaGrade({ id: 'v2', x0: 409, x1: 800, z0: 0, z1: 351 }, GRADE))
      .toEqual({ id: 'v2', c0: 2, c1: 2, r0: 0, r1: 0 });
  });

  it('vão da esquerda em cima: coluna 0, linha 2', () => {
    expect(folhaDoVaoNaGrade({ id: 'v3', x0: 0, x1: 391, z0: 369, z1: 720 }, GRADE))
      .toEqual({ id: 'v3', c0: 0, c1: 0, r0: 2, r1: 2 });
  });

  it('vão fora da grade não tem célula', () => {
    expect(folhaDoVaoNaGrade({ id: 'x', x0: 900, x1: 1000, z0: 0, z1: 100 }, GRADE)).toBeNull();
  });
});
