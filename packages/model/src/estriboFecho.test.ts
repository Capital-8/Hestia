import { describe, expect, it } from 'vitest';
import { estriboCircular2D, estriboRetangular2D, comprimentoRetoGanchoM, raioDobraCentroM, ARMADURA_PADROES, FASE_GAIOLA_CIRCULAR, gerarArmaduraEstrutural, validarArmadura, type ArmaduraDef } from './armadura.ts';
import { createEmptyProject } from './defaults.ts';
import { makeColumn } from './index.ts';
import { comprimentoImpressoM, formaTrechosDaBarra } from './formaTrechos.ts';

type Vec = { x: number; y: number };

/** Estribo fechado no plano z = 0, pela mesma geometria do 3D. */
function barra(bitolaMm: number, W: number, H: number, canto = 3) {
  const R = raioDobraCentroM(bitolaMm);
  const reto = comprimentoRetoGanchoM(bitolaMm, 135);
  const g = estriboRetangular2D(W / 2, H / 2, R, canto, 135, reto, R);
  return { R, reto, bitolaMm, pontos: g.pontos.map((q) => [q.x, q.y, 0] as [number, number, number]), ganchos: g.ganchos };
}
const caminhoM = (pts: readonly (readonly [number, number, number])[]): number => pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i]![0], q[1] - pts[i]![1], q[2] - pts[i]![2]), 0);

const TAMANHOS: [number, number][] = [[0.245, 0.245], [0.592, 0.592], [1.43, 0.63], [0.63, 1.43], [0.14, 0.34], [0.09, 0.34], [0.23, 0.37]];

describe('fecho do estribo em U', () => {
  it('os dois ganchos dobram em volta do mesmo canto: pernas paralelas, afastadas de 2R, com a ponta reta inteira', () => {
    for (const canto of [0, 1, 2, 3]) {
      const b = barra(8, 0.3, 0.5, canto);
      const p = b.pontos;
      const n = p.length;
      const a = [p[1]![0] - p[0]![0], p[1]![1] - p[0]![1]];
      const c = [p[n - 2]![0] - p[n - 1]![0], p[n - 2]![1] - p[n - 1]![1]];
      const la = Math.hypot(a[0]!, a[1]!);
      const lc = Math.hypot(c[0]!, c[1]!);
      expect(la).toBeCloseTo(b.reto, 9);
      expect(lc).toBeCloseTo(b.reto, 9);
      // paralelas e do mesmo lado (apontam da ponta para a dobra no mesmo sentido): um U, não um bico
      expect((a[0]! * c[0]! + a[1]! * c[1]!) / (la * lc)).toBeCloseTo(1, 9);
      const afastamento = Math.abs((a[0]! * (p[n - 1]![1] - p[0]![1]) - a[1]! * (p[n - 1]![0] - p[0]![0])) / la);
      expect(afastamento).toBeCloseTo(2 * b.R, 9);
    }
  });

  it('no estribo circular as duas pontas são paralelas, uma de cada lado da barra real, e não se cruzam', () => {
    const cruzam = (a: Vec, b: Vec, c: Vec, d: Vec): boolean => {
      const lado = (p: Vec, q: Vec, r: Vec): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      return lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0;
    };
    for (const bitola of [5, 6.3, 8]) {
      const R = raioDobraCentroM(bitola);
      const reto = comprimentoRetoGanchoM(bitola, ARMADURA_PADROES.ganchoEstriboCircularGraus);
      const Rc = 0.12;
      const g = estriboCircular2D(Rc, R, ARMADURA_PADROES.ganchoEstriboCircularGraus, reto, R, FASE_GAIOLA_CIRCULAR).pontos;
      // barra longitudinal ø12,5 encostada por dentro do anel, na posição do fecho
      const dBarra = 0.0125;
      const raioBarra = Rc - (bitola / 1000 + dBarra) / 2;
      const radial = { x: Math.cos(FASE_GAIOLA_CIRCULAR), y: Math.sin(FASE_GAIOLA_CIRCULAR) };
      const barra = { x: raioBarra * radial.x, y: raioBarra * radial.y };
      const n = g.length;
      const pernas = [[g[0]!, g[1]!], [g[n - 1]!, g[n - 2]!]] as const;
      const lados: number[] = [];
      for (const [ponta, dobra] of pernas) {
        const perna = { x: ponta.x - dobra.x, y: ponta.y - dobra.y };
        const l = Math.hypot(perna.x, perna.y);
        expect(l).toBeCloseTo(reto, 9);
        // 90°: a ponta entra no núcleo na direção do raio, e as duas ficam paralelas
        expect(-(perna.x * radial.x + perna.y * radial.y) / l).toBeCloseTo(1, 9);
        const lado = -(ponta.x - barra.x) * radial.y + (ponta.y - barra.y) * radial.x;
        // a superfície da perna fica fora da barra
        expect(Math.abs(lado)).toBeGreaterThanOrEqual((dBarra + bitola / 1000) / 2 - 1e-9);
        lados.push(Math.sign(lado));
      }
      expect(lados[0]! * lados[1]!).toBe(-1);
      const afastamento = Math.abs(-(g[n - 1]!.x - g[0]!.x) * radial.y + (g[n - 1]!.y - g[0]!.y) * radial.x);
      expect(afastamento).toBeCloseTo(2 * R, 9);
      expect(cruzam(g[0]!, g[1]!, g[n - 1]!, g[n - 2]!)).toBe(false);
    }
  });

  it('no estribo circular o C é o anel mais as duas pontas e bate com o caminho 3D', () => {
    for (const bitola of [5, 6.3, 8]) {
      const R = raioDobraCentroM(bitola);
      const reto = comprimentoRetoGanchoM(bitola, 90);
      for (const Rc of [0.09, 0.122, 0.25]) {
        const g = estriboCircular2D(Rc, R, 90, reto, R, FASE_GAIOLA_CIRCULAR);
        const b = { bitolaMm: bitola, pontos: g.pontos.map((q) => [q.x, q.y, 0] as [number, number, number]), ganchos: g.ganchos };
        const f = formaTrechosDaBarra(b)!;
        // a ponta não passa do centro da seção
        const retoUsado = g.ganchos[0]!.comprimentoRetoM;
        expect(retoUsado).toBeCloseTo(Math.min(reto, Rc - R), 12);
        const ponta = Math.round((retoUsado + (R * Math.PI) / 2) * 100);
        expect(f.anelRaioM, `ø${bitola} Rc=${Rc}`).toBeCloseTo(Rc, 3);
        const Dexterno = 2 * f.anelRaioM! + bitola / 1000;
        expect(f.anelDiametroExternoM).toBeCloseTo(Dexterno, 12);
        expect(f.totalCm).toBe(Math.round(Math.PI * Dexterno * 100) + 2 * ponta);
        expect(Math.abs(f.totalCm - (caminhoM(b.pontos) * 100 + Math.PI * bitola / 10))).toBeLessThanOrEqual(1.6);
      }
    }
  });

  it('estribo retangular pela face externa: seção 30x30 cobrimento 3 barra 5 mm dá lados 24, e 15x60 dá 9x54', () => {
    // O helper recebe a seção já livre do cobrimento e do raio da barra (extensão do eixo): 30 − 2·3 − 0,5 = 23,5 cm.
    const q = barra(5, 0.235, 0.235);
    const fq = formaTrechosDaBarra(q)!;
    expect(fq.trechos.map((t) => t.cm)).toEqual([6, 24, 24, 24, 24, 6]);
    expect(fq.totalCm).toBe(108);
    const r = barra(5, 0.085, 0.535);
    const fr = formaTrechosDaBarra(r)!;
    expect(fr.trechos.map((t) => t.cm)).toEqual([6, 9, 54, 9, 54, 6]);
    expect(fr.totalCm).toBe(138);
    // A geometria 3D não muda: os pontos continuam os da barra pelo eixo.
    expect(fq.vertices.length).toBe(7);
  });

  it('a soma das cotas é o C, a ponta é a mesma para a mesma bitola e o C não se afasta do caminho 3D', () => {
    for (const bitola of [5, 6.3, 8, 10]) {
      const pontas = new Set<number>();
      for (const [w, h] of TAMANHOS) {
        const b = barra(bitola, w, h);
        const f = formaTrechosDaBarra(b)!;
        const cm = f.trechos.map((t) => t.cm);
        const caso = `ø${bitola} ${w}x${h}: ${cm.join(' + ')} = ${f.totalCm}`;
        expect(cm, caso).toHaveLength(6);
        expect(cm.reduce((s, v) => s + v, 0), caso).toBe(f.totalCm);
        expect(cm[0], caso).toBe(cm[5]);
        expect(cm[1], caso).toBe(cm[3]);
        expect(cm[2], caso).toBe(cm[4]);
        expect(Math.abs(f.totalCm - (caminhoM(b.pontos) * 100 + 4 * bitola / 10)), caso).toBeLessThanOrEqual(0.6);
        expect(Math.round(comprimentoImpressoM(b, caminhoM(b.pontos)) * 100), caso).toBe(f.totalCm);
        pontas.add(cm[0]!);
      }
      expect([...pontas], `ø${bitola}`).toHaveLength(1);
    }
  });
});

