import { describe, expect, it } from 'vitest';
import { SHEET_PAPER_MM, type SheetSize } from '@hestia/model';
import {
  distribuirVistas,
  ESCALAS_PADRAO_DISTRIBUICAO,
  type FolhaEntrada,
  type ResultadoDistribuicao,
  type RetanguloMm,
  type VistaDistribuivel,
} from './distribuidorVistas.ts';

const SELO: RetanguloMm = { x: 831 - 120, y: 10, w: 120, h: 44 };

const folhaA1 = (extra: Partial<FolhaEntrada> = {}): FolhaEntrada => ({
  formato: 'A1',
  orientacao: 'landscape',
  margem: 10,
  selo: SELO,
  ...extra,
});

const vista = (over: Partial<VistaDistribuivel> & Pick<VistaDistribuivel, 'id' | 'w' | 'h'>): VistaDistribuivel => ({
  tipo: 'elevacao',
  escala: 100,
  ...over,
});


function conferirRegras(r: ResultadoDistribuicao, folha: FolhaEntrada = folhaA1()): void {
  const formato = (folha.formato ?? 'A1') as SheetSize;
  const orientacao = folha.orientacao ?? 'landscape';
  const base = SHEET_PAPER_MM[formato];
  const W = orientacao === 'landscape' ? base.h : base.w;
  const H = orientacao === 'landscape' ? base.w : base.h;
  const m = folha.margem ?? 10;
  const selo: RetanguloMm | null = folha.selo === null ? null : ((folha.selo as RetanguloMm | undefined) ?? { x: W - m - 120, y: m, w: 120, h: 44 });
  expect(r.folhas.length).toBeGreaterThanOrEqual(1);
  expect(r.vistas).toHaveLength(r.folhas.reduce((s, f) => s + f.vistas.length, 0));
  for (const f of r.folhas) {
    for (let i = 0; i < f.vistas.length; i++) {
      const a = f.vistas[i]!;
      expect(a.x, a.id).toBeGreaterThanOrEqual(m - 1e-6);
      expect(a.y, a.id).toBeGreaterThanOrEqual(m - 1e-6);
      expect(a.x + a.w, a.id).toBeLessThanOrEqual(W - m + 1e-6);
      expect(a.y + a.h, a.id).toBeLessThanOrEqual(H - m + 1e-6);
      if (selo) {
        const sobrepoeSelo = a.x < selo.x + selo.w - 1e-6 && selo.x < a.x + a.w - 1e-6
          && a.y < selo.y + selo.h - 1e-6 && selo.y < a.y + a.h - 1e-6;
        expect(sobrepoeSelo, `${a.id} sobre o selo`).toBe(false);
      }
      for (let j = i + 1; j < f.vistas.length; j++) {
        const b = f.vistas[j]!;
        const sobrepoe = a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6
          && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
        expect(sobrepoe, `${a.id}×${b.id}`).toBe(false);
      }
    }
  }
}

