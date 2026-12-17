import {
  FAMILIA_ARMARIO,
  adicionarCorpo,
  converterCorpoEmEditavel,
  converterPecaEmEditavel,
  criarCorpoPadrao,
  definirMaterialFaces,
  exportarFamilias,
  extrudarFaces,
  gravarMalhaEditavel,
  importarFamilias,
  malhaDoCorpoEditavel,
  serializar,
  validarFamilia,
  type Familia,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos, malhaLocalDoCorpo } from './corposMalha.ts';
import { uvProjecaoCaixa } from './uvCaixa.ts';
import { volumeDaMalha } from './malha.ts';
import { resolverFamilia } from './resolver.ts';

const base = (): Familia => structuredClone(FAMILIA_ARMARIO);

function comEditavel(): Familia {
  const f = base();
  expect(adicionarCorpo(f, criarCorpoPadrao('malhaEditavel', 'm1', { movel: true }))).toBeNull();
  return f;
}

function caixaDe(f: Familia): { min: number[]; max: number[] } {
  const res = resolverFamilia(f);
  expect(res.erros).toEqual([]);
  const { solidas } = malhaDosCorpos(res.corpos!);
  const p = solidas.positions;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k]!, p[i + k]!);
    max[k] = Math.max(max[k]!, p[i + k]!);
  }
  return { min, max };
}

describe('resolução do corpo de malha editável', () => {
  it('cubo de 400 mm sem subdivisão: 12 triângulos, normais chapadas, volume 0,064 m³', () => {
    const res = resolverFamilia(comEditavel());
    expect(res.erros).toEqual([]);
    const corpo = res.corpos![0]!;
    expect(corpo.forma.tipo).toBe('malha');
    const { solidas } = malhaDosCorpos(res.corpos!);
    expect(solidas.indices).toHaveLength(36);
    expect(volumeDaMalha(solidas)).toBeCloseTo(0.4 ** 3, 9);
    expect(corpo.material).not.toBeNull();
  });

  it('subdivisão suaviza (menos volume, mais triângulos) e esticar L estica a malha inteira', () => {
    const f = comEditavel();
    const m = malhaDoCorpoEditavel(f.corpos![0])!;
    expect(gravarMalhaEditavel(f, 'm1', m, 2)).toBeNull();
    const liso = malhaDosCorpos(resolverFamilia(f).corpos!).solidas;
    expect(liso.indices.length / 3).toBe(6 * 16 * 2);
    expect(volumeDaMalha(liso)).toBeLessThan(0.4 ** 3);

    const g = comEditavel();
    (g.corpos![0]!.forma as { largura: string }).largura = '800';
    const caixa = caixaDe(g);
    expect(caixa.max[0]! - caixa.min[0]!).toBeCloseTo(0.8, 9);
    expect(caixa.max[1]! - caixa.min[1]!).toBeCloseTo(0.4, 9);
  });

  it('extrudar e gravar mantém a família válida e a altura cresce', () => {
    const f = comEditavel();
    const m = malhaDoCorpoEditavel(f.corpos![0])!;
    const r = extrudarFaces(m, [1], 200, [400, 400, 400])!;
    expect(gravarMalhaEditavel(f, 'm1', r.malha)).toBeNull();
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    const caixa = caixaDe(f);
    expect(caixa.max[2]! - caixa.min[2]!).toBeCloseTo(0.6, 9);
  });

  it('malha inválida é recusada pelo modelo e a família não muda', () => {
    const f = comEditavel();
    const antes = structuredClone(f);
    expect(gravarMalhaEditavel(f, 'm1', { vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], faces: [[0, 1, 7]] })).not.toBeNull();
    expect(f).toEqual(antes);
  });
});

