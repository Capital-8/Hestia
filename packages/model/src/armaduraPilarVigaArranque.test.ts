import { describe, expect, it } from 'vitest';
import { createEmptyProject, estatisticasCacheArmadura, limparEstatisticasCacheArmadura, makeBeam, makeColumn, makeFooting, makeLevel, ProjectStore, type ArmaduraDef, type Element, type Project } from './index.ts';
import { barrasDoElemento, gerarArmaduraEstrutural, posicoesComBarrasDoElemento } from './index.ts';

const LONG = (bitolaMm = 12.5): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, recobrimentoMm: 25, material: 'CA-50' });
const ESTRIBO: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' };

function pilarSobreViga(larguraViga: number): Project {
  const p = createEmptyProject('Pilar sobre viga');
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }),
    makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }),
  ];
  p.columnTypes!['ct_c'] = {
    ...p.columnTypes!['ct_conc_20x40']!,
    id: 'ct_c',
    width: 0.2,
    depth: 0.4,
    shape: 'rect',
    recobrimentoMm: 25,
    armadura: [{ ...LONG(), quantidade: 6 }, ESTRIBO],
  };
  p.beamTypes!['bt_v'] = {
    ...p.beamTypes!['bt_conc_20x45']!,
    id: 'bt_v',
    width: larguraViga,
    depth: 0.45,
    recobrimentoMm: 25,
    armadura: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2, ganchoInicio: 90, ganchoFim: 90, recobrimentoMm: 25, material: 'CA-50' },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 3, ganchoInicio: 90, ganchoFim: 90, recobrimentoMm: 25, material: 'CA-50' },
      { ...ESTRIBO },
    ],
  };
  const v = makeBeam({ id: 'v1', typeId: 'bt_v', levelId: 'lv_0', a: { x: -2, y: 0 }, b: { x: 2, y: 0 }, zOffset: 3, marca: 'V1', estrutural: true });
  const c = makeColumn({ id: 'c1', typeId: 'ct_c', levelId: 'lv_1', at: { x: 0, y: 0 }, height: 3, marca: 'P1' });
  p.elements = { v1: { ...v, order: 1 } as Element, c1: { ...c, order: 2 } as Element };
  return p;
}