describe('distribuidor de vistas: regras geométricas e escala', () => {
  it('usa a maior escala padrão em que tudo cabe e ocupa ≥ 55% da área útil', () => {
    const vistas = [
      vista({ id: 'e1', tipo: 'elevacao', elemento: 'V1', w: 120, h: 250 }),
      vista({ id: 'c1', tipo: 'corte', elemento: 'V1', w: 120, h: 250 }),
      vista({ id: 'p1', tipo: 'planta', elemento: 'S1', w: 120, h: 250 }),
    ];
    const r = distribuirVistas(vistas, folhaA1());
    conferirRegras(r);
    expect(r.folhas).toHaveLength(1);
    // A 1:50 (1:100 × 2) as três cabem (240×500 cada, lado a lado); a 1:25 (×4) passaria da altura útil.
    expect(r.escala).toBe(50);
    for (const v of r.vistas) expect(v.escala).toBe(50);
    expect(r.ocupacao).toBeGreaterThanOrEqual(0.55);
    expect(r.folhas[0]!.ocupacao).toBeGreaterThanOrEqual(0.55);
  });

  it('elevação e cortes do mesmo elemento ficam agrupados e alinhados na mesma linha', () => {
    const r = distribuirVistas(
      [
        vista({ id: 'e', tipo: 'elevacao', elemento: 'V1', w: 40, h: 30 }),
        vista({ id: 'p', tipo: 'planta', elemento: 'S1', w: 30, h: 30 }),
        vista({ id: 'c', tipo: 'corte', elemento: 'V1', w: 25, h: 30 }),
      ],
      { formato: 'A3', orientacao: 'landscape', margem: 10, selo: null },
    );
    conferirRegras(r, { formato: 'A3', orientacao: 'landscape', margem: 10, selo: null });
    const e = r.vistas.find((v) => v.id === 'e')!;
    const c = r.vistas.find((v) => v.id === 'c')!;
    const p = r.vistas.find((v) => v.id === 'p')!;
    expect(e.y).toBeCloseTo(c.y, 6);
    expect(e.y + e.h).toBeCloseTo(c.y + c.h, 6);
    expect(c.x - (e.x + e.w)).toBeCloseTo(8, 6);
    expect(p.y + p.h).toBeCloseTo(e.y + e.h, 6);
  });

  it('cinco tabelas longas ficam em colunas, alinhadas pelo topo e aproveitando a altura', () => {
    const tabelas: VistaDistribuivel[] = Array.from({ length: 5 }, (_, i) =>
      vista({ id: `t${i}`, tipo: 'tabela', elemento: `E${i}`, w: 150, h: 500 }),
    );
    const r = distribuirVistas(tabelas, folhaA1());
    conferirRegras(r);
    expect(r.folhas).toHaveLength(1);
    expect(r.vistas).toHaveLength(5);
    // Cinco colunas lado a lado, todas encostadas no topo da área útil e na altura total disponível.
    const ys = r.vistas.map((v) => Math.round((v.y + v.h) * 1000) / 1000);
    expect(new Set(ys).size).toBe(1);
    expect(ys[0]).toBeGreaterThan(580);
    const xs = r.vistas.map((v) => Math.round(v.x * 1000) / 1000).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(150 + 8 - 1e-6);
    expect(r.ocupacao).toBeGreaterThanOrEqual(0.55);
    for (const v of r.vistas) expect(v.escala).toBe(100);
  });

  it('tabelas ficam à direita dos desenhos quando há largura e abaixo quando não há', () => {
    const comDesenho = distribuirVistas(
      [
        vista({ id: 'd', tipo: 'elevacao', elemento: 'V1', w: 120, h: 100 }),
        vista({ id: 't', tipo: 'tabela', elemento: 'V1', w: 80, h: 60 }),
      ],
      { formato: 'A1', orientacao: 'landscape', margem: 10, selo: SELO },
    );
    conferirRegras(comDesenho);
    const d = comDesenho.vistas.find((v) => v.id === 'd')!;
    const t = comDesenho.vistas.find((v) => v.id === 't')!;
    expect(t.x).toBeGreaterThanOrEqual(d.x + d.w);

    const semLargura = distribuirVistas(
      [
        vista({ id: 'd', tipo: 'elevacao', elemento: 'V1', w: 250, h: 100 }),
        vista({ id: 't', tipo: 'tabela', elemento: 'V1', w: 110, h: 60 }),
      ],
      { formato: 'A4', orientacao: 'landscape', margem: 10, selo: null },
    );
    conferirRegras(semLargura, { formato: 'A4', orientacao: 'landscape', margem: 10, selo: null });
    const d2 = semLargura.vistas.find((v) => v.id === 'd')!;
    const t2 = semLargura.vistas.find((v) => v.id === 't')!;
    expect(t2.y + t2.h).toBeLessThanOrEqual(d2.y + 1e-6);
  });

  it('legendas ficam junto ao selo, sem cobri-lo', () => {
    const r = distribuirVistas(
      [
        vista({ id: 'd', tipo: 'elevacao', elemento: 'V1', w: 100, h: 80 }),
        vista({ id: 'l1', tipo: 'legenda', w: 60, h: 20 }),
        vista({ id: 'l2', tipo: 'legenda', w: 50, h: 15 }),
      ],
      folhaA1(),
    );
    conferirRegras(r);
    const l1 = r.vistas.find((v) => v.id === 'l1')!;
    const l2 = r.vistas.find((v) => v.id === 'l2')!;
    expect(l1.x + l1.w).toBeLessThanOrEqual(831 + 1e-6);
    expect(l1.x).toBeGreaterThan(SELO.x - 1);
    expect(l1.y).toBeGreaterThanOrEqual(SELO.y + SELO.h - 1e-6);
    expect(l2.y).toBeGreaterThanOrEqual(l1.y + l1.h - 1e-6);
  });

  it('a mesma entrada devolve sempre o mesmo resultado (ordem estável)', () => {
    const vistas = Array.from({ length: 12 }, (_, i) =>
      vista({ id: `v${i}`, tipo: (['elevacao', 'corte', 'planta', 'tabela', 'gancho'] as const)[i % 5]!, elemento: `E${i % 4}`, w: 35 + (i % 3) * 10, h: 25 + (i % 4) * 8 }),
    );
    const a = distribuirVistas(vistas, folhaA1());
    const b = distribuirVistas(vistas.map((v) => ({ ...v })), folhaA1());
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(a.vistas.map((v) => v.id)).toEqual(vistas.map((v) => v.id));
  });

  it('mantém a legibilidade mínima do texto (≥ 1,8 mm) e divide em folhas em vez de miudar demais', () => {
    // Texto de 0,5 mm em 1:50: só 1:5 (5 mm) e 1:10 (2,5 mm) ficam legíveis; 1:20 cairia para 1,25 mm.
    // Na A4 cada vista em 1:10 ocupa 200×150 mm (não cabem duas juntas); o distribuidor prefere dividir em folhas.
    const folha: FolhaEntrada = { formato: 'A4', orientacao: 'landscape', margem: 10, selo: null };
    const vistas = [
      vista({ id: 'a', w: 40, h: 30, escala: 50, textoMm: 0.5 }),
      vista({ id: 'b', tipo: 'corte', w: 40, h: 30, escala: 50, textoMm: 0.5 }),
    ];
    const r = distribuirVistas(vistas, folha);
    conferirRegras(r, folha);
    expect(r.escala).toBe(10);
    expect(r.folhas).toHaveLength(2);
    for (const v of r.vistas) expect(v.escala).toBe(10);
  });
});

