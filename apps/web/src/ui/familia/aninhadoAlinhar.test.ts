import { FAMILIA_ARMARIO, adicionarAninhado, type Familia } from '@hestia/model';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { editor } from '../../editor/controller.ts';
import { alinharAninhadosSelecionados, distribuirAninhadosSelecionados } from './aninhadoAlinhar.ts';
import { carregarNoProjeto } from './carregarNoProjeto.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Valores literais calculados à mão. Filha `filha_caixa`: uma peça de 200 x 100 x 100 mm na origem local (0,0,0), ou
 * seja, caixa x 0..200, y 0..100, z 0..100. Aninhados (origem em mm):
 *   a ['0','0','0']      -> caixa x 0..200,   y 0..100,  z 0..100
 *   b ['300','10','0']   -> caixa x 300..500, y 10..110, z 0..100
 *   c ['700','0','50']   -> caixa x 700..900, y 0..100,  z 50..150
 * Parâmetros do armário (tipo padrão A80): L = 800 e esp = 18 (corpo MDF 18), logo L - esp = 782.
 */

const estado = () => useFamilia.getState();

/** Filha de uma peça só: caixa 200 x 100 x 100 mm na origem local. */
const filha = (): Familia => {
  const f = structuredClone(FAMILIA_ARMARIO);
  f.id = 'filha_caixa';
  f.nome = 'Caixa 200 x 100 x 100';
  f.pecas = [{ id: 'p', nome: 'Caixa', papel: 'generica', eixo: 'z', origem: ['0', '0', '0'], tamanho: ['200', '100'], espessura: '100' }];
  f.aninhados = [];
  f.ferragens = [];
  delete f.caixaria;
  delete f.conectores;
  delete f.escolhas;
  f.tipos = [{ id: 't', nome: 'Padrão', valores: {} }];
  f.tipoPadrao = 't';
  return f;
};

type Origem = [string, string, string];

/** Armário com aninhados `a`, `b`, `c` (todos da filha) nas origens dadas. */
const comTres = (origens: Record<'a' | 'b' | 'c', Origem> = {
  a: ['0', '0', '0'],
  b: ['300', '10', '0'],
  c: ['700', '0', '50'],
}): Familia => {
  const f = structuredClone(FAMILIA_ARMARIO);
  for (const id of ['a', 'b', 'c'] as const) {
    expect(adicionarAninhado(f, { id, nome: id.toUpperCase(), familiaId: 'filha_caixa', valores: {}, origem: origens[id] })).toBeNull();
  }
  return f;
};

const origemDe = (id: string): readonly string[] | undefined =>
  estado().familia().aninhados.find((x) => x.id === id)?.origem;

const origens = (): Record<string, readonly string[] | undefined> => ({
  a: origemDe('a'),
  b: origemDe('b'),
  c: origemDe('c'),
});

const ORIGENS_INICIAIS = {
  a: ['0', '0', '0'],
  b: ['300', '10', '0'],
  c: ['700', '0', '50'],
};

beforeAll(() => {
  expect(carregarNoProjeto(editor.store, filha()).ok).toBe(true);
});

beforeEach(() => {
  estado().novaFamilia(comTres());
  estado().ocultar();
});

