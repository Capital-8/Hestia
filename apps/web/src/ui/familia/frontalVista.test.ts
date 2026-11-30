import { resolverFamilia, type PecaResolvida } from '@hestia/engine';
import {
  criarFamiliaCaixaria,
  desenharPortaNaFachada,
  dividirFachada,
  dividirVao,
  resolverVaosCaixaria,
  sincronizarCaixaria,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { contextoDaFachada } from './fachadaGestoNucleo.ts';
import {
  alturasDistintas,
  classeDaPeca,
  cortesDoFrontal,
  cotasDoChao,
  cotasTotais,
  limitesDoFrontal,
  metrosParaMm,
  mmParaTela,
  partesDoFrontal,
  pecasDoFrontal,
  pecasSobOPonto,
  pontoNoRetangulo,
  quadroDoFrontal,
  retanguloDaParteSelecionada,
  retanguloDoVao,
  retanguloEmTela,
  telaParaMm,
  toleranciaEmMm,
  vaoFolhaNoPonto,
} from './frontalVista.ts';

/** Móvel 800 × 720 × 560 com uma prateleira no meio: prateleira em z 351..369 e fundo atrás. */
function estante() {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
  const r = resolverFamilia(f, {});
  return { f, r };
}

describe('quadro da vista frontal: tela ↔ mm', () => {
  const lim = { x0: 0, x1: 800, z0: 0, z1: 720 };
  const q = quadroDoFrontal(lim, 760, 440);

  it('o eixo vertical sobe: z maior fica mais acima na tela (y menor)', () => {
    expect(mmParaTela(q, 0, 720).y).toBeLessThan(mmParaTela(q, 0, 0).y);
    expect(mmParaTela(q, 800, 0).x).toBeGreaterThan(mmParaTela(q, 0, 0).x);
  });

  it('ida e volta devolve o mesmo ponto (mm → tela → mm)', () => {
    for (const [x, z] of [[0, 0], [391, 351], [800, 720], [123.4, 567.8]] as const) {
      const t = mmParaTela(q, x, z);
      const m = telaParaMm(q, t.x, t.y);
      expect(m.xMm).toBeCloseTo(x, 6);
      expect(m.zMm).toBeCloseTo(z, 6);
    }
  });

  it('o desenho cabe nas margens e fica centrado', () => {
    const a = mmParaTela(q, lim.x0, lim.z1);
    const b = mmParaTela(q, lim.x1, lim.z0);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(b.x).toBeLessThanOrEqual(760);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeLessThanOrEqual(440);
    // Centro do desenho no centro útil (as margens da direita e de baixo são maiores: cotas).
    expect(q.k).toBeGreaterThan(0);
    expect(b.x - a.x).toBeCloseTo(800 * q.k, 6);
    expect(b.y - a.y).toBeCloseTo(720 * q.k, 6);
  });

  it('um móvel mais baixo que largo usa a largura como limite; um alto, a altura', () => {
    const largo = quadroDoFrontal({ x0: 0, x1: 2000, z0: 0, z1: 200 }, 760, 440);
    const alto = quadroDoFrontal({ x0: 0, x1: 200, z0: 0, z1: 2000 }, 760, 440);
    expect(largo.k * 2000).toBeLessThanOrEqual(760);
    expect(alto.k * 2000).toBeLessThanOrEqual(440);
  });

  it('mesmo com o desenho deslocado (z mínimo > 0 e x mínimo > 0) a conversão se mantém', () => {
    const q2 = quadroDoFrontal({ x0: 100, x1: 900, z0: 150, z1: 870 }, 760, 440);
    const t = mmParaTela(q2, 500, 500);
    const m = telaParaMm(q2, t.x, t.y);
    expect(m.xMm).toBeCloseTo(500, 6);
    expect(m.zMm).toBeCloseTo(500, 6);
    // O canto de baixo à esquerda do desenho fica dentro da área útil.
    const c = mmParaTela(q2, 100, 150);
    expect(c.x).toBeGreaterThan(0);
    expect(c.y).toBeLessThan(440);
  });

  it('retângulo em tela: canto de cima à esquerda e tamanho em pixels', () => {
    const r = retanguloEmTela(q, { x0: 100, x1: 300, z0: 200, z1: 500 });
    const topoEsq = mmParaTela(q, 100, 500);
    expect(r.x).toBeCloseTo(topoEsq.x, 6);
    expect(r.y).toBeCloseTo(topoEsq.y, 6);
    expect(r.w).toBeCloseTo(200 * q.k, 6);
    expect(r.h).toBeCloseTo(300 * q.k, 6);
  });

  it('a tolerância em mm cresce quando se afasta o zoom', () => {
    const pertinho = quadroDoFrontal({ x0: 0, x1: 200, z0: 0, z1: 200 }, 760, 440);
    expect(toleranciaEmMm(q, 6)).toBeCloseTo(6 / q.k, 9);
    expect(toleranciaEmMm(q, 6)).toBeGreaterThan(toleranciaEmMm(pertinho, 6));
  });
});

describe('peças no plano da frente', () => {
  it('metros viram mm sem ruído e a classe segue o papel', () => {
    expect(metrosParaMm(0.351)).toBe(351);
    expect(metrosParaMm(-0)).toBe(0);
    expect(classeDaPeca({ id: 'cx_porta_1', papel: 'porta' })).toBe('fachada');
    expect(classeDaPeca({ id: 'cx_frente_x', papel: 'frente_gaveta' })).toBe('fachada');
    expect(classeDaPeca({ id: 'cx_prat_1', papel: 'prateleira' })).toBe('interior');
    expect(classeDaPeca({ id: 'cx_div_1', papel: 'divisoria' })).toBe('interior');
    expect(classeDaPeca({ id: 'cx_lat_e', papel: 'lateral' })).toBe('caixa');
    expect(classeDaPeca({ id: 'cx_fundo', papel: 'fundo' })).toBe('caixa');
    expect(classeDaPeca({ id: 'cx_cab', papel: 'bloco' })).toBe('interior');
  });

  it('a prateleira do móvel cai em z 351..369 e as peças vêm do fundo para a frente', () => {
    const { r } = estante();
    const lista = pecasDoFrontal(r.pecas);
    const prat = lista.find((p) => p.classe === 'interior')!;
    expect(prat.ret.z0).toBeCloseTo(351, 2);
    expect(prat.ret.z1).toBeCloseTo(369, 2);
    expect(prat.ret.x0).toBeCloseTo(18, 2);
    expect(prat.ret.x1).toBeCloseTo(782, 2);
    for (let i = 1; i < lista.length; i++) expect(lista[i - 1]!.yMm).toBeGreaterThanOrEqual(lista[i]!.yMm);
    const lim = limitesDoFrontal(lista)!;
    expect(lim.x0).toBeCloseTo(0, 2);
    expect(lim.x1).toBeCloseTo(800, 2);
    expect(lim.z0).toBeCloseTo(0, 2);
    expect(lim.z1).toBeCloseTo(720, 2);
  });

  it('peça vazia fica de fora e a lista vazia não tem limites', () => {
    const { r } = estante();
    const vazia: PecaResolvida = { ...r.pecas[0]!, vazio: true };
    expect(pecasDoFrontal([vazia])).toHaveLength(0);
    expect(limitesDoFrontal([])).toBeNull();
  });

  it('peças sob o ponto: só as classes pedidas, a mais à frente primeiro, com tolerância', () => {
    const { r } = estante();
    const lista = pecasDoFrontal(r.pecas);
    const noMeio = pecasSobOPonto(lista, ['caixa', 'interior'], 400, 360, 0);
    expect(noMeio[0]!.classe).toBe('interior');
    expect(noMeio.some((p) => p.papel === 'fundo')).toBe(true);
    expect(noMeio[0]!.yMm).toBeLessThanOrEqual(noMeio[noMeio.length - 1]!.yMm);
    // Fora da prateleira (z 300) só o fundo; com tolerância de 60 mm a prateleira volta.
    expect(pecasSobOPonto(lista, ['interior'], 400, 300, 0)).toHaveLength(0);
    expect(pecasSobOPonto(lista, ['interior'], 400, 300, 60)).toHaveLength(1);
    expect(pecasSobOPonto(lista, ['fachada'], 400, 360, 0)).toHaveLength(0);
  });

  it('ponto no retângulo respeita a folga', () => {
    const r = { x0: 0, x1: 10, z0: 0, z1: 10 };
    expect(pontoNoRetangulo(r, 5, 5)).toBe(true);
    expect(pontoNoRetangulo(r, 11, 5)).toBe(false);
    expect(pontoNoRetangulo(r, 11, 5, 2)).toBe(true);
  });
});

describe('espaços', () => {
  it('espaço folha sob o ponto: embaixo e em cima da prateleira são espaços diferentes', () => {
    const { f } = estante();
    const vaos = resolverVaosCaixaria(f, {});
    const baixo = vaoFolhaNoPonto(vaos, 400, 100)!;
    const cima = vaoFolhaNoPonto(vaos, 400, 600)!;
    expect(baixo.id).not.toBe(cima.id);
    expect(baixo.folha).toBe(true);
    const r = retanguloDoVao(baixo);
    expect(r.z0).toBeCloseTo(18, 2);
    expect(r.z1).toBeCloseTo(351, 2);
    // Na faixa da prateleira não há espaço folha.
    expect(vaoFolhaNoPonto(vaos, 400, 360)).toBeNull();
  });
});

describe('fachada na vista frontal', () => {
  it('partes, cortes e destaque saem do mesmo registro do 3D', () => {
    const { f } = estante();
    const c = contextoDaFachada(f, {})!;
    expect(partesDoFrontal(c.cx, c.medidas)).toEqual([]);
    const ret = { x0: 0, x1: 800, z0: 100, z1: 600 };
    const r = desenharPortaNaFachada(f.caixaria!, ret, { folhas: 2 }, c.medidas);
    expect(r.erro).toBeNull();
    sincronizarCaixaria(f);
    const c2 = contextoDaFachada(f, {})!;
    const partes = partesDoFrontal(c2.cx, c2.medidas);
    expect(partes).toHaveLength(1);
    expect(partes[0]).toMatchObject({ tipo: 'porta', folhas: 2 });
    expect(partes[0]!.celulas.z0).toBeCloseTo(100, 1);
    expect(partes[0]!.celulas.z1).toBeCloseTo(600, 1);
    const cortes = cortesDoFrontal(c2.cx, c2.medidas);
    expect(cortes.z.map((z) => Math.round(z)).sort((a, b) => a - b)).toEqual([100, 600]);
    expect(retanguloDaParteSelecionada(c2.cx, r.id!, c2.medidas)).toEqual(partes[0]!.celulas);
    expect(retanguloDaParteSelecionada(c2.cx, null, c2.medidas)).toBeNull();
  });

  it('célula aberta: o id area-cC-rR dá o retângulo da célula', () => {
    const { f } = estante();
    const c = contextoDaFachada(f, {})!;
    expect(dividirFachada(f.caixaria!, 'z', 300, c.medidas).erro).toBeNull();
    const c2 = contextoDaFachada(f, {})!;
    const ret = retanguloDaParteSelecionada(c2.cx, 'area-c0-r0', c2.medidas)!;
    expect(ret.z1).toBeCloseTo(300, 1);
  });

  it('cotas totais pela grade e cotas do chão: prateleiras e a parte selecionada, sem repetir', () => {
    const { f, r } = estante();
    const c = contextoDaFachada(f, {})!;
    expect(cotasTotais(c.grade)).toEqual({ larguraMm: 800, alturaMm: 720 });
    const lista = pecasDoFrontal(r.pecas);
    expect(cotasDoChao(lista, null)).toEqual([369]);
    expect(cotasDoChao(lista, { x0: 0, x1: 100, z0: 100, z1: 369 })).toEqual([100, 369]);
    expect(alturasDistintas([500, 500.2, 100, 300])).toEqual([100, 300, 500]);
  });
});