describe('arranque do pilar sobre viga', () => {
  it('viga mais larga: entra uma espera por barra longitudinal, dentro do concreto e com o mesmo traspasse', () => {
    const p = pilarSobreViga(0.5);
    const col = p.elements['c1']!;
    const g = gerarArmaduraEstrutural(p, col);
    const arranques = barrasDoElemento(p, col.id).filter((b) => b.papel === 'arranque');
    expect(arranques).toHaveLength(6);
    expect(new Set(arranques.map((b) => b.bitolaMm))).toEqual(new Set([12.5]));
    expect(g.resumo.porPapel.arranque?.pesoKg ?? 0).toBeGreaterThan(0);
    const longs = barrasDoElemento(p, col.id).filter((b) => b.papel === 'longitudinal');
    expect(longs).toHaveLength(6);
    // Espera em L reto (sem desvio): sobe já na posição do traspasse, encostada por dentro na barra do pilar, com
    // Ø + 1 cm entre eixos (10 mm livres) numa direção, ou nas duas (na diagonal) quando só assim não cruza o ferro da
    // viga. Uma espera para cada barra do pilar.
    const posArr = arranques.map((b) => b.pontos[b.pontos.length - 1]!);
    for (const l of longs) {
      const q = l.pontos[0]!;
      const junto = posArr.filter((a) => Math.hypot(a[0] - q[0], a[1] - q[1]) < 0.0225 * Math.SQRT2 + 1e-6);
      expect(junto).toHaveLength(1);
      // Sempre para dentro do pilar (centrado na origem): nunca do lado do cobrimento.
      expect((junto[0]![0] - q[0]) * q[0]).toBeLessThan(1e-9);
      expect((junto[0]![1] - q[1]) * q[1]).toBeLessThan(1e-9);
      for (const d of [junto[0]![0] - q[0], junto[0]![1] - q[1]]) expect(Math.min(Math.abs(d), Math.abs(Math.abs(d) - 0.0225))).toBeLessThan(1e-6);
      expect(Math.hypot(junto[0]![0] - q[0], junto[0]![1] - q[1])).toBeGreaterThan(0.0225 - 1e-6);
    }
    // Traspasse padrão de 40Ø acima da base (3,00 + 0,50) e pé apoiado perto da armadura inferior da viga.
    for (const b of arranques) {
      const zs = b.pontos.map((q) => q[2]);
      expect(Math.max(...zs)).toBeCloseTo(3.5, 6);
      expect(Math.min(...zs)).toBeGreaterThanOrEqual(2.55 + 0.025 + 0.00625 - 1e-9);
      expect(Math.min(...zs)).toBeLessThanOrEqual(2.55 + 0.08);
      // A dobra horizontal no fundo tem trecho reto e sai do pé para dentro da viga.
      expect(Math.abs(b.pontos[0]![2] - b.pontos[1]![2])).toBeLessThan(1e-9);
      expect(Math.hypot(b.pontos[1]![0] - b.pontos[0]![0], b.pontos[1]![1] - b.pontos[0]![1])).toBeGreaterThan(0.02);
      // Nada sai do concreto: dentro da viga até a base e dentro do pilar acima.
      for (const q of b.pontos) {
        if (q[2] <= 3 + 1e-6) {
          expect(Math.abs(q[0])).toBeLessThanOrEqual(2 - 0.025);
          expect(Math.abs(q[1])).toBeLessThanOrEqual(0.25 - 0.025 - 0.00625 + 1e-6);
        } else {
          expect(Math.abs(q[0])).toBeLessThanOrEqual(0.1 - 0.025 - 0.00625 + 1e-6);
          expect(Math.abs(q[1])).toBeLessThanOrEqual(0.2 - 0.025 - 0.00625 + 1e-6);
        }
      }
      expect(b.ganchos?.[0]?.anguloGraus).toBe(90);
      expect(b.ganchos?.[0]?.raioDobraM).toBeCloseTo(0.03125, 6);
    }
  });

  it('viga mais estreita que o pilar: só as barras que cabem na viga entram, na posição do traspasse', () => {
    const p = pilarSobreViga(0.15);
    const col = p.elements['c1']!;
    const arranques = barrasDoElemento(p, col.id).filter((b) => b.papel === 'arranque');
    expect(arranques).toHaveLength(2);
    const pos = posicoesComBarrasDoElemento(p, col.id).filter((x) => x.posicao.papel === 'arranque');
    expect(pos).toHaveLength(1);
    expect(pos[0]!.posicao.quantidadeTotal).toBe(2);
    for (const b of arranques) {
      const base = b.pontos[b.pontos.length - 1]!;
      // As duas barras do meio do pilar (20 x 40) ficam a ±6,375 cm em x e y = 0; a espera sobe 2,25 cm para dentro.
      expect(Math.abs(Math.abs(base[0]) - (0.06375 - 0.0225))).toBeLessThan(1e-6);
      expect(Math.abs(base[1])).toBeLessThan(1e-6);
      for (const q of b.pontos) {
        if (q[2] <= 3 + 1e-6) {
          expect(Math.abs(q[0])).toBeLessThanOrEqual(2 - 0.025);
          expect(Math.abs(q[1])).toBeLessThanOrEqual(0.075 - 0.025 - 0.00625 + 1e-6);
        }
      }
    }
  });

  it('pilar com fundação ou lance embaixo não gera nova espera e mantém as barras de antes', () => {
    const comFundacao = pilarSobreViga(0.5);
    comFundacao.footingTypes!['ft_a'] = {
      ...comFundacao.footingTypes!['ft_iso_150x150']!,
      id: 'ft_a',
      width: 1,
      length: 1,
      thickness: 0.5,
      armadura: [{ papel: 'arranque', bitolaMm: 10, quantidade: 4, arranqueIgualPilar: true }],
    };
    const f = makeFooting({ id: 'f1', typeId: 'ft_a', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c1', heightOffset: 0, marca: 'S1' });
    comFundacao.elements['f1'] = { ...f, order: 0 } as Element;
    const colF = comFundacao.elements['c1']!;
    expect(barrasDoElemento(comFundacao, colF.id).filter((b) => b.papel === 'arranque')).toHaveLength(0);
    expect(barrasDoElemento(comFundacao, colF.id).filter((b) => b.papel === 'longitudinal')).toHaveLength(6);

    const comLance = pilarSobreViga(0.5);
    const baixo = makeColumn({ id: 'c0', typeId: 'ct_c', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' });
    comLance.elements['c0'] = { ...baixo, order: 0 } as Element;
    expect(barrasDoElemento(comLance, 'c1').filter((b) => b.papel === 'arranque')).toHaveLength(0);
  });

  it('fluidez: cenário grande de pilares sobre viga não recalcula os outros ao mover, editar ou inserir', () => {
    const p = createEmptyProject('Fluidez pilares sobre viga');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })];
    p.columnTypes!['ct_c'] = { ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_c', width: 0.2, depth: 0.4, armadura: [{ ...LONG(), quantidade: 4 }, { ...ESTRIBO, espacamentoCm: 50 }] };
    p.beamTypes!['bt_v'] = { ...p.beamTypes!['bt_conc_20x45']!, id: 'bt_v', width: 0.5, depth: 0.45, armadura: [{ ...LONG(), face: 'superior', quantidade: 2, ganchoInicio: 90, ganchoFim: 90 }, { ...LONG(), face: 'inferior', quantidade: 3, ganchoInicio: 90, ganchoFim: 90 }, { ...ESTRIBO }] };
    const n = 160;
    const els: Record<string, Element> = {};
    els['viga'] = { ...makeBeam({ id: 'viga', typeId: 'bt_v', levelId: 'lv_0', a: { x: -2, y: 0 }, b: { x: n * 1.5 + 2, y: 0 }, zOffset: 3, marca: 'V1', estrutural: true }), order: 1 } as Element;
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const id = `P${i}`;
      ids.push(id);
      els[id] = { ...makeColumn({ id, typeId: 'ct_c', levelId: 'lv_1', at: { x: i * 1.5, y: 0 }, height: 3, marca: `P${i + 1}` }), order: i + 2 } as Element;
    }
    p.elements = els;
    const store = new ProjectStore(p);
    const t0 = performance.now();
    const primeira = ids.map((id) => gerarArmaduraEstrutural(store.project, store.project.elements[id]!));
    const frio = performance.now() - t0;
    expect(primeira.every((g) => g.barras.some((b) => b.papel === 'arranque'))).toBe(true);
    limparEstatisticasCacheArmadura();
    const t1 = performance.now();
    const segunda = ids.map((id) => gerarArmaduraEstrutural(store.project, store.project.elements[id]!));
    const quente = performance.now() - t1;
    expect(estatisticasCacheArmadura().calculos).toBe(0);
    segunda.forEach((g, i) => expect(g).toBe(primeira[i]));
    console.log(`[fluidez pilar sobre viga ${n}] frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(1)} ms`);

    const edicoes: Array<{ cmd: object; max: number }> = [
      { cmd: { type: 'transform', ids: ['P3'], transform: { kind: 'translate', d: { x: 0.05, y: 0 } } }, max: 1 },
      { cmd: { type: 'updateElements', ids: ['P4'], patch: { comments: 'editado' } }, max: 1 },
      { cmd: { type: 'addColumn', column: makeColumn({ id: 'P_novo', typeId: 'ct_c', levelId: 'lv_1', at: { x: 0.75, y: 0 }, height: 3, marca: 'PN' }) }, max: 1 },
      { cmd: { type: 'deleteElements', ids: ['P5'] }, max: 0 },
    ];
    for (const e of edicoes) {
      limparEstatisticasCacheArmadura();
      const dt0 = performance.now();
      store.exec(e.cmd as never);
      for (const id of ids) if (store.project.elements[id]) gerarArmaduraEstrutural(store.project, store.project.elements[id]!);
      const dt = performance.now() - dt0;
      expect(estatisticasCacheArmadura().calculos, JSON.stringify(e.cmd)).toBeLessThanOrEqual(e.max);
      expect(dt).toBeLessThan(1500);
    }
  }, 60_000);
});
