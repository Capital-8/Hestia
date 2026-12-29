import { describe, expect, it } from 'vitest';
import { posicionarChamadasArmadura, type EntradaPosicaoChamada } from './index.ts';

/**
 * Caixa do texto calculada com a convenção literal da chamada (fonte em mm de papel, 0,62 por caractere e folga de
 * 0,6 mm). Independente do código testado: serve para conferir que nenhum par de textos se sobrepõe.
 */
function caixaTexto(texto: string, escala: number, fontMm: number): { x0: number; y0: number; x1: number; y1: number; hw: number; hh: number } {
  const w = ((texto.length * fontMm * 0.62 + fontMm * 0.6) * escala) / 1000;
  const h = (fontMm * 1.35 * escala) / 1000;
  return { x0: -w / 2, y0: -h / 2, x1: w / 2, y1: h / 2, hw: w / 2, hh: h / 2 };
}

function sobrepoe(
  a: { x: number; y: number },
  ta: string,
  b: { x: number; y: number },
  tb: string,
  escala: number,
  fontMm: number,
): boolean {
  const ca = caixaTexto(ta, escala, fontMm);
  const cb = caixaTexto(tb, escala, fontMm);
  const ax0 = a.x + ca.x0, ax1 = a.x + ca.x1, ay0 = a.y + ca.y0, ay1 = a.y + ca.y1;
  const bx0 = b.x + cb.x0, bx1 = b.x + cb.x1, by0 = b.y + cb.y0, by1 = b.y + cb.y1;
  return ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1;
}

function semSobreposicao(entradas: readonly EntradaPosicaoChamada[], pos: Map<string, { x: number; y: number }>, escala: number, fontMm: number): void {
  for (let i = 0; i < entradas.length; i++) {
    const a = entradas[i]!;
    const pa = pos.get(a.id);
    expect(pa, `posição de ${a.id}`).toBeDefined();
    for (let j = i + 1; j < entradas.length; j++) {
      const b = entradas[j]!;
      const pb = pos.get(b.id);
      expect(pb, `posição de ${b.id}`).toBeDefined();
      expect(
        sobrepoe(pa!, a.texto, pb!, b.texto, escala, fontMm),
        `${escala}: ${a.id} sobrepõe ${b.id}`,
      ).toBe(false);
    }
  }
}

const ESCALAS = [20, 25, 50, 100] as const;
const FONT_MM = 1.6;

