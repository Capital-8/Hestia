import { describe, expect, it } from 'vitest';
import type { Polygon, Vec2 } from '@hestia/geom';
import type { HatchKind } from '@hestia/model';
import { HATCH_SPACING, hachuraDePrancha, hatchSegments, medidasDaHachura } from './hatch.ts';
import { CODIGO_HACHURA } from './lotesGpu.ts';
import { hachuraCobre } from './rasterSoftware.ts';

const quadrado: Polygon = [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]];
const distAoSegmento = (p: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

describe('hachura de prancha em mm de papel', () => {
  it('as medidas valem no papel: em 1:100 o passo de 1,5 mm é 0,15 m e a linha de 0,09 mm tem piso de 1 px', () => {
    const p = hachuraDePrancha(100);
    expect(p).toEqual({ pitchMm: 1.5, lineMm: 0.09, dotMm: 0.3, escala: 100 });
    const m = medidasDaHachura(p, 50);
    expect(m.espaco).toBeCloseTo(0.15, 12);
    // 0,09 mm × (100/1000) × 50 px/m = 0,45 px → piso de 1 px; ponto: 0,3 mm × 0,1 × 50 = 1,5 px
    expect(m.linhaPx).toBe(1);
    expect(m.pontoPx).toBeCloseTo(1.5, 12);
  });

  it('em 1:50 a linha é de 0,13 mm e engrossa com o zoom acima do piso de 1 px', () => {
    const p = hachuraDePrancha(50);
    expect(p.lineMm).toBe(0.13);
    // 0,13 mm × (50/1000) × 400 px/m = 2,6 px
    expect(medidasDaHachura(p, 400).linhaPx).toBeCloseTo(2.6, 12);
    expect(medidasDaHachura(p, 400).espaco).toBeCloseTo(0.075, 12);
  });

  it('sem papel valem as constantes de tela de sempre', () => {
    expect(medidasDaHachura(undefined, 123)).toEqual({ espaco: HATCH_SPACING, linhaPx: 1, pontoPx: 2 });
  });

  it('o passo do gerador de CPU muda a distância entre as linhas (madeira, passo 0,1: linhas a cada 0,08 m)', () => {
    const segs = hatchSegments(quadrado, 'timber', 0.1);
    const ys = [...new Set(segs.map((s) => Math.round(s.a.y * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(ys.length).toBeGreaterThan(10);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeCloseTo(0.08, 6);
  });

  it('sem o argumento de passo o resultado é o de antes (0,05 m)', () => {
    const a = hatchSegments(quadrado, 'diagonal');
    const b = hatchSegments(quadrado, 'diagonal', HATCH_SPACING);
    expect(a).toEqual(b);
  });
});

describe('o espelho em software do shader concorda com o gerador de CPU (padrões 1 a 9)', () => {
  const kinds: HatchKind[] = ['diagonal', 'cross', 'gesso', 'dots', 'brick', 'concrete', 'timber', 'insulation', 'earth'];
  const zoom = 200;
  const papel = hachuraDePrancha(100);
  const med = medidasDaHachura(papel, zoom);
  const pontoM = med.espaco / 4;

  for (const kind of kinds) {
    it(`${kind}: o meio de cada traço do gerador é coberto, e a grade de pontos de prova concorda em 96% ou mais`, () => {
      const codigo = CODIGO_HACHURA[kind];
      expect(codigo).toBeGreaterThan(0);
      const segs = hatchSegments(quadrado, kind, med.espaco);
      expect(segs.length).toBeGreaterThan(5);
      for (const s of segs) {
        const m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
        expect(hachuraCobre(codigo, m.x, m.y, zoom, 0, med.espaco, med.linhaPx, med.pontoPx, pontoM), `${kind} meio de ${JSON.stringify(s)}`).toBe(true);
      }
      let concordam = 0;
      let total = 0;
      const meiaLinha = (0.5 * med.linhaPx) / zoom;
      const meiaPonto = (0.5 * med.pontoPx) / zoom;
      for (let i = 0; i < 90; i++) {
        for (let j = 0; j < 90; j++) {
          const p = { x: 0.1 + (i * 0.8) / 89 + 0.0013, y: 0.1 + (j * 0.8) / 89 + 0.0007 };
          // distância ao traço mais próximo menos a meia espessura dele: negativa = dentro do traço, positiva = fora
          const folga = Math.min(...segs.map((sg) => distAoSegmento(p, sg.a, sg.b) - (sg.dot ? meiaPonto : meiaLinha)));
          if (Math.abs(folga) < 1.5 * meiaLinha) continue; // margem do traço: aqui os dois modelos podem divergir por arredondamento
          const cpu = folga < 0;
          const gpu = hachuraCobre(codigo, p.x, p.y, zoom, 0, med.espaco, med.linhaPx, med.pontoPx, pontoM);
          total++;
          if (cpu === gpu) concordam++;
        }
      }
      expect(total).toBeGreaterThan(800);
      expect(concordam / total).toBeGreaterThanOrEqual(0.96);
    });
  }
});
