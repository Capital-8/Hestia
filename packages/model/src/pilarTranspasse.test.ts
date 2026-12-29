import { describe, expect, it } from 'vitest';
import { columnElevationSpan, createEmptyProject, gerarArmaduraEstrutural, makeColumn, pilarAcima, type ArmaduraDef, type Project } from './index.ts';

const regras = (n: number, extra: Partial<ArmaduraDef> = {}): ArmaduraDef[] => [
  { papel: 'longitudinal', bitolaMm: 12.5, quantidade: n, ...extra } as ArmaduraDef,
  { papel: 'estribo', bitolaMm: 6.3, espacamentoCm: 15 } as ArmaduraDef,
];

function projeto(n: number, larguraCima: number, extra: Partial<ArmaduraDef> = {}, comCima = true): { p: Project; baixo: ReturnType<typeof makeColumn> & { order: number } } {
  const p = createEmptyProject();
  p.columnTypes!['ct_baixo'] = { ...p.columnTypes!['ct_conc_30x30']!, id: 'ct_baixo', width: 0.4, depth: 0.4, armadura: regras(n, extra) };
  p.columnTypes!['ct_cima'] = { ...p.columnTypes!['ct_conc_30x30']!, id: 'ct_cima', width: larguraCima, depth: larguraCima, armadura: regras(n) };
  const baixo = { ...makeColumn({ id: 'cb', typeId: 'ct_baixo', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
  p.elements.cb = baixo;
  if (comCima) p.elements.cc = { ...makeColumn({ id: 'cc', typeId: 'ct_cima', levelId: 'lv_0', at: { x: 0, y: 0 }, baseOffset: 3, height: 3 }), order: 2 };
  return { p, baixo };
}

const longitudinais = (p: Project, id: string): { pontos: readonly (readonly [number, number, number])[]; papel: string }[] =>
  gerarArmaduraEstrutural(p, p.elements[id]!).barras.filter((b) => b.papel === 'longitudinal') as never;

describe('transpasse superior do pilar', () => {
  it('acha o pilar de cima só quando está na mesma posição e começa no topo do de baixo', () => {
    const { p, baixo } = projeto(4, 0.4);
    expect(pilarAcima(p, baixo)?.coluna.id).toBe('cc');
    expect(pilarAcima(p, p.elements.cc as typeof baixo)).toBeNull();
    const sem = projeto(4, 0.4, {}, false);
    expect(pilarAcima(sem.p, sem.baixo)).toBeNull();
  });

  for (const n of [4, 6, 8, 12]) {
    for (const larguraCima of [0.4, 0.3]) {
      it(`${n} barras, seção de cima ${larguraCima * 100} cm: sobem 40 diâmetros acima do nível, com desvio para dentro e sem repetir lugar`, () => {
        const { p } = projeto(n, larguraCima);
        const topoNivel = columnElevationSpan(p, p.elements.cb as never).z1;
        const barras = longitudinais(p, 'cb');
        expect(barras.length).toBe(longitudinais(projeto(n, larguraCima, {}, false).p, 'cb').length);
        const topos = new Set<string>();
        for (const b of barras) {
          const alto = b.pontos[b.pontos.length - 1]!;
          expect(alto[2]).toBeCloseTo(topoNivel + 40 * 0.0125, 3);
          // reta até o nível, depois rampa para dentro e reta até o topo
          const noNivel = b.pontos.find((q) => Math.abs(q[2] - topoNivel) < 1e-6)!;
          expect(noNivel).toBeTruthy();
          const desvio = Math.hypot(alto[0] - noNivel[0], alto[1] - noNivel[1]);
          expect(desvio).toBeGreaterThanOrEqual(0.0125 + 0.01 - 1e-9);
          expect(Math.hypot(alto[0], alto[1])).toBeLessThan(Math.hypot(noNivel[0], noNivel[1]));
          expect(Math.abs(alto[0])).toBeLessThanOrEqual(0.2);
          expect(Math.abs(alto[1])).toBeLessThanOrEqual(0.2);
          topos.add(`${alto[0].toFixed(3)},${alto[1].toFixed(3)}`);
        }
        expect(topos.size).toBe(barras.length);
        if (larguraCima < 0.4) {
          // Com a seção reduzida o desvio segue o recuo real (5 cm por lado) além do diâmetro e da folga.
          const b = barras[0]!;
          const alto = b.pontos[b.pontos.length - 1]!;
          const noNivel = b.pontos.find((q) => Math.abs(q[2] - topoNivel) < 1e-6)!;
          expect(Math.max(Math.abs(alto[0] - noNivel[0]), Math.abs(alto[1] - noNivel[1]))).toBeGreaterThanOrEqual(0.05 + 0.0225 - 1e-6);
        }
      });
    }
  }

  it('valor fixo em mm e zero desliga; sem pilar em cima a barra fica como era', () => {
    const fixo = longitudinais(projeto(4, 0.4, { transpasseSuperiorMm: 600 }).p, 'cb')[0]!;
    const topo = columnElevationSpan(projeto(4, 0.4).p, { ...makeColumn({ id: 'cb', typeId: 'ct_baixo', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 } as never).z1;
    expect(fixo.pontos[fixo.pontos.length - 1]![2]).toBeCloseTo(topo + 0.6, 3);
    const zero = longitudinais(projeto(4, 0.4, { transpasseSuperiorMm: 0 }).p, 'cb')[0]!;
    const sem = longitudinais(projeto(4, 0.4, {}, false).p, 'cb')[0]!;
    expect(zero.pontos.length).toBe(sem.pontos.length);
    expect(zero.pontos[zero.pontos.length - 1]![2]).toBeCloseTo(sem.pontos[sem.pontos.length - 1]![2], 6);
  });

  it('com 400 pilares empilhados a geração não degrada (índice de lances por posição)', () => {
    const p = createEmptyProject();
    p.columnTypes!['ct_baixo'] = { ...p.columnTypes!['ct_conc_30x30']!, id: 'ct_baixo', width: 0.3, depth: 0.3, armadura: regras(4) };
    for (let i = 0; i < 400; i++) {
      const at = { x: (i % 20) * 4, y: Math.floor(i / 20) * 4 };
      p.elements[`b${i}`] = { ...makeColumn({ id: `b${i}`, typeId: 'ct_baixo', levelId: 'lv_0', at, height: 3 }), order: i + 1 };
      p.elements[`t${i}`] = { ...makeColumn({ id: `t${i}`, typeId: 'ct_baixo', levelId: 'lv_0', at, baseOffset: 3, height: 3 }), order: 1000 + i };
    }
    const t0 = performance.now();
    for (let i = 0; i < 400; i++) expect(longitudinais(p, `b${i}`).length).toBe(4);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
