import { describe, expect, it } from 'vitest';
import {
  CONFIG_PES_PADRAO,
  alterarEstruturaCaixaria,
  calcularPes,
  configDePes,
  criarFamiliaCaixaria,
  expressaoQuantidadePes,
  passosParaQuantidadeDePes,
  quantidadeDePes,
  tentar,
  validarFamilia,
} from './index.ts';

describe('quantidadeDePes (padrão: afastamento 50, passo 800 x 600, lado 40)', () => {
  it('conta 4 + 2 por estação em cada direção', () => {
    expect(quantidadeDePes(800, 560)).toBe(4);
    expect(quantidadeDePes(800, 600)).toBe(6);
    expect(quantidadeDePes(801, 560)).toBe(6);
    expect(quantidadeDePes(1600, 560)).toBe(6);
    expect(quantidadeDePes(1601, 560)).toBe(8);
    expect(quantidadeDePes(800, 599)).toBe(4);
    expect(quantidadeDePes(800, 1199)).toBe(6);
    expect(quantidadeDePes(800, 1200)).toBe(8);
    expect(quantidadeDePes(2500, 560)).toBe(10);
  });
});

describe('calcularPes', () => {
  it('800 x 560: só os 4 cantos', () => {
    expect(calcularPes(800, 560)).toEqual([
      { x: 50, y: 50 },
      { x: 710, y: 50 },
      { x: 50, y: 470 },
      { x: 710, y: 470 },
    ]);
  });

  it('800 x 600: cantos e uma estação em profundidade (y = 280)', () => {
    expect(calcularPes(800, 600)).toEqual([
      { x: 50, y: 50 },
      { x: 710, y: 50 },
      { x: 50, y: 510 },
      { x: 710, y: 510 },
      { x: 50, y: 280 },
      { x: 710, y: 280 },
    ]);
  });

  it('1600 x 560: cantos e uma estação em largura (x = 780), frente depois fundo', () => {
    expect(calcularPes(1600, 560)).toEqual([
      { x: 50, y: 50 },
      { x: 1510, y: 50 },
      { x: 50, y: 470 },
      { x: 1510, y: 470 },
      { x: 780, y: 50 },
      { x: 780, y: 470 },
    ]);
  });

  it('2500 x 560: três estações em largura (x = 640, 1230, 1820)', () => {
    expect(calcularPes(2500, 560)).toEqual([
      { x: 50, y: 50 },
      { x: 2410, y: 50 },
      { x: 50, y: 470 },
      { x: 2410, y: 470 },
      { x: 640, y: 50 },
      { x: 640, y: 470 },
      { x: 1230, y: 50 },
      { x: 1230, y: 470 },
      { x: 1820, y: 50 },
      { x: 1820, y: 470 },
    ]);
  });

  it('afastamento 100 e lado 40 em 800 x 560: cantos em x 100 e 660, y 100 e 420', () => {
    const cfg = configDePes({ tipo: 'pes', altura: 120, recuo: 0, pesAfastamento: 100 });
    expect(calcularPes(800, 560, cfg)).toEqual([
      { x: 100, y: 100 },
      { x: 660, y: 100 },
      { x: 100, y: 420 },
      { x: 660, y: 420 },
    ]);
  });
});

describe('configDePes', () => {
  it('rodape sem campos novos devolve o padrão', () => {
    expect(configDePes({ tipo: 'pes', altura: 120, recuo: 0 })).toEqual(CONFIG_PES_PADRAO);
  });

  it('pesLado 60 altera só o lado', () => {
    expect(configDePes({ tipo: 'pes', altura: 120, recuo: 0, pesLado: 60 })).toEqual({
      afastamento: 50,
      passoLargura: 800,
      passoProfundidade: 600,
      lado: 60,
    });
  });

  it('campo inválido (zero ou negativo) cai no padrão', () => {
    expect(configDePes({ tipo: 'pes', altura: 120, recuo: 0, pesLado: 0 }).lado).toBe(40);
  });
});

