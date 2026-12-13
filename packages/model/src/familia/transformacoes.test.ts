import { describe, expect, it } from 'vitest';
import { criarCorpoPadrao, editarCorpo, adicionarCorpo } from './edicaoCorpos.ts';
import {
  adicionarDeformador,
  adicionarMatriz,
  ativarEspelho,
  definirDeformadores,
  definirPontoGrade,
  editarDeformador,
  escreverCampoTransformacao,
  lerCampoTransformacao,
  promoverTransformacaoParaParametro,
  refletirDeltaEspelho,
  removerDeformador,
  somarDeslocamento,
} from './edicaoTransformacoes.ts';
import { FAMILIA_ARMARIO } from './exemplos.ts';
import { listarCamposDeExpressao } from './validarCampos.ts';
import { validarFamilia } from './validar.ts';
import { criarDeformadorPadrao, criarEspelhoPadrao, criarMatrizPadrao } from './transformacoes.ts';
import type { Familia, Peca } from './tipos.ts';

const nova = (): Familia => structuredClone(FAMILIA_ARMARIO);
const peca = (f: Familia, id: string): Peca => f.pecas.find((p) => p.id === id)!;
const alvoPeca = { tipo: 'peca' as const, id: 'base' };

describe('valores padrão das transformações', () => {
  it('deformador padrão tem o tipo pedido e fórmulas de texto', () => {
    expect(criarDeformadorPadrao('curvar')).toEqual({ tipo: 'curvar', eixo: 'z', angulo: '15', para: 'x' });
    expect(criarDeformadorPadrao('afunilar')).toEqual({ tipo: 'afunilar', eixo: 'z', escala: '0.8' });
    expect(criarDeformadorPadrao('torcer')).toEqual({ tipo: 'torcer', eixo: 'z', angulo: '15' });
    expect(criarDeformadorPadrao('inflar')).toEqual({ tipo: 'inflar', distancia: '10' });
    const grade = criarDeformadorPadrao('grade');
    expect(grade.tipo).toBe('grade');
    if (grade.tipo === 'grade') {
      expect(grade.divisoes).toEqual(['3', '3', '3']);
      expect(grade.pontos).toHaveLength(27);
      expect(grade.pontos![0]).toEqual(['0', '0', '0']);
    }
  });

  it('matriz e espelho padrão são paramétricos e vivos', () => {
    expect(criarMatrizPadrao('linear')).toEqual({ tipo: 'linear', quantidade: '3', passo: ['100', '0', '0'] });
    expect(criarMatrizPadrao('circular')).toEqual({ tipo: 'circular', quantidade: '6', eixo: 'z', angulo: '360', centro: ['0', '0', '0'] });
    expect(criarEspelhoPadrao('x')).toEqual({ eixo: 'x', posicao: 'L/2', vivo: true });
    expect(criarEspelhoPadrao('y').posicao).toBe('P/2');
    expect(criarEspelhoPadrao('z').posicao).toBe('A/2');
  });
});

describe('validação das transformações', () => {
  it('família com campos novos válidos continua limpa', () => {
    const f = nova();
    peca(f, 'base').deformar = [criarDeformadorPadrao('curvar')];
    peca(f, 'base').matriz = criarMatrizPadrao('linear');
    peca(f, 'base').espelho = criarEspelhoPadrao('x');
    expect(validarFamilia(f)).toEqual([]);
  });

  it('matriz e repetir juntas são recusadas', () => {
    const f = nova();
    const p = peca(f, 'prat');
    p.repetir = '3';
    p.matriz = criarMatrizPadrao('linear');
    const erros = validarFamilia(f).filter((x) => x.onde === 'peca:prat.matriz');
    expect(erros).toHaveLength(1);
    expect(erros[0]!.mensagem).toContain('alternativas');
  });

  it('grade com contagem de pontos errada e eixo inválido são recusados', () => {
    const f = nova();
    peca(f, 'base').deformar = [{ tipo: 'grade', divisoes: ['3', '3', '3'], pontos: [['0', '0', '0']] }];
    expect(validarFamilia(f).some((x) => x.onde === 'peca:base.deformar[0].pontos' && x.codigo === 'faixa')).toBe(true);

    const g = nova();
    peca(g, 'base').deformar = [{ tipo: 'curvar', eixo: 'w' as 'x', angulo: '10' }];
    expect(validarFamilia(g).some((x) => x.onde === 'peca:base.deformar[0].eixo')).toBe(true);
  });

  it('a matriz libera i e n nas fórmulas; sem matriz, i continua restrito', () => {
    const com = nova();
    peca(com, 'base').matriz = criarMatrizPadrao('linear');
    peca(com, 'base').deformar = [{ tipo: 'torcer', eixo: 'z', angulo: 'i * 5' }];
    expect(validarFamilia(com).filter((x) => x.codigo === 'referencia')).toEqual([]);

    const sem = nova();
    peca(sem, 'base').deformar = [{ tipo: 'torcer', eixo: 'z', angulo: 'i * 5' }];
    expect(validarFamilia(sem).some((x) => x.codigo === 'referencia' && x.onde === 'peca:base.deformar[0].angulo')).toBe(true);
  });

  it('a matriz e o espelho são resolvidos antes das cópias: os campos deles não liberam i/n', () => {
    const f = nova();
    peca(f, 'base').matriz = { tipo: 'linear', quantidade: '3', passo: ['i * 10', '0', '0'] };
    expect(validarFamilia(f).some((x) => x.codigo === 'referencia' && x.onde === 'peca:base.matriz.passo[0]')).toBe(true);

    const g = nova();
    peca(g, 'prat').matriz = criarMatrizPadrao('linear');
    peca(g, 'prat').espelho = { eixo: 'x', posicao: 'i * 10' };
    expect(validarFamilia(g).some((x) => x.codigo === 'referencia' && x.onde === 'peca:prat.espelho.posicao')).toBe(true);
  });

  it('listarCamposDeExpressao inclui as fórmulas do deformador, da matriz e do espelho', () => {
    const f = nova();
    const p = peca(f, 'base');
    p.deformar = [{ tipo: 'inflar', distancia: 'D' }];
    p.matriz = { tipo: 'curva', quantidade: '4', pontos: [['0', '0', '0'], ['L', '0', '0']] };
    p.espelho = { eixo: 'x', posicao: 'L/2' };
    const campos = listarCamposDeExpressao(f).filter((c) => c.onde.startsWith('peca:base.')).map((c) => c.onde);
    expect(campos).toContain('peca:base.deformar[0].distancia');
    expect(campos).toContain('peca:base.matriz.quantidade');
    expect(campos).toContain('peca:base.matriz.pontos[1][0]');
    expect(campos).toContain('peca:base.espelho.posicao');
  });
});

