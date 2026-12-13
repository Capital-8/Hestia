import { CATALOGO_PADRAO, type Catalogo } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { fitasPorMaterial, listaDePecas, type LinhaLista } from './listaPecas.ts';
import type { PecaResolvida } from './pecas.ts';
import { medidaDeCorteDaLinha, pecasParaCorte } from './planoCorte.ts';
import { planoDeChapas } from './planoChapas.ts';

/** Peça de chapa em metros, eixo z, 500 × 400 × 18 mm, com a fita pedida. */
const peca = (fita: PecaResolvida['fita']): PecaResolvida => ({
  id: 'p', nome: 'Prateleira', indice: 1, papel: 'prateleira', eixo: 'z', vazio: false,
  origem: [0, 0, 0], tamanho: [0.5, 0.4], espessura: 0.018, extensao: [0.5, 0.4, 0.018],
  contorno: null, material: 'mdf18', fita, veio: null, grupo: null, chapa: 'mdf18', usinagens: [], deAninhado: null,
});

const linha = (extra: Partial<LinhaLista> = {}): LinhaLista => ({
  nome: 'Lateral', nomes: ['Lateral'], papel: 'lateral', quantidade: 1,
  comprimento: 800, largura: 560, espessura: 18, chapa: 'mdf18', material: null, veio: null,
  fita: { c1: null, c2: null, l1: null, l2: null }, furos: 0, rasgos: 0, recortes: 0, area: 0.448, ids: ['l'],
  ...extra,
});

describe('fita de borda na lista de peças (0.2.9)', () => {
  it('a linha guarda os lados da própria peça, sem a rotação da lista', () => {
    const l = listaDePecas([peca({ n: 'fita_pvc_1', s: 'fita_pvc_2', l: 'fita_pvc_1', o: 'fita_pvc_2' })])[0]!;
    expect(l.fitaLados).toEqual({ n: 'fita_pvc_1', s: 'fita_pvc_2', l: 'fita_pvc_1', o: 'fita_pvc_2' });
    // 500 ≥ 400: c1 = s, c2 = n; l1 = o, l2 = l.
    expect(l.fita).toEqual({ c1: 'fita_pvc_2', c2: 'fita_pvc_1', l1: 'fita_pvc_2', l2: 'fita_pvc_1' });
  });

  it('sem fita, os quatro lados ficam nulos (nunca undefined)', () => {
    expect(listaDePecas([peca(null)])[0]!.fitaLados).toEqual({ n: null, s: null, l: null, o: null });
  });

  it('metros de fita por material somam fitas diferentes do mesmo material', () => {
    const catalogo: Catalogo = {
      ...CATALOGO_PADRAO,
      fitas: [
        { id: 'fita_a', nome: 'Fita A', material: 'PVC', espessura: 0.45, altura: 22 },
        { id: 'fita_b', nome: 'Fita B', material: 'PVC', espessura: 1, altura: 22 },
        { id: 'fita_c', nome: 'Fita C', material: 'ABS', espessura: 2, altura: 35 },
      ],
    };
    const grupos = fitasPorMaterial([
      { fita: 'fita_a', metros: 3.5 },
      { fita: 'fita_b', metros: 2 },
      { fita: 'fita_c', metros: 4 },
    ], catalogo);
    expect(grupos).toEqual([
      { material: 'ABS', metros: 4, fitas: ['Fita C'] },
      { material: 'PVC', metros: 5.5, fitas: ['Fita A', 'Fita B'] },
    ]);
  });

  it('fita fora do catálogo cai no próprio id, sem quebrar', () => {
    expect(fitasPorMaterial([{ fita: 'sem_catalogo', metros: 1 }], CATALOGO_PADRAO)).toEqual([
      { material: 'sem_catalogo', metros: 1, fitas: ['sem_catalogo'] },
    ]);
  });
});

describe('medida de corte descontando a fita (0.2.9)', () => {
  it('desconta a espessura dos dois lados opostos e não deixa medida negativa', () => {
    const medida = medidaDeCorteDaLinha(
      linha({ fita: { c1: 'fita_pvc_1', c2: 'fita_pvc_045', l1: 'fita_pvc_2', l2: 'fita_pvc_2' } }),
      { fita_pvc_1: 1, fita_pvc_045: 0.45, fita_pvc_2: 2 },
    );
    expect(medida.comprimento).toBeCloseTo(800 - 1 - 0.45, 9);
    expect(medida.largura).toBeCloseTo(560 - 2 - 2, 9);
    expect(medidaDeCorteDaLinha(linha({ comprimento: 1, largura: 1, fita: { c1: 'f', c2: 'f', l1: 'f', l2: 'f' } }), { f: 2 }))
      .toEqual({ comprimento: 0, largura: 0 });
  });

  it('sem fita ou sem espessura no catálogo, a medida final é a de corte', () => {
    expect(medidaDeCorteDaLinha(linha())).toEqual({ comprimento: 800, largura: 560 });
    expect(medidaDeCorteDaLinha(linha({ fita: { c1: 'x', c2: null, l1: null, l2: null } }), {}))
      .toEqual({ comprimento: 800, largura: 560 });
  });

  it('pecasParaCorte usa a medida reduzida em todas as unidades', () => {
    const pecas = pecasParaCorte([linha({ quantidade: 2, fita: { c1: 'fita_pvc_1', c2: 'fita_pvc_1', l1: null, l2: null } })], { fita_pvc_1: 1 });
    expect(pecas).toHaveLength(2);
    expect(pecas.map((p) => [p.id, p.comprimento, p.largura])).toEqual([
      ['Lateral #1', 798, 560],
      ['Lateral #2', 798, 560],
    ]);
  });

  it('o plano de chapa usa a medida de corte: 1000,5 mm final com 1 mm em cada ponta cabe numa chapa de 1000 mm', () => {
    const catalogo: Catalogo = {
      ...CATALOGO_PADRAO,
      chapas: [{ id: 'mdf18', nome: 'MDF 18', material: 'MDF', espessura: 18, largura: 1000, altura: 500, veio: false, refilo: 0 }],
    };
    const final = linha({
      comprimento: 1000.5, largura: 400, chapa: 'mdf18', quantidade: 1,
      fita: { c1: 'fita_pvc_1', c2: 'fita_pvc_1', l1: null, l2: null },
    });
    const plano = planoDeChapas([final], catalogo, { mdf18: { kerf: 0 } });
    expect(plano.totalChapas).toBe(1);
    expect(plano.pecasForaDoPlano).toBe(0);
    expect(plano.porChapa[0]!.pecas[0]!.comprimento).toBe(998.5);
  });
});
