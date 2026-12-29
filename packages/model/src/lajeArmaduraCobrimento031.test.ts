import { describe, expect, it } from 'vitest';
import { barrasDoElemento, createEmptyProject, faixaEstrutural, isSlab, makeBeam, makeLevel, makeSlab, ProjectStore, type Project, type Slab, type SlabType } from './index.ts';

const ret = (x0: number, x1: number, y1: number) => [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/** Dois vãos de 4 x 4 com viga interna, malha superior no tipo; `acabamento` é a espessura acima da estrutura (m). */
function cenario(acabamento: number, ate = 4): Project {
  const p = createEmptyProject('cobrimento');
  p.levels = [makeLevel({ id: 'lv_0', name: 'T', elevation: 0 })];
  const tipo = p.slabTypes.ls_mac12!;
  const estrutura = { ...tipo.layers[0]!, thickness: 0.14, function: 'structure' as const };
  p.slabTypes.ls_t = {
    ...tipo,
    id: 'ls_t',
    estrutural: true,
    layers: acabamento > 0 ? [{ ...estrutura, thickness: acabamento, function: 'finish' as const }, estrutura] : [estrutura],
    armadura: [{ papel: 'malha', face: 'superior', bitolaMm: 6.3, espacamentoCm: 20, direcao: 'x' }],
  } as SlabType;
  const s = new ProjectStore(p);
  for (const [id, x0, y0, x1, y1] of [['e', 0, 0, 0, 4], ['m', 4, 0, 4, 4], ['d', 8, 0, 8, 4], ['b', 0, 0, 8, 0], ['c', 0, 4, 8, 4]] as const) {
    s.exec({ type: 'addBeam', beam: makeBeam({ id, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: x0, y: y0 }, b: { x: x1, y: y1 } }) });
  }
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_t', levelId: 'lv_0', boundary: ret(0, 8, ate) }) });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  return s.project;
}

const paineis = (p: Project): Slab[] => Object.values(p.elements).filter(isSlab);
const superiores = (p: Project) => paineis(p).flatMap((s) => barrasDoElemento(p, s.id)).filter((b) => b.face === 'superior');
/** Cota do trecho mais alto de cada barra (o que corre dentro da laje). */
const alto = (b: { pontos: readonly (readonly number[])[] }): number => Math.max(...b.pontos.map((q) => q[2]!));

describe('barras superiores da laje ficam no concreto', () => {
  for (const acabamento of [0, 0.06]) {
    it(`acabamento de ${acabamento * 100} cm: apoio com 25 mm de cobrimento até o topo estrutural e malha logo abaixo`, () => {
      const p = cenario(acabamento);
      expect(faixaEstrutural(p.slabTypes.ls_t!).recuo).toBeCloseTo(acabamento, 9);
      const topo = paineis(p)[0]!.heightOffset - acabamento;
      const barras = superiores(p);
      const apoio = barras.filter((b) => b.bitolaMm === 8);
      const malha = barras.filter((b) => b.bitolaMm === 6.3);
      expect(apoio.length).toBeGreaterThan(0);
      expect(malha.length).toBeGreaterThan(0);
      for (const b of apoio) expect(topo - alto(b) - 0.004).toBeCloseTo(0.025, 6);
      // A malha passa por baixo das barras de apoio sem atravessá-las: eixos afastados pelo menos da soma dos raios.
      for (const b of malha) expect(topo - 0.025 - 0.004 - alto(b)).toBeGreaterThanOrEqual(0.004 + 0.00315 - 1e-9);
    });
  }

  for (const acabamento of [0, 0.06]) {
    it(`balanço com acabamento de ${acabamento * 100} cm: a principal fica no cobrimento, abaixo do topo estrutural`, () => {
      const p = cenario(acabamento, 5.2);
      const balancos = paineis(p).filter((s) => s.balanco === true);
      expect(balancos.length).toBeGreaterThan(0);
      for (const s of balancos) {
        const barras = barrasDoElemento(p, s.id).filter((b) => b.face === 'superior' && b.bitolaMm === 8);
        expect(barras.length).toBeGreaterThan(0);
        for (const b of barras) expect(s.heightOffset - acabamento - alto(b) - 0.004).toBeCloseTo(0.025, 6);
      }
    });
  }

  it('o acabamento só desce as barras: mesmas quantidades e comprimentos', () => {
    const resumo = (p: Project) => superiores(p).map((b) => `${b.bitolaMm}:${b.comprimentoM.toFixed(3)}`).sort();
    expect(resumo(cenario(0.06))).toEqual(resumo(cenario(0)));
  });
});
