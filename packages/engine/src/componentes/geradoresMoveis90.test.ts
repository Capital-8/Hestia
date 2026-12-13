import { familiaDaBiblioteca, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Formas dos geradores de móveis (0.2.9, meta de 90 %): cadeira em X sem interpenetração, mesa oval de tampo elíptico,
 * cortina de pano caído (pregas macias, barra no piso ou com folga) e almofada com vivo dentro da caixa nominal.
 */

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

function resolver(fam: string, tipo: string | undefined, valores: Record<string, Valor> = {}): ReturnType<typeof resolverFamilia> {
  const f = familiaDaBiblioteca(fam)!;
  const r = resolverFamilia(f, { ...(tipo === undefined ? {} : { tipoId: tipo }), valores, biblioteca });
  expect(r.erros).toEqual([]);
  return r;
}

interface Caixa { min: number[]; max: number[] }

function caixaDoCorpo(r: ReturnType<typeof resolverFamilia>, id: string): Caixa {
  const corpos = (r.corpos ?? []).filter((c) => c.id === id);
  expect(corpos.length).toBeGreaterThan(0);
  const m = malhaDosCorpos(corpos).solidas;
  const c: Caixa = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
  for (let v = 0; v < m.positions.length / 3; v++) {
    for (let a = 0; a < 3; a++) {
      c.min[a] = Math.min(c.min[a]!, m.positions[v * 3 + a]!);
      c.max[a] = Math.max(c.max[a]!, m.positions[v * 3 + a]!);
    }
  }
  return c;
}

describe('cadeira em X: barras lado a lado, sem interpenetração', () => {
  const r = resolver('fam_gerador_cadeira', 'cadeira_jantar', { pernas: 'emX', encosto: 'vazado' });
  for (const lado of ['E', 'D']) {
    it(`as duas barras do lado ${lado} ocupam faixas de x disjuntas (meia espessura cada) e o parafuso atravessa ambas`, () => {
      const a = caixaDoCorpo(r, `pernaX${lado}1`);
      const b = caixaDoCorpo(r, `pernaX${lado}2`);
      const [baixo, alto] = a.min[0]! < b.min[0]! ? [a, b] : [b, a];
      expect(baixo.max[0]!).toBeLessThanOrEqual(alto.min[0]! + 1e-6);
      // Meia espessura (20 mm) cada uma.
      expect(a.max[0]! - a.min[0]!).toBeCloseTo(0.02, 3);
      const pivo = caixaDoCorpo(r, `pivo${lado}`);
      expect(pivo.min[0]!).toBeLessThan(baixo.min[0]! + 1e-6);
      expect(pivo.max[0]!).toBeGreaterThan(alto.max[0]! - 1e-6);
    });
  }
  it('as barras ficam dentro da largura da perna (40 mm) do trilho e da sapata', () => {
    const t = caixaDoCorpo(r, 'trilhoECorpo');
    for (const id of ['pernaXE1', 'pernaXE2']) {
      const b = caixaDoCorpo(r, id);
      expect(b.min[0]!).toBeGreaterThanOrEqual(t.min[0]! - 1e-6);
      expect(b.max[0]!).toBeLessThanOrEqual(t.max[0]! + 1e-6);
    }
  });
});

describe('mesa oval: tampo elíptico verdadeiro', () => {
  const r = resolver('fam_gerador_mesa', 'mesa_oval');
  it('o contorno é uma elipse (cada ponto satisfaz a equação) e não uma pista de pontas retas', () => {
    const f = familiaDaBiblioteca('fam_gerador_mesa')!;
    const peca = f.pecas.find((p) => p.id === 'tampoOval')!;
    const c = peca.contorno as { tipo: string; pontos: Array<[string, string]> };
    expect(c.pontos.length).toBeGreaterThanOrEqual(72);
    const L = 1.8, P = 1.0;
    // Os pontos vêm como expressões ("L * u"): avalia só a forma, com u em [0, 1].
    const num = (e: string, dim: number): number => {
      const m = /^(?:L|P) \* ([0-9.]+)$/.exec(e);
      return m ? dim * Number(m[1]) : e === 'L' || e === 'P' ? dim : e === '0' ? 0 : NaN;
    };
    for (const [ex, ey] of c.pontos) {
      const x = num(ex, L), y = num(ey, P);
      expect(Number.isNaN(x) || Number.isNaN(y)).toBe(false);
      const e = ((x - L / 2) / (L / 2)) ** 2 + ((y - P / 2) / (P / 2)) ** 2;
      expect(e).toBeCloseTo(1, 3);
    }
  });
  it('o tampo em 3D tem a caixa nominal L × P e a base é de pernas e avental', () => {
    const t = caixaDoCorpo(r, 'tampoOvalCorpo');
    expect(t.max[0]! - t.min[0]!).toBeCloseTo(1.8, 2);
    expect(t.max[1]! - t.min[1]!).toBeCloseTo(1.0, 2);
    expect((r.corpos ?? []).some((c) => c.id === 'aventalFCorpo')).toBe(true);
  });
});

describe('cortina: pano caído', () => {
  it('o material vem da biblioteca única (voil, blackout, linho)', () => {
    const f = familiaDaBiblioteca('fam_gerador_cortina')!;
    const mat = (tipo: string, acab: string): string | null => {
      const r = resolver('fam_gerador_cortina', undefined, { tipo, acab });
      return (r.corpos ?? []).find((c) => c.id === 'folhaEsq' || c.id === 'pilhaEsq')!.material;
    };
    expect(mat('voil', 'comp_tecido_voil')).toBe('comp_tecido_voil');
    expect(mat('blackout', 'comp_tecido_blackout')).toBe('comp_tecido_blackout');
    expect(mat('linho', 'comp_tecido_linho')).toBe('comp_tecido_linho');
    // Tipos prontos trazem o tecido certo.
    for (const [t, m] of [['voil_aberta', 'comp_tecido_voil'], ['blackout_fechada', 'comp_tecido_blackout'], ['linho_aberta', 'comp_tecido_linho']] as const) {
      expect((resolver('fam_gerador_cortina', t).corpos ?? []).find((c) => c.id === 'folhaEsq' || c.id === 'pilhaEsq')!.material).toBe(m);
    }
    expect(f.corpos?.find((c) => c.id === 'folhaEsq')?.forma.tipo).toBe('malha');
  });
  it('fechada, a folha ocupa o vão todo; aberta, junta-se numa pilha estreita e mais funda', () => {
    const fechada = caixaDoCorpo(resolver('fam_gerador_cortina', undefined, { abertura: 0 }), 'folhaEsq');
    // Totalmente aberta, o pano vira a malha própria da pilha: poucas pregas fundas e sobrepostas.
    const aberta = caixaDoCorpo(resolver('fam_gerador_cortina', undefined, { abertura: 1 }), 'pilhaEsq');
    expect(aberta.max[0]! - aberta.min[0]!).toBeLessThan((fechada.max[0]! - fechada.min[0]!) * 0.4);
    expect(aberta.max[1]! - aberta.min[1]!).toBeGreaterThan(0.1);
    expect((resolver('fam_gerador_cortina', undefined, { abertura: 1 }).corpos ?? []).some((c) => c.id === 'folhaEsq')).toBe(false);
    expect((resolver('fam_gerador_cortina', undefined, { abertura: 0.4 }).corpos ?? []).some((c) => c.id === 'pilhaEsq')).toBe(false);
  });
  it('a barra fica a 15 mm do piso (ou sobre o peitoril) e o pano pende 4 mm abaixo da altura do trilho', () => {
    const piso = caixaDoCorpo(resolver('fam_gerador_cortina', undefined, {}), 'folhaEsq');
    expect(piso.min[2]!).toBeGreaterThanOrEqual(0.015 - 1e-6);
    expect(piso.min[2]!).toBeLessThan(0.015 + 0.08);
    expect(piso.max[2]!).toBeCloseTo(2.496, 3);
    const peit = caixaDoCorpo(resolver('fam_gerador_cortina', 'linho_peitoril', {}), 'folhaEsq');
    expect(peit.min[2]!).toBeGreaterThanOrEqual(0.925 - 1e-6);
  });
  it('o trilho tem alma, abas e tampas; o varão tem ponteiras, anéis e suportes de parede', () => {
    const t = resolver('fam_gerador_cortina', undefined, { suporte: 'trilho' });
    const ids = (t.corpos ?? []).map((c) => c.id);
    for (const id of ['trilhoAlma', 'trilhoAbaF', 'trilhoAbaT', 'trilhoTampaE', 'trilhoTampaD', 'placa1', 'braco1']) expect(ids).toContain(id);
    const v = resolver('fam_gerador_cortina', undefined, { suporte: 'varao' });
    const idv = (v.corpos ?? []).map((c) => c.id);
    for (const id of ['varaoCorpo', 'ponteiraE', 'ponteiraD', 'colar1v']) expect(idv).toContain(id);
    expect(idv.some((id) => id.startsWith('anelEsq'))).toBe(true);
    // Janela larga ganha suporte intermediário.
    const larga = resolver('fam_gerador_cortina', undefined, { L: 3600 });
    expect((larga.corpos ?? []).map((c) => c.id)).toContain('placa3');
  });
});

describe('almofada com vivo', () => {
  it('cabe exatamente na caixa nominal e o cordão não passa dela', () => {
    const r = resolver('fam_gerador_travesseiro', 'almofada_45x45');
    const c = caixaDoCorpo(r, 'almofadaEstofada');
    expect(c.max[0]! - c.min[0]!).toBeCloseTo(0.45, 2);
    expect(c.max[1]! - c.min[1]!).toBeCloseTo(0.45, 2);
    expect(c.max[2]! - c.min[2]!).toBeLessThanOrEqual(0.15 + 1e-6);
    expect(c.max[2]! - c.min[2]!).toBeGreaterThan(0.12);
  });
});

describe('sofá: uma almofada de encosto por assento, todas iguais', () => {
  const nomes = (r: ReturnType<typeof resolverFamilia>): string[] => (r.corpos ?? []).filter((c) => c.id === 'almofadaEncosto').map((c) => c.nome);
  it('sofá de 2, 3 e 4 lugares tem uma almofada solta por lugar, de mesmo tamanho', () => {
    for (const n of [2, 3, 4]) {
      const r = resolver('fam_gerador_sofa', undefined, { lugares: n, L: 600 * n + 400 });
      expect(nomes(r)).toHaveLength(n);
      const caixas = (r.corpos ?? []).filter((c) => c.id === 'almofadaEncosto').map((c) => {
        const m = malhaDosCorpos([c]).solidas;
        let min = 1e9, max = -1e9;
        for (let v = 0; v < m.positions.length / 3; v++) { min = Math.min(min, m.positions[v * 3]!); max = Math.max(max, m.positions[v * 3]!); }
        return max - min;
      });
      for (const w of caixas) expect(w).toBeCloseTo(caixas[0]!, 3);
    }
  });
  it('poltrona tem uma; no capitonê o encosto trabalhado dispensa as soltas; os braços têm coxim e vivo', () => {
    expect(nomes(resolver('fam_gerador_poltrona', 'poltrona_padrao'))).toHaveLength(1);
    expect(nomes(resolver('fam_gerador_sofa', 'sofa_capitone'))).toHaveLength(0);
    const ids = (resolver('fam_gerador_sofa', 'sofa3').corpos ?? []).map((c) => c.id);
    for (const id of ['coximBracoE', 'coximBracoD', 'vivoBracoE', 'vivoBracoD']) expect(ids).toContain(id);
  });
});
