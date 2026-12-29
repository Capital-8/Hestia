import { SHEET_PAPER_MM, type SheetSize } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  distribuirVistas,
  type FolhaEntrada,
  type RetanguloMm,
  type VistaDistribuivel,
} from './distribuidorVistas.ts';

const FORMATOS: readonly SheetSize[] = ['A4', 'A3', 'A2', 'A1', 'A0'];
const MARGEM = 10;
const ESCALA = 50;

const vista = (id: string, elemento: string, w: number, h: number): VistaDistribuivel => ({
  id,
  tipo: 'outra',
  elemento,
  w,
  h,
  escala: ESCALA,
  escalavel: false,
});

function folha(formato: SheetSize): { entrada: FolhaEntrada; W: number; H: number; selo: RetanguloMm } {
  const base = SHEET_PAPER_MM[formato];
  const W = base.h;
  const H = base.w;
  const selo: RetanguloMm = { x: W - MARGEM - 120, y: MARGEM, w: 120, h: 44 };
  return { entrada: { formato, orientacao: 'landscape', margem: MARGEM, selo }, W, H, selo };
}

const sobrepoe = (a: RetanguloMm, b: RetanguloMm): boolean =>
  a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

const VISTAS: readonly VistaDistribuivel[] = Array.from({ length: 16 }, (_, i) => {
  const elemento = `E${Math.floor(i / 2)}`;
  return vista(`v${i}`, elemento, 62 + (i % 4) * 11, 34 + (i % 3) * 12);
});

describe('distribuidor de vistas: blocos compactos por elemento', () => {
  it.each(FORMATOS)('em %s encaixa todas as vistas, sem sobreposição, sem invadir margens nem selo e sem perder bloco', (formato) => {
    const { entrada, W, H, selo } = folha(formato);
    const r = distribuirVistas(VISTAS, entrada, { blocosCompactos: true });
    expect(r.folhas.length).toBeGreaterThanOrEqual(1);
    expect(r.vistas.map((v) => v.id).sort()).toEqual(VISTAS.map((v) => v.id).sort());
    expect(r.vistas).toHaveLength(VISTAS.length);

    const caixa = new Map(VISTAS.map((v) => [v.id, v]));
    for (const f of r.folhas) {
      expect(f.vistas.length).toBeGreaterThan(0);
      for (let i = 0; i < f.vistas.length; i++) {
        const a = f.vistas[i]!;
        const original = caixa.get(a.id)!;
        // A escala do projeto é preservada (o desenho em papel não encolhe).
        expect(a.escala).toBe(ESCALA);
        expect(a.w).toBeCloseTo(original.w, 6);
        expect(a.h).toBeCloseTo(original.h, 6);
        expect(a.x, a.id).toBeGreaterThanOrEqual(MARGEM - 1e-6);
        expect(a.y, a.id).toBeGreaterThanOrEqual(MARGEM - 1e-6);
        expect(a.x + a.w, a.id).toBeLessThanOrEqual(W - MARGEM + 1e-6);
        expect(a.y + a.h, a.id).toBeLessThanOrEqual(H - MARGEM + 1e-6);
        const r1: RetanguloMm = { x: a.x, y: a.y, w: a.w, h: a.h };
        expect(sobrepoe(r1, selo), `${a.id} sobre o selo`).toBe(false);
        for (let j = i + 1; j < f.vistas.length; j++) {
          const b = f.vistas[j]!;
          expect(sobrepoe(r1, { x: b.x, y: b.y, w: b.w, h: b.h }), `${a.id} × ${b.id}`).toBe(false);
        }
      }
    }

    // Cada elemento (suas vistas) fica inteiro numa folha só.
    for (const elemento of new Set(VISTAS.map((v) => v.elemento))) {
      const folhasDoElemento = new Set(r.vistas.filter((v) => v.elemento === elemento).map((v) => v.folha));
      expect(folhasDoElemento.size, elemento).toBe(1);
    }
  });

  it.each(FORMATOS)('em %s as vistas de cada elemento ficam juntas, sem se espalhar pela folha', (formato) => {
    const { entrada } = folha(formato);
    const r = distribuirVistas(VISTAS, entrada, { blocosCompactos: true });
    // Vizinhas: separadas por no máximo a folga entre vistas da folha (8 mm) na horizontal e na vertical.
    const vizinhas = (a: RetanguloMm, b: RetanguloMm): boolean =>
      sobrepoe({ x: a.x - 4.01, y: a.y - 4.01, w: a.w + 8.02, h: a.h + 8.02 }, { x: b.x - 4.01, y: b.y - 4.01, w: b.w + 8.02, h: b.h + 8.02 });
    for (const elemento of new Set(VISTAS.map((v) => v.elemento))) {
      const soltas = r.vistas.filter((v) => v.elemento === elemento);
      const grupo = [soltas.shift()!];
      for (let i = 0; i < grupo.length; i++) {
        for (let j = soltas.length - 1; j >= 0; j--) {
          if (vizinhas(grupo[i]!, soltas[j]!)) grupo.push(...soltas.splice(j, 1));
        }
      }
      expect(soltas.map((v) => v.id), `${elemento} partido`).toEqual([]);
    }
  });

  it('é determinístico e devolve a mesma distribuição para a mesma entrada', () => {
    const { entrada } = folha('A1');
    const a = distribuirVistas(VISTAS, entrada, { blocosCompactos: true });
    const b = distribuirVistas(VISTAS.map((v) => ({ ...v })), entrada, { blocosCompactos: true });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
