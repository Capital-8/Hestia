import { familiaDaBiblioteca, validarFamilia, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import type { ResolucaoFamilia } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Energia solar fotovoltaica: o módulo tem a medida da ficha, o arranjo cresce com as colunas e as fileiras, a série tem duas
 * pontas MC4 na borda de baixo e o inversor tem entrada CC, saída CA, comunicação e terra embaixo.
 */

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`sem família ${id}`);
  return f;
};
const resolver = (f: Familia, tipoId?: string, valores: Record<string, Valor> = {}): ResolucaoFamilia =>
  resolverFamilia(f, { ...(tipoId ? { tipoId } : {}), valores, biblioteca: familiaDaBiblioteca });

/** Caixa (mm) da malha dos corpos que passam em `filtro`. */
function caixa(r: ResolucaoFamilia, filtro: (id: string) => boolean = () => true): { min: number[]; max: number[] } {
  const p = malhaDosCorpos((r.corpos ?? []).filter((c) => filtro(c.id))).solidas.positions;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  p.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3]!, v * 1000);
    max[i % 3] = Math.max(max[i % 3]!, v * 1000);
  });
  return { min, max };
}
const ponto = (r: ResolucaoFamilia, id: string): number[] => {
  const l = (r.ligacoes ?? []).find((x) => x.id === id);
  if (!l) throw new Error(`sem ligação ${id}`);
  return l.posicao.map((v) => v * 1000);
};

const PLACA = familia('fam_placa_fotovoltaica');
const INVERSOR = familia('fam_inversor_solar');

describe('energia solar fotovoltaica', () => {
  for (const f of [PLACA, INVERSOR]) {
    it(`${f.id}: valida sem erro e resolve todos os tipos e extremos com malha`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      const casos: Array<[string | undefined, Record<string, Valor>]> = f.tipos.map((t) => [t.id, {}]);
      for (const p of f.parametros) {
        if (p.formula !== undefined) continue;
        for (const v of [p.min, p.max, ...(p.opcoes ?? []).map((o) => o.valor)]) if (v !== undefined) casos.push([undefined, { [p.id]: v }]);
      }
      if (f === PLACA) {
        for (const orient of ['retrato', 'paisagem']) for (const montagem of ['telhado', 'laje']) for (const extremo of ['min', 'max'] as const) {
          casos.push([undefined, { orient, montagem, ...Object.fromEntries(f.parametros.flatMap((p) => (p.formula === undefined && p[extremo] !== undefined ? [[p.id, p[extremo]]] : []))) }]);
        }
      }
      for (const [tipo, valores] of casos) {
        const r = resolver(f, tipo, valores);
        expect(r.erros, JSON.stringify([tipo, valores])).toEqual([]);
        expect(malhaDosCorpos(r.corpos ?? []).solidas.indices.length, JSON.stringify(valores)).toBeGreaterThan(300);
      }
    }, 60_000);
  }

  it('um módulo só tem a largura, o comprimento e a espessura da ficha', () => {
    for (const [tipo, comprimento] of [['m550', 2278], ['m435', 1722], ['m440', 1762]] as const) {
      const r = resolver(PLACA, tipo, { colunas: 1, incl: 5 });
      const c = caixa(r, (id) => id.startsWith('moldura'));
      const [cos, sen] = [Math.cos(Math.PI / 36), Math.sin(Math.PI / 36)];
      expect(c.max[0]! - c.min[0]!).toBeCloseTo(1134, 0);
      expect(c.max[1]! - c.min[1]!).toBeCloseTo(comprimento * cos + 30 * sen, 0);
      expect(c.max[2]! - c.min[2]!).toBeCloseTo(comprimento * sen + 30 * cos, 0);
    }
  });

  it('o arranjo cresce com colunas, fileiras e orientação, e cabe no limite de triângulos', () => {
    for (const orient of ['retrato', 'paisagem']) {
      const r = resolver(PLACA, 'm550', { colunas: 6, linhas: 3, orient });
      const [w, h] = orient === 'retrato' ? [1134, 2278] : [2278, 1134];
      const total = 6 * w + 5 * 20 + 120;
      const c = caixa(r);
      expect(r.env.larguraTotal).toBeCloseTo(total, 6);
      expect(r.env.subida).toBeCloseTo(3 * h + 40, 6);
      expect(c.max[0]! - c.min[0]!).toBeCloseTo(total, 0);
      expect(r.env.potenciaTotal).toBe(9900);
      expect(malhaDosCorpos(r.corpos ?? []).solidas.indices.length / 3).toBeLessThan(50_000);
    }
  });

  it('gancho só no telhado, triângulo só na laje, e a laje apoia no nível da base', () => {
    const tem = (r: ResolucaoFamilia, prefixo: string): boolean => (r.corpos ?? []).some((c) => c.id.startsWith(prefixo));
    const telhado = resolver(PLACA, 'm550', { montagem: 'telhado' });
    const laje = resolver(PLACA, 'm550', { montagem: 'laje', hInst: 500 });
    expect([tem(telhado, 'gancho'), tem(telhado, 'banzo')]).toEqual([true, false]);
    expect([tem(laje, 'gancho'), tem(laje, 'banzo')]).toEqual([false, true]);
    expect(caixa(laje).min[2]).toBeCloseTo(500, 0);
  });

  it('as duas pontas da série ficam separadas, perto da borda de baixo, com a potência do arranjo', () => {
    for (const valores of [{ colunas: 1, linhas: 1 }, { colunas: 4, linhas: 2 }, { colunas: 3, linhas: 3, orient: 'paisagem' }] as Array<Record<string, Valor>>) {
      const r = resolver(PLACA, 'm550', valores);
      const [a, b] = [ponto(r, 'cc_positivo'), ponto(r, 'cc_negativo')];
      expect(Math.abs(a[0]! - b[0]!)).toBeGreaterThanOrEqual(50);
      expect(a[1]).toBeCloseTo(b[1]!, 6);
      expect(a[1]).toBeLessThan(60);
    }
    expect(PLACA.ligacoes?.find((l) => l.id === 'cc_positivo')?.propriedades?.potencia).toBe('potenciaTotal');
  });

  it('o inversor tem a medida do gabinete, encosta na parede e liga por baixo', () => {
    for (const t of INVERSOR.tipos) {
      const r = resolver(INVERSOR, t.id);
      const c = caixa(r);
      expect(c.max[0]! - c.min[0]!).toBeCloseTo(Number(t.valores.L), 0);
      expect(c.max[1]).toBeCloseTo(0, 0);
      expect(Math.abs(c.min[1]! + Number(t.valores.P))).toBeLessThan(3);
      expect(c.max[2]).toBeCloseTo(1300 + Number(t.valores.A), 0);
      const ids = (r.ligacoes ?? []).map((l) => l.id);
      expect(ids.filter((id) => id.startsWith('cc')).length).toBe(2 * Number(t.valores.series));
      for (const id of ['ca', 'comunicacao', 'terra']) expect(ids).toContain(id);
      for (const l of r.ligacoes ?? []) expect(l.posicao[2] * 1000).toBeLessThan(1300);
    }
  });
});