describe('distribuidor de vistas: formatos A4–A0 e divisão em folhas', () => {
  it.each(['A4', 'A3', 'A2', 'A1', 'A0'] as const)('distribui dentro da margem e fora do selo em %s', (formato) => {
    const base = SHEET_PAPER_MM[formato];
    const W = base.h;
    const m = 10;
    const selo: RetanguloMm = { x: W - m - 120, y: m, w: 120, h: 44 };
    const folha: FolhaEntrada = { formato, orientacao: 'landscape', margem: m, selo };
    const vistas = [
      vista({ id: 'a', tipo: 'elevacao', elemento: 'A', w: 80, h: 60 }),
      vista({ id: 'b', tipo: 'corte', elemento: 'A', w: 50, h: 40 }),
      vista({ id: 'c', tipo: 'planta', elemento: 'B', w: 70, h: 50 }),
    ];
    const r = distribuirVistas(vistas, folha);
    conferirRegras(r, folha);
    expect(r.folhas).toHaveLength(1);
    expect(r.vistas).toHaveLength(3);
    expect(ESCALAS_PADRAO_DISTRIBUICAO).toContain(r.escala);
  });

  it('divide em folhas A-101, A-102... quando há 25 pilares e não cabe em nenhuma escala', () => {
    const vistas: VistaDistribuivel[] = [];
    for (let i = 0; i < 25; i++) {
      vistas.push(vista({ id: `p${i}-elev`, tipo: 'elevacao', elemento: `P${i}`, w: 120, h: 160 }));
      vistas.push(vista({ id: `p${i}-sec`, tipo: 'corte', elemento: `P${i}`, w: 60, h: 60 }));
    }
    const r = distribuirVistas(vistas, folhaA1());
    conferirRegras(r);
    expect(r.folhas.length).toBeGreaterThanOrEqual(2);
    expect(r.escala).toBe(100);
    expect(r.folhas.map((f) => f.numero)).toEqual(r.folhas.map((_, i) => `A-${101 + i}`));
    expect(r.vistas).toHaveLength(50);
    // Cada pilar (elevação + corte) fica inteiro na mesma folha.
    for (let i = 0; i < 25; i++) {
      const a = r.vistas.find((v) => v.id === `p${i}-elev`)!;
      const b = r.vistas.find((v) => v.id === `p${i}-sec`)!;
      expect(a.folha).toBe(b.folha);
    }
  });
});