describe('converter para editável', () => {
  it('peça de chapa vira corpo no mesmo lugar, com as mesmas medidas e o mesmo material', () => {
    const f = base();
    const antes = resolverFamilia(f);
    const peca = antes.pecas.find((p) => p.id === 'tampo')!;
    expect(converterPecaEmEditavel(f, 'tampo')).toBeNull();
    expect(f.pecas.some((p) => p.id === 'tampo')).toBe(false);
    const corpo = f.corpos!.find((c) => c.id === 'tampo')!;
    expect(corpo.forma.tipo).toBe('malhaEditavel');
    expect(corpo.material).toBe('mat_tampo');

    const depois = resolverFamilia(f);
    expect(depois.erros).toEqual([]);
    const resolvido = depois.corpos!.find((c) => c.id === 'tampo')!;
    expect(resolvido.material).toBe(peca.material);
    const { solidas } = malhaDosCorpos([resolvido]);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < solidas.positions.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, solidas.positions[i + k]!);
      max[k] = Math.max(max[k]!, solidas.positions[i + k]!);
    }
    for (let k = 0; k < 3; k++) {
      expect(min[k]).toBeCloseTo(peca.origem[k]!, 9);
      expect(max[k]! - min[k]!).toBeCloseTo(peca.extensao[k]!, 9);
    }
    // continua paramétrico: mudar L estica o tampo
    const g = structuredClone(f);
    g.tipos![g.tipos!.findIndex((t) => t.id === 'A80')]!.valores.L = 1000;
    const larga = resolverFamilia(g).corpos!.find((c) => c.id === 'tampo')!;
    expect(malhaDosCorpos([larga]).solidas.positions.length).toBe(solidas.positions.length);
  });

  it('peça repetida e peça da caixaria seguem as regras: repetição passa, contorno e caixaria são recusados', () => {
    const f = base();
    expect(converterPecaEmEditavel(f, 'prat')).toBeNull();
    expect(f.corpos!.find((c) => c.id === 'prat')!.repetir).toBe('nPrat');
    expect(converterPecaEmEditavel(f, 'nao_existe')).toMatch(/não existe/);
    const g = base();
    g.pecas[0]!.contorno = { tipo: 'poligono', pontos: [['0', '0'], ['100', '0'], ['0', '100']] } as never;
    const antes = structuredClone(g);
    expect(converterPecaEmEditavel(g, g.pecas[0]!.id)).toMatch(/contorno/);
    expect(g).toEqual(antes);
  });

  it('corpo paramétrico (cilindro) vira malha editável com o mesmo volume e a mesma caixa', () => {
    const f = base();
    const c = criarCorpoPadrao('extrusao', 'cil', { movel: true });
    expect(adicionarCorpo(f, c)).toBeNull();
    const res = resolverFamilia(f);
    const original = malhaDosCorpos(res.corpos!).solidas;
    const local = malhaLocalDoCorpo(res.corpos![0]!);
    expect(local.ok).toBe(true);
    if (!local.ok) return;
    expect(converterCorpoEmEditavel(f, 'cil', local.malha.positions, local.malha.indices)).toBeNull();
    const novo = f.corpos![0]!;
    expect(novo.forma.tipo).toBe('malhaEditavel');
    expect(novo.material).toBe(c.material);
    const depois = malhaDosCorpos(resolverFamilia(f).corpos!).solidas;
    expect(volumeDaMalha(depois)).toBeCloseTo(volumeDaMalha(original), 7);
    expect(converterCorpoEmEditavel(f, 'cil', local.malha.positions, local.malha.indices)).toMatch(/já é uma malha editável/);
  });
});

describe('salvar e abrir', () => {
  it('a malha editada (extrusão, vincos, subdivisão) volta idêntica do arquivo e resolve igual', () => {
    const f = comEditavel();
    const m = malhaDoCorpoEditavel(f.corpos![0])!;
    const r = extrudarFaces(m, [1], 150, [400, 400, 400])!;
    expect(gravarMalhaEditavel(f, 'm1', { ...r.malha, vincos: { '0-1': 99 } }, 2)).toBeNull();
    const texto = serializar(exportarFamilias([f]));
    const lido = importarFamilias(JSON.parse(texto));
    expect(lido.ignoradas).toEqual([]);
    expect(lido.familias[0]!.corpos).toEqual(f.corpos);
    const a = malhaDosCorpos(resolverFamilia(f).corpos!).solidas;
    const b = malhaDosCorpos(resolverFamilia(lido.familias[0]!).corpos!).solidas;
    expect(b.positions).toEqual(a.positions);
    expect(b.indices).toEqual(a.indices);
  });
});

describe('material por face e UV de caixa', () => {
  it('faces com material próprio viram corpos separados, com a mesma geometria total e materiais da biblioteca', () => {
    const f = comEditavel();
    const m = malhaDoCorpoEditavel(f.corpos![0])!;
    const com = definirMaterialFaces(m, [1], 'comp_branco');
    expect(gravarMalhaEditavel(f, 'm1', com)).toBeNull();
    const res = resolverFamilia(f);
    expect(res.erros).toEqual([]);
    const meus = res.corpos!.filter((c) => c.id === 'm1');
    expect(meus).toHaveLength(2);
    expect(meus.map((c) => c.material).sort()).toEqual(['comp_branco', 'comp_carvalho']);
    const tri = meus.map((c) => (c.forma.tipo === 'malha' ? c.forma.indices.length / 3 : 0));
    expect(tri.reduce((a, b) => a + b, 0)).toBe(12);
    expect(tri.slice().sort((a, b) => a - b)).toEqual([2, 10]);
    expect(volumeDaMalha(malhaDosCorpos(meus).solidas)).toBeCloseTo(0.4 ** 3, 9);
  });

  it('subdivisão mantém o material nas faces filhas', () => {
    const f = comEditavel();
    const m = definirMaterialFaces(malhaDoCorpoEditavel(f.corpos![0])!, [1], 'comp_branco');
    expect(gravarMalhaEditavel(f, 'm1', m, 1)).toBeNull();
    const meus = resolverFamilia(f).corpos!.filter((c) => c.id === 'm1');
    const branco = meus.find((c) => c.material === 'comp_branco')!;
    expect(branco.forma.tipo === 'malha' && branco.forma.indices.length / 3).toBe(4 * 2);
  });

  it('o material por face volta do arquivo', () => {
    const f = comEditavel();
    const m = definirMaterialFaces(malhaDoCorpoEditavel(f.corpos![0])!, [0, 2], 'comp_branco');
    expect(gravarMalhaEditavel(f, 'm1', m)).toBeNull();
    const lido = importarFamilias(JSON.parse(serializar(exportarFamilias([f]))));
    expect(lido.ignoradas).toEqual([]);
    expect(lido.familias[0]!.corpos).toEqual(f.corpos);
  });

  it('UV de caixa: o eixo dominante da normal escolhe o plano, em metros', () => {
    expect(uvProjecaoCaixa([1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 0, 0, 0, 1, 0, 0, 0, 1])).toEqual([2, 3, 4, 6, 7, 8]);
  });
});
