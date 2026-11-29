import { describe, expect, it } from 'vitest';
import {
  areasSeSobrepoem,
  celulasSemFrente,
  celulasSemFrenteReais,
  gradeDeLinhas,
  mesclarCelulas,
  posicoesDaLinha,
  retanguloDaArea,
  validarAreas,
  type AreaFrente,
} from './frentesGrade.ts';

const GRADE = { xs: [0, 400, 800], zs: [0, 1800, 2400] };

const p = (id: string, c0: number, c1: number, r0: number, r1: number): AreaFrente => ({
  id,
  c0,
  c1,
  r0,
  r1,
});

describe('frentesGrade: posicoesDaLinha', () => {
  it('proporcional, fixo_inicio e fixo_fim', () => {
    expect(posicoesDaLinha({ id: 'a', eixo: 'x', modo: 'proporcional', valor: 0.5 }, 0, 800)).toBe(400);
    expect(posicoesDaLinha({ id: 'b', eixo: 'z', modo: 'fixo_inicio', valor: 1800 }, 0, 2400)).toBe(1800);
    expect(posicoesDaLinha({ id: 'c', eixo: 'z', modo: 'fixo_fim', valor: 600 }, 0, 2400)).toBe(1800);
  });
});

describe('frentesGrade: gradeDeLinhas', () => {
  it('ordena, inclui extremos e funde posições a menos de 0,5 mm', () => {
    const g = gradeDeLinhas(
      { x0: 0, x1: 800, z0: 0, z1: 2400 },
      [400, 400.2, 0, 800],
      [1800, 0, 2400],
    );
    expect(g.xs).toEqual([0, 400, 800]);
    expect(g.zs).toEqual([0, 1800, 2400]);
  });
});

describe('frentesGrade: retanguloDaArea', () => {
  it('converte índices de células em milímetros', () => {
    expect(retanguloDaArea(p('a', 0, 1, 1, 1), GRADE)).toEqual({ x0: 0, x1: 800, z0: 1800, z1: 2400 });
    expect(retanguloDaArea(p('a', 0, 0, 0, 0), GRADE)).toEqual({ x0: 0, x1: 400, z0: 0, z1: 1800 });
  });
  it('null fora da grade e com intervalo invertido', () => {
    expect(retanguloDaArea(p('a', 0, 5, 0, 0), GRADE)).toBeNull();
    expect(retanguloDaArea(p('a', 1, 0, 0, 0), GRADE)).toBeNull();
  });
});

describe('frentesGrade: areasSeSobrepoem', () => {
  it('compartilhar uma coluna é sobreposição; células vizinhas em linhas distintas não', () => {
    expect(areasSeSobrepoem(p('a', 0, 1, 0, 0), p('b', 1, 2, 0, 0))).toBe(true);
    expect(areasSeSobrepoem(p('a', 0, 0, 0, 0), p('b', 0, 0, 1, 1))).toBe(false);
  });
});

describe('frentesGrade: validarAreas', () => {
  const base = [p('p', 0, 2, 1, 1), p('g1', 0, 0, 0, 0), p('g2', 1, 2, 0, 0)];
  it('áreas corretas, sem áreas', () => {
    expect(validarAreas(base, 3, 2)).toBeNull();
    expect(validarAreas([], 3, 2)).toBeNull();
  });
  it('sobreposição, fora da grade e id repetido', () => {
    expect(validarAreas([p('p', 0, 2, 1, 1), p('g1', 0, 0, 0, 0), p('g2', 0, 2, 0, 0)], 3, 2)).toBe(
      'áreas sobrepostas',
    );
    expect(validarAreas([p('p', 0, 3, 1, 1), p('g1', 0, 0, 0, 0)], 3, 2)).toBe('área fora da grade');
    expect(validarAreas([p('p', 0, 2, 1, 1), p('p', 0, 0, 0, 0)], 3, 2)).toBe('área repetida');
  });
});

describe('frentesGrade: celulasSemFrente', () => {
  const base = [p('p', 0, 2, 1, 1), p('g1', 0, 0, 0, 0), p('g2', 1, 2, 0, 0)];
  it('grade 3x2 coberta por inteiro e sem a área g2', () => {
    expect(celulasSemFrente(base, 3, 2)).toBe(0);
    expect(celulasSemFrente(base.filter((a) => a.id !== 'g2'), 3, 2)).toBe(2);
  });
});

describe('frentesGrade: celulasSemFrenteReais (faixa da espessura não conta)', () => {
  // Caixa L 800, esp 18, uma divisória vertical: colunas 0 (0 a 391), 1 (391 a 409, a faixa) e 2 (409 a 800).
  const xs = [0, 391, 409, 800];
  const zs = [0, 720];
  it('divisória com as duas colunas cobertas: 0 (a antiga contava 1)', () => {
    const areas = [p('c0', 0, 0, 0, 0), p('c2', 2, 2, 0, 0)];
    expect(celulasSemFrenteReais(areas, xs, zs, 18)).toBe(0);
    expect(celulasSemFrente(areas, 3, 1)).toBe(1);
  });
  it('sem nenhuma área: 2 colunas reais (a faixa 1 sai)', () => {
    expect(celulasSemFrenteReais([], xs, zs, 18)).toBe(2);
  });
  it('só a coluna 0 coberta: 1 (a coluna 2 falta)', () => {
    expect(celulasSemFrenteReais([p('c0', 0, 0, 0, 0)], xs, zs, 18)).toBe(1);
  });
  it('faixa de altura igual a esp também sai (prateleira de 18 mm)', () => {
    expect(celulasSemFrenteReais([], [0, 800], [0, 700, 718, 1000], 18)).toBe(2);
  });
});

describe('frentesGrade: mesclarCelulas', () => {
  it('forma retângulo, id pelo canto mínimo', () => {
    expect(mesclarCelulas([{ c: 0, r: 1 }, { c: 1, r: 1 }, { c: 2, r: 1 }])).toEqual({
      id: 'area-c0-r1',
      c0: 0,
      c1: 2,
      r0: 1,
      r1: 1,
    });
  });
  it('recusa forma não retangular, célula repetida e seleção vazia', () => {
    expect(mesclarCelulas([{ c: 0, r: 0 }, { c: 1, r: 1 }])).toBe('seleção não forma um retângulo');
    expect(mesclarCelulas([{ c: 0, r: 0 }, { c: 0, r: 0 }])).toBe('célula repetida');
    expect(mesclarCelulas([])).toBe('nenhuma célula selecionada');
  });
});