describe('distribuidor de vistas: desempenho', () => {
  it('distribui 400 vistas em menos de 100 ms', () => {
    const vistas: VistaDistribuivel[] = [];
    for (let i = 0; i < 200; i++) {
      vistas.push(vista({ id: `v${i}-a`, tipo: 'elevacao', elemento: `E${i}`, w: 20, h: 15 }));
      vistas.push(vista({ id: `v${i}-b`, tipo: 'corte', elemento: `E${i}`, w: 12, h: 10 }));
    }
    // Aquece o JIT uma vez e mede a distribuição real.
    distribuirVistas(vistas.slice(0, 20), folhaA1());
    const t0 = performance.now();
    const r = distribuirVistas(vistas, folhaA1());
    const dt = performance.now() - t0;
    expect(r.vistas).toHaveLength(400);
    conferirRegras(r);
    console.log(`[fluidez] distribuidor 400 vistas: ${dt.toFixed(2)} ms, folhas ${r.folhas.length}, escala 1:${r.escala}`);
    expect(dt).toBeLessThan(100);
  });
});

describe('distribuidor de vistas: obstáculos que ocupam a largura toda no topo da folha', () => {
  it('a vista desce para baixo do obstáculo em vez de falhar com "não cabe" (folha A3 com detalhe já colocado)', () => {
    const folha: FolhaEntrada = {
      larguraMm: 420,
      alturaMm: 297,
      margem: 10,
      selo: { x: 290, y: 10, w: 120, h: 44 },
      obstaculos: [{ x: 10, y: 238.2, w: 382.8, h: 48.8 }, { x: 10, y: 181.4, w: 48.456, h: 48.8 }],
    };
    const r = distribuirVistas(
      [
        vista({ id: 'a', tipo: 'elevacao', w: 168.4, h: 45.9, escala: 50, dimensoes: { 50: { w: 168.4, h: 45.9 }, 100: { w: 89.2, h: 37.7 } } }),
        vista({ id: 'b', tipo: 'corte', w: 48.5, h: 62.3, escala: 25, dimensoes: { 25: { w: 48.5, h: 62.3 }, 50: { w: 30, h: 40 } } }),
      ],
      folha,
    );
    expect(r.folhas).toHaveLength(1);
    for (const v of r.vistas) {
      for (const o of folha.obstaculos!) {
        const sobrepoe = v.x < o.x + o.w && o.x < v.x + v.w && v.y < o.y + o.h && o.y < v.y + v.h;
        expect(sobrepoe, `${v.id} sobre obstáculo`).toBe(false);
      }
    }
  });
});