describe('edição paramétrica das transformações', () => {
  it('acrescenta, edita e remove deformadores; com erro a família fica igual', () => {
    const f = nova();
    expect(adicionarDeformador(f, alvoPeca, 'curvar')).toBeNull();
    expect(peca(f, 'base').deformar).toHaveLength(1);
    expect(editarDeformador(f, alvoPeca, 0, { tipo: 'afunilar' })).toBeNull();
    expect(peca(f, 'base').deformar![0]).toEqual(criarDeformadorPadrao('afunilar'));
    expect(editarDeformador(f, alvoPeca, 0, { tipo: 'afunilar', escala: 'nao_existe + 1' })).not.toBeNull();
    expect(peca(f, 'base').deformar![0]).toEqual(criarDeformadorPadrao('afunilar'));
    expect(removerDeformador(f, alvoPeca, 0)).toBeNull();
    expect(peca(f, 'base').deformar).toBeUndefined();
  });

  it('define e remove a matriz; criar matriz apaga o repetir antigo', () => {
    const f = nova();
    peca(f, 'prat').repetir = '4';
    expect(adicionarMatriz(f, { tipo: 'peca', id: 'prat' }, 'circular')).toBeNull();
    expect(peca(f, 'prat').matriz?.tipo).toBe('circular');
    expect(peca(f, 'prat').repetir).toBeUndefined();
    expect(definirDeformadores(f, alvoPeca, [])).toBeNull();
  });

  it('liga o espelho vivo e reflete o delta do lado espelhado', () => {
    const f = nova();
    expect(ativarEspelho(f, alvoPeca, 'x')).toBeNull();
    expect(peca(f, 'base').espelho).toEqual({ eixo: 'x', posicao: 'L/2', vivo: true });
    expect(refletirDeltaEspelho({ eixo: 'x' }, [10, 20, 30])).toEqual([-10, 20, 30]);
    expect(refletirDeltaEspelho({ eixo: 'y' }, [10, 20, 30])).toEqual([10, -20, 30]);
    expect(refletirDeltaEspelho({ eixo: 'z' }, [10, 20, 30])).toEqual([10, 20, -30]);
  });

  it('ponto de controle da grade recebe o deslocamento em mm', () => {
    const f = nova();
    adicionarDeformador(f, alvoPeca, 'grade');
    expect(definirPontoGrade(f, alvoPeca, 0, 13, ['10', '-5', '0'])).toBeNull();
    const grade = peca(f, 'base').deformar![0]!;
    expect(grade.tipo).toBe('grade');
    if (grade.tipo === 'grade') expect(grade.pontos?.[13]).toEqual(['10', '-5', '0']);
    expect(definirPontoGrade(f, alvoPeca, 0, 99, ['0', '0', '0'])).not.toBeNull();
  });

  it('somar deslocamento mantém literal somável e envolve fórmula', () => {
    expect(somarDeslocamento('10', 5)).toBe('15');
    expect(somarDeslocamento('-2.5', 2.5)).toBe('0');
    expect(somarDeslocamento('', 7)).toBe('7');
    expect(somarDeslocamento('altura/2', 10)).toBe('(altura/2) + 10');
    expect(somarDeslocamento('altura/2', -10)).toBe('(altura/2) - 10');
  });

  it('vale também para corpos', () => {
    const f = nova();
    expect(adicionarCorpo(f, criarCorpoPadrao('extrusao', 'corpo1', { movel: true }))).toBeNull();
    expect(adicionarDeformador(f, { tipo: 'corpo', id: 'corpo1' }, 'torcer')).toBeNull();
    expect(adicionarMatriz(f, { tipo: 'corpo', id: 'corpo1' }, 'linear')).toBeNull();
    expect(ativarEspelho(f, { tipo: 'corpo', id: 'corpo1' }, 'y')).toBeNull();
    expect(editarCorpo(f, 'corpo1', { nome: 'Corpo' })).toBeNull();
    expect(f.corpos![0]!.deformar).toHaveLength(1);
    expect(f.corpos![0]!.matriz?.tipo).toBe('linear');
    expect(f.corpos![0]!.espelho?.eixo).toBe('y');
    // A matriz do corpo também libera i/n nas fórmulas do corpo e do deformador.
    f.corpos![0]!.deformar = [{ tipo: 'torcer', eixo: 'z', angulo: 'i * 5' }];
    expect(validarFamilia(f).some((p) => p.codigo === 'referencia' && p.onde.startsWith('corpos[corpo1]'))).toBe(false);
  });
});