describe('posicionamento das chamadas de armadura: 5 cenários sem sobreposição nas escalas 1:20, 1:25, 1:50 e 1:100', () => {
  it('cenário 1: quatro chamadas na mesma âncora', () => {
    for (const escala of ESCALAS) {
      const entradas: EntradaPosicaoChamada[] = [
        { id: 'a', ancora: { x: 0, y: 0 }, texto: '4 N1 ø12,5 C=294' },
        { id: 'b', ancora: { x: 0, y: 0 }, texto: '16 N2 ø5,0 c/20 C=105' },
        { id: 'c', ancora: { x: 0, y: 0 }, texto: '6 N3 ø6,3 c/20 C=494' },
        { id: 'd', ancora: { x: 0, y: 0 }, texto: '34 N2 ø5,0 c/15 C=95' },
      ];
      const pos = posicionarChamadasArmadura(entradas, { escala, fontMm: FONT_MM });
      semSobreposicao(entradas, pos, escala, FONT_MM);
      // Empilhadas em coluna alinhada (mesmo x) com passo fixo.
      const xs = entradas.map((e) => pos.get(e.id)!.x);
      expect(new Set(xs.map((x) => x.toFixed(9))).size).toBe(1);
      const ys = entradas.map((e) => pos.get(e.id)!.y).sort((p, q) => p - q);
      const passo = ys[1]! - ys[0]!;
      expect(passo).toBeGreaterThan(0);
      expect(passo).toBeCloseTo(ys[2]! - ys[1]!, 9);
      expect(passo).toBeCloseTo(ys[3]! - ys[2]!, 9);
    }
  });

  it('cenário 2: dez chamadas na mesma âncora', () => {
    for (const escala of ESCALAS) {
      const entradas: EntradaPosicaoChamada[] = Array.from({ length: 10 }, (_, i) => ({
        id: `t${i}`,
        ancora: { x: 0, y: 0 },
        texto: `${i + 1} N${i + 1} ø${(5 + i * 0.5).toFixed(1).replace('.', ',')} c/${10 + i} C=${100 + i * 37}`,
      }));
      const pos = posicionarChamadasArmadura(entradas, { escala, fontMm: FONT_MM });
      semSobreposicao(entradas, pos, escala, FONT_MM);
    }
  });

  it('cenário 3: aglomerado denso de âncoras diferentes com duas chamadas cada', () => {
    for (const escala of ESCALAS) {
      const entradas: EntradaPosicaoChamada[] = [];
      for (let ix = 0; ix < 3; ix++) {
        for (let iy = 0; iy < 3; iy++) {
          const ancora = { x: ix * 0.05, y: iy * 0.05 };
          entradas.push({ id: `a${ix}_${iy}`, ancora, texto: `4 N${ix + 1} ø12,5 C=${294 + iy}` });
          entradas.push({ id: `b${ix}_${iy}`, ancora, texto: `16 N${iy + 2} ø5,0 c/20 C=${105 + ix}` });
        }
      }
      const pos = posicionarChamadasArmadura(entradas, { escala, fontMm: FONT_MM });
      semSobreposicao(entradas, pos, escala, FONT_MM);
    }
  });

  it('cenário 4: prefere lugar fora da silhueta do concreto quando há espaço', () => {
    for (const escala of ESCALAS) {
      const entradas: EntradaPosicaoChamada[] = Array.from({ length: 6 }, (_, i) => ({
        id: `s${i}`,
        ancora: { x: (i % 3) * 0.2 - 0.2, y: Math.floor(i / 3) * 0.2 - 0.1 },
        texto: `${4 + i} N${i + 1} ø10,0 C=${200 + i * 10}`,
      }));
      const silhueta = { x: 0, y: 0, hw: 1.5, hh: 0.8 };
      const pos = posicionarChamadasArmadura(entradas, { escala, fontMm: FONT_MM, silhuetas: [silhueta] });
      semSobreposicao(entradas, pos, escala, FONT_MM);
      for (const e of entradas) {
        const p = pos.get(e.id)!;
        const c = caixaTexto(e.texto, escala, FONT_MM);
        const dentroX = Math.abs(p.x - silhueta.x) < silhueta.hw + c.hw;
        const dentroY = Math.abs(p.y - silhueta.y) < silhueta.hh + c.hh;
        expect(dentroX && dentroY, `${escala}: ${e.id} deveria sair da silhueta`).toBe(false);
      }
    }
  });

  it('cenário 5: fixa do usuário, obstáculos fixos e automáticas no mesmo ponto', () => {
    for (const escala of ESCALAS) {
      const entradas: EntradaPosicaoChamada[] = [
        { id: 'fixa', ancora: { x: 0, y: 0 }, texto: '10 N3 ø8,0 c/20 C=236', fixa: true, atual: { x: 1, y: 1 } },
        { id: 'a', ancora: { x: 0, y: 0 }, texto: '4 N1 ø12,5 C=294' },
        { id: 'b', ancora: { x: 0, y: 0 }, texto: '16 N2 ø5,0 c/20 C=105' },
        { id: 'b2', ancora: { x: 0, y: 0 }, texto: '16 N2 ø5,0 c/20 C=105' },
      ];
      const m = escala / 1000;
      const obstaculos = [{ x: 0, y: 0, hw: 0.8 * m * 20, hh: 0.15 * m * 20 }];
      const pos = posicionarChamadasArmadura(entradas, { escala, fontMm: FONT_MM, obstaculos });
      expect(pos.get('fixa')).toEqual({ x: 1, y: 1 });
      semSobreposicao(entradas, pos, escala, FONT_MM);
      const fa = caixaTexto('4 N1 ø12,5 C=294', escala, FONT_MM);
      const p = pos.get('a')!;
      const cx0 = p.x + fa.x0, cx1 = p.x + fa.x1, cy0 = p.y + fa.y0, cy1 = p.y + fa.y1;
      const o = obstaculos[0]!;
      expect(cx0 < o.x + o.hw && o.x - o.hw < cx1 && cy0 < o.y + o.hh && o.y - o.hh < cy1).toBe(false);
    }
  });
});
