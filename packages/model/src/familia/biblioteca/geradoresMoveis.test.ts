import { describe, expect, it } from 'vitest';
import { gerarMalhaEstofado, refazerEstofado } from '../estofadoMalha.ts';
import { GERADORES_MOVEIS } from './geradores.ts';
import { FAMILIA_GERADOR_SOFA } from './geradoresSofa.ts';
import { FAMILIA_GERADOR_COLCHAO } from './geradoresCama.ts';
import { FAMILIA_GERADOR_CADEIRA } from './geradoresCadeira.ts';
import { FAMILIA_GERADOR_MESA } from './geradoresMesa.ts';
import { validarFamilia } from '../validar.ts';
import { resolverAlcas, definirValorParametro } from '../alcasFamilia.ts';
import { exportarFamilias, importarFamilias } from '../arquivo.ts';
import type { Familia, Valor } from '../tipos.ts';

/*
 * Geradores paramétricos de móveis (0.2.9): validação, opções, alças e estofado congelado. Valores de referência são
 * literais; nada é calculado pelo próprio código testado.
 */

function ambiente(f: Familia): Record<string, Valor> {
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  return env;
}

describe('geradores paramétricos de móveis', () => {
  it('são oito famílias, com ids únicos e prefixo fam_gerador_', () => {
    expect(GERADORES_MOVEIS).toHaveLength(8);
    const ids = GERADORES_MOVEIS.map((f) => f.id);
    expect(new Set(ids).size).toBe(8);
    for (const id of ids) expect(id.startsWith('fam_gerador_')).toBe(true);
  });

  for (const f of GERADORES_MOVEIS) {
    it(`${f.id}: valida sem erro e tem opções, tipos e descrição`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect((f.descricao ?? '').length).toBeGreaterThan(40);
      expect(f.tipos.length).toBeGreaterThanOrEqual(3);
      expect(f.parametros.some((p) => p.tipo === 'enum')).toBe(true);
      expect(f.corpos?.length ?? 0).toBeGreaterThan(0);
    });
  }

  it('sofá: opções pedidas e alças apontam para parâmetros existentes', () => {
    const f = FAMILIA_GERADOR_SOFA;
    const ids = new Set(f.parametros.map((p) => p.id));
    for (const id of ['lugares', 'chaise', 'braco', 'encosto', 'assento', 'pes', 'costura', 'almofadas', 'curvaBraco', 'inclinacaoEncosto', 'raioQuina', 'fofo']) {
      expect(ids.has(id), id).toBe(true);
    }
    expect(f.alcas?.map((a) => a.parametro)).toEqual(['curvaBraco', 'inclinacaoEncosto', 'raioQuina', 'fofo']);
    for (const a of f.alcas ?? []) expect(ids.has(a.parametro)).toBe(true);
  });

  it('cada gerador resolve as alças no tipo padrão, com posição em metros e faixa do parâmetro', () => {
    for (const f of GERADORES_MOVEIS) {
      const alcas = resolverAlcas(f, ambiente(f));
      expect(alcas.length, f.id).toBeGreaterThan(0);
      for (const a of alcas) {
        expect(a.posicao.every(Number.isFinite), `${f.id}/${a.id}`).toBe(true);
        expect(a.ganho).toBeGreaterThan(0);
        expect(a.valor).toBeGreaterThanOrEqual(a.min ?? -Infinity);
        expect(a.valor).toBeLessThanOrEqual(a.max ?? Infinity);
      }
    }
  });

  it('definirValorParametro grava o padrão e o tipo padrão, respeita faixa e recusa fórmula', () => {
    const f = structuredClone(FAMILIA_GERADOR_MESA);
    expect(definirValorParametro(f, 'raioQuina', 88)).toBeNull();
    expect(f.parametros.find((p) => p.id === 'raioQuina')?.padrao).toBe(90);
    expect(f.tipos.find((t) => t.id === f.tipoPadrao)?.valores.raioQuina).toBe(90);
    expect(definirValorParametro(f, 'raioQuina', 999)).toContain('acima do máximo');
    expect(definirValorParametro(f, 'hB', 400)).toContain('calculado por fórmula');
  });

  it('estofado congelado: malha fechada, determinística e com fofo mudando a forma', () => {
    const a = gerarMalhaEstofado({ larguraM: 0.5, profundidadeM: 0.3, alturaM: 0.12, fofo: 0.2, segmentos: 10, costura: false });
    const b = gerarMalhaEstofado({ larguraM: 0.5, profundidadeM: 0.3, alturaM: 0.12, fofo: 0.2, segmentos: 10, costura: false });
    expect(b).toEqual(a);
    expect(a.indices.length % 3).toBe(0);
    expect(a.posicoes.length % 3).toBe(0);
    for (const i of a.indices) expect(i).toBeGreaterThanOrEqual(0);
    for (const i of a.indices) expect(i).toBeLessThan(a.posicoes.length / 3);
    expect(Math.max(...a.posicoes.filter((_, i) => i % 3 === 2))).toBeCloseTo(0.12, 6);
    const fofo = gerarMalhaEstofado({ larguraM: 0.5, profundidadeM: 0.3, alturaM: 0.12, fofo: 0.9, segmentos: 10, costura: false });
    expect(fofo.posicoes).not.toEqual(a.posicoes);
  });

  it('refazer estofado reconstrói o corpo e é determinístico; sem estofado recusa', () => {
    const f = structuredClone(FAMILIA_GERADOR_COLCHAO);
    const corpo = f.corpos?.find((c) => c.estofado !== undefined)!;
    const antes = corpo.forma.tipo === 'malha' ? [...corpo.forma.posicoes] : [];
    expect(antes.length).toBeGreaterThan(0);
    expect(definirValorParametro(f, 'fofo', 0.1)).toBeNull();
    expect(refazerEstofado(f)).toBeNull();
    const depois = corpo.forma.tipo === 'malha' ? [...corpo.forma.posicoes] : [];
    expect(depois).not.toEqual(antes);
    const copia = structuredClone(f);
    expect(refazerEstofado(copia)).toBeNull();
    expect(copia.corpos?.find((c) => c.estofado !== undefined)?.forma).toEqual(corpo.forma);
    const sem = structuredClone(FAMILIA_GERADOR_CADEIRA);
    expect(sem.corpos?.some((c) => c.estofado !== undefined)).toBe(true);
    const cadeira = structuredClone(FAMILIA_GERADOR_CADEIRA);
    for (const c of cadeira.corpos ?? []) delete c.estofado;
    expect(refazerEstofado(cadeira)).toBe('não há estofado gerado nesta família');
  });

  it('arquivo preserva as alças e a receita de estofado', () => {
    const f = structuredClone(FAMILIA_GERADOR_CADEIRA);
    const salvo = importarFamilias(JSON.parse(JSON.stringify(exportarFamilias([f]))));
    expect(salvo.ignoradas).toEqual([]);
    expect(salvo.familias[0]?.alcas).toEqual(f.alcas);
    expect(salvo.familias[0]?.corpos?.find((c) => c.id === 'assentoEstofado')?.estofado).toEqual(
      f.corpos?.find((c) => c.id === 'assentoEstofado')?.estofado,
    );
  });
});