describe('valor da transformação vira parâmetro', () => {
  it('ângulo do deformador vira parâmetro de ângulo e o campo passa a usar o id', () => {
    const f = nova();
    adicionarDeformador(f, alvoPeca, 'curvar');
    expect(promoverTransformacaoParaParametro(f, alvoPeca, { tipo: 'deformador', indice: 0, campo: 'angulo' }, 'inclinacaoEncosto', 'Inclinação do encosto')).toBeNull();
    const p = f.parametros.find((x) => x.id === 'inclinacaoEncosto')!;
    expect(p).toMatchObject({ tipo: 'angulo', escopo: 'tipo', padrao: 15, min: -360, max: 360, passo: 1 });
    expect(peca(f, 'base').deformar![0]).toMatchObject({ tipo: 'curvar', angulo: 'inclinacaoEncosto' });
    expect(validarFamilia(f)).toEqual([]);
  });

  it('quantidade da matriz vira inteiro; fórmula vira parâmetro derivado', () => {
    const f = nova();
    adicionarMatriz(f, alvoPeca, 'linear');
    expect(promoverTransformacaoParaParametro(f, alvoPeca, { tipo: 'matriz', campo: 'quantidade' }, 'nRipas', 'Número de ripas')).toBeNull();
    expect(f.parametros.find((x) => x.id === 'nRipas')).toMatchObject({ tipo: 'inteiro', padrao: 3, min: 1, max: 64 });
    expect(peca(f, 'base').matriz).toMatchObject({ tipo: 'linear', quantidade: 'nRipas' });

    const g = nova();
    adicionarDeformador(g, alvoPeca, 'inflar');
    expect(editarDeformador(g, alvoPeca, 0, { distancia: 'A/2' })).toBeNull();
    expect(promoverTransformacaoParaParametro(g, alvoPeca, { tipo: 'deformador', indice: 0, campo: 'distancia' }, 'pressao', 'Pressão da almofada')).toBeNull();
    expect(g.parametros.find((x) => x.id === 'pressao')).toMatchObject({ tipo: 'numero', padrao: 0, formula: 'A/2', grupo: 'Derivados' });
    expect(validarFamilia(g)).toEqual([]);
  });

  it('com id repetido nada muda; ler e escrever cobrem matriz e espelho', () => {
    const f = nova();
    adicionarDeformador(f, alvoPeca, 'torcer');
    const antes = structuredClone(peca(f, 'base'));
    const total = f.parametros.length;
    expect(promoverTransformacaoParaParametro(f, alvoPeca, { tipo: 'deformador', indice: 0, campo: 'angulo' }, 'L', 'Largura')).not.toBeNull();
    expect(f.parametros).toHaveLength(total);
    expect(peca(f, 'base')).toEqual(antes);

    adicionarMatriz(f, alvoPeca, 'circular');
    ativarEspelho(f, alvoPeca, 'x');
    expect(lerCampoTransformacao(peca(f, 'base'), { tipo: 'matriz', campo: 'angulo' })).toBe('360');
    expect(escreverCampoTransformacao(peca(f, 'base'), { tipo: 'matriz-centro', eixo: 1 }, 'P/2')).toBeNull();
    expect(peca(f, 'base').matriz).toMatchObject({ tipo: 'circular', centro: ['0', 'P/2', '0'] });
    expect(lerCampoTransformacao(peca(f, 'base'), { tipo: 'espelho', campo: 'posicao' })).toBe('L/2');
  });

  it('valor de uma grade também pode virar parâmetro (divisão inteira)', () => {
    const f = nova();
    adicionarDeformador(f, alvoPeca, 'grade');
    expect(promoverTransformacaoParaParametro(f, alvoPeca, { tipo: 'grade-divisao', indice: 0, eixo: 0 }, 'divisaoX', 'Divisões em X')).toBeNull();
    expect(f.parametros.find((x) => x.id === 'divisaoX')).toMatchObject({ tipo: 'inteiro', padrao: 3, min: 2, max: 8 });
    expect(validarFamilia(f)).toEqual([]);
  });
});

