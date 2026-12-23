import { describe, expect, it } from 'vitest';
import { DETALHES_PREVENTIVO, definicaoDoDetalhePreventivo, type DetalhePreventivoId } from '@hestia/model';
import { desenhoDoDetalhe } from './detalhes.ts';
import { larguraTexto } from './desenho.ts';

type Caixa = { x0: number; y0: number; x1: number; y1: number; texto: string };
type Pt = { x: number; y: number };

function caixas(d: ReturnType<typeof desenhoDoDetalhe>): Caixa[] {
  return d.out.texts.map((t) => {
    const w = larguraTexto(t.text, t.sizeMm);
    const rad = ((t.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const xIni = t.center ? -w / 2 : 0;
    const xFim = t.center ? w / 2 : w;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [lx, ly] of [[xIni, 0], [xFim, 0], [xIni, t.sizeMm], [xFim, t.sizeMm]] as const) {
      xs.push(t.at.x + lx * cos - ly * sin);
      ys.push(t.at.y + lx * sin + ly * cos);
    }
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), texto: t.text };
  });
}

const sobrepoe = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;

function segmentoToca(a: Pt, b: Pt, c: Caixa): boolean {
  for (let i = 0; i <= 400; i++) {
    const u = i / 400;
    const x = a.x + (b.x - a.x) * u;
    const y = a.y + (b.y - a.y) * u;
    if (x >= c.x0 - 0.05 && x <= c.x1 + 0.05 && y >= c.y0 - 0.05 && y <= c.y1 + 0.05) return true;
  }
  return false;
}

const desenho = (id: DetalhePreventivoId, lang: 'pt' | 'en' | 'de' = 'pt'): ReturnType<typeof desenhoDoDetalhe> => {
  const escala = definicaoDoDetalhePreventivo(id).escala;
  return desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: id }, escala, lang, ',');
};

describe('A-111: textos sem texto em cima e sem linha atravessando', () => {
  it('nenhum detalhe tem um texto sobre outro (todos os idiomas verificados)', () => {
    for (const def of DETALHES_PREVENTIVO) {
      const d = desenho(def.id);
      const bs = caixas(d);
      for (let i = 0; i < bs.length; i++) {
        for (let j = i + 1; j < bs.length; j++) {
          expect(sobrepoe(bs[i]!, bs[j]!), `${def.id}: "${bs[i]!.texto}" x "${bs[j]!.texto}"`).toBe(false);
        }
      }
    }
  });

  it('placas-altura: Placa de saída e Bloco de emergência não se cruzam e a cota de 16 cm não é riscada', () => {
    const d = desenho('placas-altura');
    const bs = caixas(d);
    const placa = bs.find((b) => b.texto === 'Placa de saída')!;
    const bloco = bs.find((b) => b.texto === 'Bloco de emergência')!;
    expect(sobrepoe(placa, bloco)).toBe(false);
    const cota = bs.find((b) => b.texto === '16 cm')!;
    const riscos = d.out.paths.flatMap((s) => {
      const achados: string[] = [];
      for (let k = 0; k + 1 < s.pts.length; k++) if (segmentoToca(s.pts[k]!, s.pts[k + 1]!, cota)) achados.push(`w=${s.widthMm}`);
      return achados;
    });
    expect(riscos).toEqual([]);
  });

  it('registro-recalque: Adaptador não é riscado pelo piso, Curva não cobre 40 cm e a cota de 15 cm fica livre', () => {
    const d = desenho('registro-recalque');
    const bs = caixas(d);
    const adaptador = bs.find((b) => b.texto === 'Adaptador com tampão')!;
    const curva = bs.find((b) => b.texto === 'Curva 90°')!;
    const cota40 = bs.find((b) => b.texto === '40 cm')!;
    const cota15 = bs.find((b) => b.texto === '15 cm')!;
    expect(sobrepoe(curva, cota40)).toBe(false);
    for (const alvo of [adaptador, cota15]) {
      const riscos = d.out.paths.flatMap((s) => {
        const achados: string[] = [];
        for (let k = 0; k + 1 < s.pts.length; k++) if (segmentoToca(s.pts[k]!, s.pts[k + 1]!, alvo)) achados.push(`w=${s.widthMm}`);
        return achados;
      });
      expect(riscos, alvo.texto).toEqual([]);
    }
  });
});