describe('expressaoQuantidadePes', () => {
  it('avaliada pelo avaliador da família dá a mesma contagem dos literais', () => {
    const expr = expressaoQuantidadePes();
    const valor = (L: number, P: number): unknown => {
      const r = tentar(expr, { L, P });
      return r.ok ? r.valor : r.erro.message;
    };
    expect(valor(800, 560)).toBe(4);
    expect(valor(800, 600)).toBe(6);
    expect(valor(1601, 560)).toBe(8);
    expect(valor(2500, 560)).toBe(10);
  });
});

describe('validação dos campos de pés em alterarEstruturaCaixaria', () => {
  it('aceita campos positivos e recusa afastamento zero com mensagem em português', () => {
    const f = criarFamiliaCaixaria();
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, pesLado: 50 } })).toBeNull();
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, pesAfastamento: 0 } })).toBe('afastamento dos pés inválido');
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, pesPassoLargura: Number.NaN } })).toBe('passo dos pés na largura inválido');
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, pesPassoProfundidade: -1 } })).toBe('passo dos pés na profundidade inválido');
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, pesLado: Number.POSITIVE_INFINITY } })).toBe('lado dos pés inválido');
  });
});

describe('compilação dos pés', () => {
  it('gera cx_pe_cantos, cx_pe_larg e cx_pe_prof; a ferragem usa a expressão literal da contagem', () => {
    const f = criarFamiliaCaixaria();
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, recuo: 0 } })).toBeNull();
    expect(f.pecas.filter((p) => p.id.startsWith('cx_pe_')).map((p) => p.id)).toEqual(['cx_pe_cantos', 'cx_pe_larg', 'cx_pe_prof']);
    expect(f.ferragens.find((g) => g.id === 'cx_fer_pes')?.quantidade).toBe('4 + 2 * (ceil(L / 800) - 1) + 2 * floor(P / 600)');
    expect(validarFamilia(f)).toEqual([]);
  });

  it('sem rodape de pés não há peça cx_pe_*', () => {
    const f = criarFamiliaCaixaria();
    expect(f.pecas.some((p) => p.id.startsWith('cx_pe_'))).toBe(false);
  });
});

describe('passosParaQuantidadeDePes: quantidade de pés vira passo', () => {
  it('dá exatamente a quantidade pedida em módulos usuais', () => {
    const medidas: Array<[number, number]> = [[600, 560], [800, 600], [1200, 600], [1200, 350], [2000, 600], [400, 300], [1800, 900]];
    for (const [L, P] of medidas) {
      for (const q of [4, 6, 8, 10, 12]) {
        const passos = passosParaQuantidadeDePes(L, P, q);
        if (passos === null) continue;
        expect(quantidadeDePes(L, P, { ...CONFIG_PES_PADRAO, ...passos }), `${L}x${P} q=${q}`).toBe(q);
      }
    }
  });

  it('balcão 1200 × 600 com 6 pés (o padrão dava 8) e 4 pés em 800 × 600', () => {
    expect(quantidadeDePes(1200, 600)).toBe(8);
    const seis = passosParaQuantidadeDePes(1200, 600, 6)!;
    expect(quantidadeDePes(1200, 600, { ...CONFIG_PES_PADRAO, ...seis })).toBe(6);
    const quatro = passosParaQuantidadeDePes(800, 600, 4)!;
    expect(quantidadeDePes(800, 600, { ...CONFIG_PES_PADRAO, ...quatro })).toBe(4);
  });

  it('o lado maior ganha as estações extras', () => {
    const p = passosParaQuantidadeDePes(2400, 400, 8)!;
    expect(Math.ceil(2400 / p.passoLargura) - 1).toBe(2);
    expect(Math.floor(400 / p.passoProfundidade)).toBe(0);
  });

  it('recusa quantidade ímpar, menor que 4 ou maior que 32', () => {
    expect(passosParaQuantidadeDePes(800, 600, 5)).toBeNull();
    expect(passosParaQuantidadeDePes(800, 600, 2)).toBeNull();
    expect(passosParaQuantidadeDePes(800, 600, 34)).toBeNull();
  });
});
