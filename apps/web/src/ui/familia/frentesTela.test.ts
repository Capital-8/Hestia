import { describe, expect, it } from 'vitest';
import type { FrenteModulo } from '@hestia/model';
import {
  erroValorLinha,
  frenteDoTipo,
  frentePorta,
  medidasParaGrade,
  novoIdLinha,
  opcoesDoTipo,
  rotuloDaArea,
  textoCelulasSemFrente,
  unidadesDaTela,
  valorDaFolha,
  valorDeFolhas,
} from './frentesTela.ts';

describe('frentesTela: literais', () => {
  it('rotuloDaArea numera por coluna e linha a partir de 1', () => {
    expect(rotuloDaArea({ id: 'a', c0: 0, c1: 0, r0: 1, r1: 1 }, 2, 2)).toBe('Coluna 1, linha 2');
  });

  it('valorDeFolhas do correr, do 2 e do 1', () => {
    expect(valorDeFolhas('correr')).toEqual({ correr: true, folhas: 2 });
    expect(valorDeFolhas('2')).toEqual({ folhas: 2, correr: false });
    expect(valorDeFolhas('1')).toEqual({ folhas: 1, correr: false });
  });

  it('opcoesDoTipo: porta tem Correr; nenhuma não tem opções', () => {
    expect(opcoesDoTipo('porta')).toContain('Correr');
    expect(opcoesDoTipo('nenhuma')).toEqual([]);
  });
});

describe('frentesTela: outras funções', () => {
  it('rotuloDaArea fala de colunas e linhas inteiras e de áreas mescladas', () => {
    expect(rotuloDaArea({ id: 'a', c0: 0, c1: 1, r0: 0, r1: 0 }, 2, 3)).toBe('Todas as colunas, linha 1');
    expect(rotuloDaArea({ id: 'a', c0: 0, c1: 0, r0: 0, r1: 2 }, 2, 3)).toBe('Coluna 1, todas as linhas');
    expect(rotuloDaArea({ id: 'a', c0: 1, c1: 2, r0: 1, r1: 2 }, 3, 3)).toBe('Colunas 2 a 3, linhas 2 a 3');
  });

  it('valorDeFolhas aceita o rótulo sem diferenciar maiúsculas', () => {
    expect(valorDeFolhas('Correr')).toEqual({ correr: true, folhas: 2 });
  });

  it('frenteDoTipo põe os campos padrão do tipo', () => {
    const area = { id: 'area-c0-r0', c0: 0, c1: 0, r0: 0, r1: 0 };
    expect(frenteDoTipo(area, 'porta')).toEqual({ id: 'area-c0-r0', area, tipo: 'porta', folhas: 1 });
    expect(frenteDoTipo(area, 'gavetas')).toEqual({ id: 'area-c0-r0', area, tipo: 'gavetas', quantidade: 3 });
    expect(frenteDoTipo(area, 'nenhuma')).toEqual({ id: 'area-c0-r0', area, tipo: 'nenhuma' });
  });

  it('frentePorta: correr sem lado, folha única com lado padrão, giro duplo sem lado', () => {
    const area = { id: 'a', c0: 0, c1: 0, r0: 0, r1: 0 };
    expect(frentePorta(area, 3, true, 'direita')).toEqual({ id: 'a', area, tipo: 'porta', folhas: 3, correr: true });
    expect(frentePorta(area, 1, false, undefined)).toEqual({ id: 'a', area, tipo: 'porta', folhas: 1, abre: 'esquerda' });
    expect(frentePorta(area, 1, false, 'direita')).toEqual({ id: 'a', area, tipo: 'porta', folhas: 1, abre: 'direita' });
    expect(frentePorta(area, 2, false, 'direita')).toEqual({ id: 'a', area, tipo: 'porta', folhas: 2 });
  });

  it('novoIdLinha pega o primeiro número livre do eixo', () => {
    expect(novoIdLinha('x', [])).toBe('linha-x1');
    expect(novoIdLinha('x', ['linha-x1', 'linha-z1'])).toBe('linha-x2');
    expect(novoIdLinha('z', ['linha-x1'])).toBe('linha-z1');
  });

  it('erroValorLinha recusa zero, negativo, vazio e medida fora da caixa', () => {
    expect(erroValorLinha(1800, 2400)).toBeNull();
    expect(erroValorLinha(0, 2400)).toBe('a linha precisa estar acima de 0 mm');
    expect(erroValorLinha(2400, 2400)).toBe('a linha precisa ficar dentro da caixa (menos de 2400 mm)');
    expect(erroValorLinha(Number.NaN, 2400)).toBe('informe a medida em mm');
  });

  it('textoCelulasSemFrente: nada, uma e várias', () => {
    expect(textoCelulasSemFrente(0)).toBeNull();
    expect(textoCelulasSemFrente(1)).toBe('1 célula sem frente (fica aberta)');
    expect(textoCelulasSemFrente(3)).toBe('3 células sem frente (ficam abertas)');
  });

  it('medidasParaGrade: ambiente, depois padrão do parâmetro, depois padrão fixo', () => {
    const parametros = [{ id: 'L', padrao: 2400 }, { id: 'A', padrao: 'texto' }];
    expect(medidasParaGrade({ L: 1800 }, parametros)).toEqual({ L: 1800, A: 720, P: 560, esp: 18 });
    expect(medidasParaGrade({}, parametros)).toEqual({ L: 2400, A: 720, P: 560, esp: 18 });
    expect(medidasParaGrade({ 'corpo.esp': 16 }, [])).toEqual({ L: 800, A: 720, P: 560, esp: 16 });
  });

  it('unidadesDaTela junta frentes com as células sem frente, por linha e coluna', () => {
    const frente: FrenteModulo = { id: 'a-1', area: { id: 'a-1', c0: 0, c1: 1, r0: 0, r1: 0 }, tipo: 'porta' };
    const unidades = unidadesDaTela(2, 2, [frente]);
    expect(unidades.map((u) => u.area.id)).toEqual(['a-1', 'area-c0-r1', 'area-c1-r1']);
    expect(unidades[0]?.frente).toBe(frente);
    expect(unidades[1]?.frente).toBeUndefined();
  });
});

describe('frentesTela: folga entre frentes', () => {
  it('valorDaFolha: sem registro vale 2; com registro, o próprio valor', () => {
    expect(valorDaFolha(undefined)).toBe(2);
    expect(valorDaFolha(4)).toBe(4);
  });
});