describe('menor ponta reta de gancho (5 cm)', () => {
  it('vale para qualquer bitola e ângulo, sem encurtar o que a regra por bitola já pede maior', () => {
    for (const ang of [90, 135, 180]) {
      for (const bitola of [4.2, 5, 6.3, 8, 10, 12.5, 16, 25]) {
        const fator = ang === 135 ? 5 : 10;
        expect(comprimentoRetoGanchoM(bitola, ang), `ø${bitola} ${ang}`).toBeCloseTo(Math.max(0.05, (fator * bitola) / 1000), 12);
      }
      expect(comprimentoRetoGanchoM(10, 0)).toBe(0);
    }
  });

  it('projeto com comprimento fixo menor abre sem erro e recalcula com 5 cm; o maior é respeitado', () => {
    const p = createEmptyProject();
    const base = p.columnTypes!['ct_conc_20x40']!;
    for (const [mm, esperado] of [[20, 0.05], [120, 0.12]] as const) {
      const tipo = { ...base, armadura: [{ papel: 'longitudinal', bitolaMm: 6.3, quantidade: 4, ganchoFim: 90, dobraFimModo: 'fixo', dobraFimMm: mm }] as ArmaduraDef[] };
      p.columnTypes!['ct_conc_20x40'] = tipo;
      const col = { ...makeColumn({ id: 'c5', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
      p.elements.c5 = col;
      expect(validarArmadura(tipo.armadura)).toEqual([]);
      const r = gerarArmaduraEstrutural(p, col, tipo);
      expect(r.avisos).toEqual([]);
      for (const b of r.barras) expect(b.ganchos!.at(-1)!.comprimentoRetoM).toBeCloseTo(esperado, 9);
    }
  });
});
