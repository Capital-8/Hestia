import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  chamadasDoElemento,
  cotasArmaduraDoElemento,
  createEmptyProject,
  dimensionValue,
  ehEstriboPorPapel,
  formatDimension,
  geometriaDaForma,
  makeColumn,
  posicionarChamadasArmadura,
  type ArmaduraDef,
} from './index.ts';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (bitolaMm = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function cenario(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Chamadas'));
  s.exec({
    type: 'upsertColumnType',
    columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] },
  });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  return s;
}

describe('chamadas de armadura: texto e formato', () => {
  it('devolve a chamada de cada posição N no formato qtd Npos øbitola c/esp C=cm', () => {
    const s = cenario();
    const chamadas = chamadasDoElemento(s.project, 'c1');
    expect(chamadas.map((c) => c.chamada)).toEqual(['4 N1 ø12,5 C=294', '16 N2 ø5,0 c/20 C=112']);
    expect(chamadas.map((c) => c.chave.length > 0 && c.barra !== undefined)).toEqual([true, true]);
  });

  it('afasta chamadas que cairiam no mesmo ponto e respeita a posição manual (fixa)', () => {
    const at = { x: 1, y: 2 };
    const pos = posicionarChamadasArmadura(
      [
        { id: 'a', ancora: at, texto: '4 N1 ø12.5 C=294' },
        { id: 'b', ancora: at, texto: '16 N2 ø5.0 c/20 C=110' },
        { id: 'c', ancora: at, texto: '10 N3 ø8.0 c/20 C=236', fixa: true, atual: { x: 9, y: 9 } },
      ],
      { escala: 100, fontMm: 1.6 },
    );
    expect(pos.get('c')).toEqual({ x: 9, y: 9 });
    expect(pos.get('a')).toBeDefined();
    expect(pos.get('b')).toBeDefined();
    expect(pos.get('a')).not.toEqual(pos.get('b'));
    // Caixas estimadas em papel não se sobrepõem.
    const box = (t: string, p: { x: number; y: number }) => ({
      x0: p.x - (t.length * 1.6 * 0.62 * 0.1) / 2, x1: p.x + (t.length * 1.6 * 0.62 * 0.1) / 2,
      y0: p.y - 0.08, y1: p.y + 0.08,
    });
    const a = box('4 N1 ø12.5 C=294', pos.get('a')!);
    const b = box('16 N2 ø5.0 c/20 C=110', pos.get('b')!);
    expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true);
  });
});

describe('forma desdobrada e ganchos', () => {
  it('desenha reta, L, U, gancho 90/180 e estribo com cotas por trecho', () => {
    const reta = geometriaDaForma({ codigo: 'reta', cotas: [{ rotulo: 'A', mm: 2940 }], cotasMm: [2940] });
    expect(reta.segmentos).toHaveLength(1);
    expect(reta.cotas.map((c) => [c.rotulo, c.valorMm])).toEqual([['A', 2940]]);

    const l = geometriaDaForma({ codigo: 'L', cotas: [{ rotulo: 'A', mm: 1000 }, { rotulo: 'B', mm: 500 }], cotasMm: [1000, 500] });
    expect(l.segmentos).toHaveLength(2);
    expect(l.cotas.map((c) => c.valorMm)).toEqual([1000, 500]);

    const g180 = geometriaDaForma({ codigo: 'gancho180', cotas: [{ rotulo: 'A', mm: 1000 }, { rotulo: 'B', mm: 500 }], cotasMm: [1000, 500] });
    expect(g180.ganchos).toEqual([{ angulo: 180, at: { x: 1000, y: 0 } }]);

    const est = geometriaDaForma({ codigo: 'estriboRetangular', cotas: [{ rotulo: 'A', mm: 145 }, { rotulo: 'B', mm: 345 }], cotasMm: [145, 345] }, { ehEstribo: true });
    expect(est.ganchos.some((g) => g.angulo === 135)).toBe(true);
    // 135° somente em estribo: barra comum não marca 135°.
    const naoEstribo = geometriaDaForma({ codigo: 'gancho135', cotas: [{ rotulo: 'A', mm: 100 }, { rotulo: 'B', mm: 80 }], cotasMm: [100, 80] }, { ehEstribo: false });
    expect(naoEstribo.ganchos.some((g) => g.angulo === 135)).toBe(false);
    expect(ehEstriboPorPapel('estribo')).toBe(true);
    expect(ehEstriboPorPapel('longitudinal')).toBe(false);
  });
});

describe('cotas de cobrimento e espaçamento', () => {
  it('gera cotas em cm sem sufixo pelo mecanismo existente (cobrimento e espaçamento)', () => {
    const s = cenario();
    const cotas = cotasArmaduraDoElemento(s.project, 'c1', { modo: 'secaoPilar' });
    const porId = new Map(cotas.map((d) => [d.id, d]));
    expect(cotas.every((d) => d.unit === 'cm' && d.showUnit === false && d.precision === 1)).toBe(true);
    expect(dimensionValue(s.project, porId.get('arm_c1:cobX')!)).toBeCloseTo(0.025, 9);
    expect(dimensionValue(s.project, porId.get('arm_c1:cobY')!)).toBeCloseTo(0.025, 9);
    expect(dimensionValue(s.project, porId.get('arm_c1:espX')!)).toBeCloseTo(0.145, 9);
    expect(dimensionValue(s.project, porId.get('arm_c1:espY')!)).toBeCloseTo(0.345, 9);
    expect(formatDimension(porId.get('arm_c1:cobX')!, 0.025)).toBe('2,5');
    expect(formatDimension(porId.get('arm_c1:cobX')!, 0.025)).not.toContain('cm');
  });

  it('no corte gera cobrimento e o espaçamento da regra de estribo', () => {
    const s = cenario();
    const cotas = cotasArmaduraDoElemento(s.project, 'c1', { modo: 'corte' });
    const esp = cotas.find((d) => d.id.endsWith(':espY'));
    expect(esp).toBeDefined();
    expect(dimensionValue(s.project, esp!)).toBeCloseTo(0.2, 9);
    expect(cotas.some((d) => d.id.endsWith(':cobY'))).toBe(true);
  });
});