describe('alinhar aninhados selecionados', () => {
  it('1. esquerda (conjunto): alvo x = 0', () => {
    expect(alinharAninhadosSelecionados(['a', 'b', 'c'], 'esquerda')).toBeNull();
    expect(origens()).toEqual({
      a: ['0', '0', '0'],
      b: ['0', '10', '0'],
      c: ['0', '0', '50'],
    });
  });

  it('2. direita (conjunto): alvo x = 900', () => {
    expect(alinharAninhadosSelecionados(['a', 'b', 'c'], 'direita')).toBeNull();
    expect(origens()).toEqual({
      a: ['700', '0', '0'],
      b: ['700', '10', '0'],
      c: ['700', '0', '50'],
    });
  });

  it('3. frente (y mínimo): alvo y = 0; só b se move', () => {
    expect(alinharAninhadosSelecionados(['a', 'b', 'c'], 'frente')).toBeNull();
    expect(origens()).toEqual({
      a: ['0', '0', '0'],
      b: ['300', '0', '0'],
      c: ['700', '0', '50'],
    });
  });

  it('4. topo (z máximo): alvo z = 150; a e b sobem 50 mm, c fica', () => {
    expect(alinharAninhadosSelecionados(['a', 'b', 'c'], 'topo')).toBeNull();
    expect(origens()).toEqual({
      a: ['0', '0', '50'],
      b: ['300', '10', '50'],
      c: ['700', '0', '50'],
    });
  });

  it('6. um único desfazer desfaz o alinhamento inteiro', () => {
    alinharAninhadosSelecionados(['a', 'b', 'c'], 'esquerda');
    expect(estado().historico.rotuloDesfazer).toBe('Alinhar módulos');
    estado().desfazer();
    expect(origens()).toEqual(ORIGENS_INICIAIS);
    expect(estado().historico.podeDesfazer).toBe(false);
  });

  it('8. idempotência: alinhar de novo, sem mudança, não cria passo de desfazer', () => {
    expect(alinharAninhadosSelecionados(['a', 'b', 'c'], 'esquerda')).toBeNull();
    expect(alinharAninhadosSelecionados(['a', 'b', 'c'], 'esquerda')).toBeNull();
    estado().desfazer();
    expect(origens()).toEqual(ORIGENS_INICIAIS);
    expect(estado().historico.podeDesfazer).toBe(false);
  });

  it('referência primeiro: o alvo é a caixa do primeiro da lista (b, x = 300)', () => {
    expect(alinharAninhadosSelecionados(['b', 'a', 'c'], 'esquerda', 'primeiro')).toBeNull();
    expect(origens()).toEqual({
      a: ['300', '0', '0'],
      b: ['300', '10', '0'],
      c: ['300', '0', '50'],
    });
  });

  it('9. origem com parâmetro: a (L - esp = 782) vai a x = 797 e vira "(L - esp) + 15"', () => {
    estado().novaFamilia(comTres({
      a: ['L - esp', '0', '0'],
      b: ['797', '0', '0'],
      c: ['900', '0', '0'],
    }));
    expect(alinharAninhadosSelecionados(['b', 'a'], 'esquerda', 'primeiro')).toBeNull();
    expect(origemDe('a')?.[0]).toBe('(L - esp) + 15');
    expect(origemDe('b')).toEqual(['797', '0', '0']);
  });
});

describe('distribuir aninhados selecionados', () => {
  it('5. espaços iguais em X: b passa a x 350 (gap 150); a e c ficam', () => {
    expect(distribuirAninhadosSelecionados(['a', 'b', 'c'], 'x', 'espacos_iguais')).toBeNull();
    expect(origens()).toEqual({
      a: ['0', '0', '0'],
      b: ['350', '10', '0'],
      c: ['700', '0', '50'],
    });
  });

  it('gap fixo de 50 mm em X: b encosta a 50 mm de a (x 250)', () => {
    expect(distribuirAninhadosSelecionados(['a', 'b'], 'x', 'gap_fixo', 50)).toBeNull();
    expect(origemDe('b')).toEqual(['250', '10', '0']);
    expect(origemDe('c')).toEqual(['700', '0', '50']);
  });
});

describe('recusas (nada muda)', () => {
  it('7. menos de dois módulos ao alinhar', () => {
    expect(alinharAninhadosSelecionados(['a'], 'esquerda')).toBe('selecione dois ou mais módulos');
    expect(alinharAninhadosSelecionados([], 'esquerda')).toBe('selecione dois ou mais módulos');
    expect(origens()).toEqual(ORIGENS_INICIAIS);
    expect(estado().historico.podeDesfazer).toBe(false);
  });

  it('7. distribuir espaços iguais com dois módulos', () => {
    expect(distribuirAninhadosSelecionados(['a', 'b'], 'x', 'espacos_iguais')).toBe('selecione três ou mais módulos');
    expect(origens()).toEqual(ORIGENS_INICIAIS);
    expect(estado().historico.podeDesfazer).toBe(false);
  });

  it('id sem peças resolvidas (aninhado com quando falso) recusa com o motivo', () => {
    const f = comTres();
    const a = f.aninhados.find((x) => x.id === 'a');
    if (a === undefined) throw new Error('aninhado a ausente');
    a.quando = '0';
    estado().novaFamilia(f);
    expect(alinharAninhadosSelecionados(['a', 'b'], 'esquerda')).toBe('módulo "a" não tem peças resolvidas');
    expect(origens()).toEqual(ORIGENS_INICIAIS);
    expect(estado().historico.podeDesfazer).toBe(false);
  });
});
