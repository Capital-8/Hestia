import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, encontrarVao } from './caixaria.ts';
import { cotaDoChao, espacoDeChao, esvaziarNicho, prateleirasDeNPartes } from './caixariaNicho.ts';
import { portasNoVao } from './caixariaPortasN.ts';
import { validarFamilia } from './validar.ts';

describe('nicho = espaço vazio', () => {
  it('esvaziar um espaço com portas tira a frente e deixa o vão aberto, como um nicho', () => {
    const f = criarFamiliaCaixaria({ L: 1000, A: 800, P: 500 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const topo = f.caixaria!.raiz.filhos![1]!;
    expect(portasNoVao(f, topo.id, 2)).toBeNull();
    expect(f.pecas.filter((p) => p.papel === 'porta')).toHaveLength(2);
    expect(esvaziarNicho(f, topo.id)).toBeNull();
    expect(encontrarVao(f.caixaria!.raiz, topo.id)!.vao.preenchimento).toBeUndefined();
    expect(f.pecas.filter((p) => p.papel === 'porta')).toHaveLength(0);
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
  });

  it('esvaziar um espaço já vazio não faz nada; vão inexistente é recusado; sem caixaria é recusado', () => {
    const f = criarFamiliaCaixaria({ L: 1000, A: 800, P: 500 });
    expect(esvaziarNicho(f, 'raiz')).toBeNull();
    expect(esvaziarNicho(f, 'v999')).toBe('vão “v999” não existe');
    const semCaixaria = criarFamiliaCaixaria({ L: 1000, A: 800, P: 500 });
    delete semCaixaria.caixaria;
    expect(esvaziarNicho(semCaixaria, 'raiz')).toBe('família sem árvore de caixaria');
  });
});

describe('cota do chão ↔ espaço abaixo', () => {
  it('a cota do chão soma a altura do início do vão (face interna da base) ao espaço medido dele', () => {
    expect(cotaDoChao(398, 18)).toBe(416);
    expect(cotaDoChao(0, 100)).toBe(100);
  });

  it('a conta inversa devolve o espaço e os dois sentidos são idempotentes', () => {
    expect(espacoDeChao(416, 18)).toBe(398);
    expect(espacoDeChao(cotaDoChao(347.25, 18), 18)).toBe(347.3);
    expect(espacoDeChao(10, 100)).toBe(-90);
  });
});

describe('N partes', () => {
  it('N partes geram N − 1 prateleiras; uma parte não gera nenhuma', () => {
    expect(prateleirasDeNPartes(2)).toBe(1);
    expect(prateleirasDeNPartes(5)).toBe(4);
    expect(prateleirasDeNPartes(6)).toBe(5);
    expect(prateleirasDeNPartes(1)).toBe(0);
    expect(prateleirasDeNPartes(0)).toBe(0);
  });
});
