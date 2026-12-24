import { describe, expect, it } from 'vitest';
import { estriboRetangular2D, formaTrechosDaBarra, type ArmaduraBarra, type PosicaoBarra } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { larguraTextoMm } from './estilo.ts';
import { desenharDetalheDobramento } from './formaDetalhe.ts';
import type { DesenhoDetalhe } from './tipos.ts';

type P3 = [number, number, number];

function estribo(largCm: number, altCm: number, canto = 0): { b: ArmaduraBarra; pos: PosicaoBarra } {
  const bitolaMm = 5;
  const dM = bitolaMm / 1000;
  const eixoLarg = largCm / 100 - dM;
  const eixoAlt = altCm / 100 - dM;
  const raw = estriboRetangular2D(eixoLarg / 2, eixoAlt / 2, 0.0125, canto, 135, 0.05, 0.0125);
  const pontos = raw.pontos.map((q) => [q.x, 0, q.y] as P3);
  const comprimentoM = pontos.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pontos[i]![0], q[1] - pontos[i]![1], q[2] - pontos[i]![2]), 0);
  const ganchos: ArmaduraBarra['ganchos'] = raw.ganchos.map((g) => ({ anguloGraus: g.anguloGraus, comprimentoRetoM: g.comprimentoRetoM, raioDobraM: g.raioDobraM }));
  const b: ArmaduraBarra = { id: 'b', papel: 'estribo', bitolaMm, material: 'CA-50', pontos, comprimentoM, pesoKg: 0, ganchos };
  const f = formaTrechosDaBarra(b)!;
  const pares = [f.trechos[1]!.cm + f.trechos[3]!.cm, f.trechos[2]!.cm + f.trechos[4]!.cm].sort((a, b) => a - b);
  expect(pares).toEqual([Math.min(largCm, altCm) * 2, Math.max(largCm, altCm) * 2]);
  const pos: PosicaoBarra = {
    numero: 1,
    posicao: 'N1',
    chave: 'k1',
    papel: 'estribo',
    bitolaMm,
    material: 'CA-50',
    quantidade: 1,
    quantidadeTotal: 1,
    comprimentoUnitarioM: f.totalCm / 100,
    comprimentoUnitarioCm: f.totalCm,
    comprimentoTotalM: f.totalCm / 100,
    pesoUnitarioKg: 0,
    pesoTotalKg: 0,
    forma: { codigo: 'estriboRetangular', cotas: [], cotasMm: [] },
    chamada: '',
    manual: false,
  };
  return { b, pos };
}

const bbox = (pts: readonly Vec2[]) => {
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
};

const caixaDoLabel = (d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]) => {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
};

const segTocaCaixa = (a: Vec2, b: Vec2, c: { x0: number; x1: number; y0: number; y1: number }, folga = 0): boolean => {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - (c.x0 - folga), c.x1 + folga - a.x, a.y - (c.y0 - folga), c.y1 + folga - a.y];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return false;
      continue;
    }
    const t = q[i]! / p[i]!;
    if (p[i]! < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};

describe('estribo em proporção real e escala desenhada', () => {
  it('10x35, 15x35, 15x15, 12x60 e 30x30: razão real, medida no papel × escala real, nada fora da caixa', () => {
    for (const [larg, alt, escalaEsperada] of [[10, 35, 10], [15, 35, 10], [15, 15, 5], [12, 60, 15], [30, 30, 10]] as const) {
      const { b, pos } = estribo(larg, alt);
      const d = desenharDetalheDobramento(pos, b, 'pt', 'mono')!;
      expect(d.escala, `${larg}x${alt}`).toBe(escalaEsperada);
      expect(d.textoEscala, `${larg}x${alt}`).toBe(`ESC 1:${escalaEsperada}`);
      const forma = d.lista.strokes.find((s) => s.role === 'estribo-corte')!;
      const bb = bbox(forma.pts);
      expect(bb.w / bb.h, `${larg}x${alt} razão`).toBeCloseTo(larg / alt, 2);
      const wPaper = (bb.w * 1000) / d.escala;
      const hPaper = (bb.h * 1000) / d.escala;
      expect(wPaper * d.escala, `${larg}x${alt} largura`).toBeCloseTo(larg * 10, 1);
      expect(hPaper * d.escala, `${larg}x${alt} altura`).toBeCloseTo(alt * 10, 1);
      for (const l of d.lista.labels) {
        const c = caixaDoLabel(d, l);
        expect(c.x0, `${larg}x${alt} ${l.text}`).toBeGreaterThanOrEqual(d.caixa.minX - 1e-6);
        expect(c.x1, `${larg}x${alt} ${l.text}`).toBeLessThanOrEqual(d.caixa.maxX + 1e-6);
        expect(c.y0, `${larg}x${alt} ${l.text}`).toBeGreaterThanOrEqual(d.caixa.minY - 1e-6);
        expect(c.y1, `${larg}x${alt} ${l.text}`).toBeLessThanOrEqual(d.caixa.maxY + 1e-6);
      }
    }
  });

  it('cotas e textos do estribo grande não encostam na forma', () => {
    const problemas: string[] = [];
    for (const [larg, alt] of [[10, 35], [15, 35], [15, 15], [12, 60], [30, 30]] as const) {
      for (const canto of [0, 1, 2, 3] as const) {
        const { b, pos } = estribo(larg, alt, canto);
        const d = desenharDetalheDobramento(pos, b, 'pt', 'mono')!;
        const forma = d.lista.strokes.find((s) => s.role === 'estribo-corte')!;
        const segs: [Vec2, Vec2][] = [];
        for (let i = 0; i + 1 < forma.pts.length; i++) segs.push([forma.pts[i]!, forma.pts[i + 1]!]);
        for (const l of d.lista.labels) {
          const c = caixaDoLabel(d, l);
          for (const [a, bb] of segs) {
            if (segTocaCaixa(a, bb, c, 0)) {
              problemas.push(`${larg}x${alt} c${canto} "${l.text}"`);
              break;
            }
          }
        }
      }
    }
    expect(problemas).toEqual([]);
  });
});
