import { describe, expect, it } from 'vitest';
import { tentar } from '../expressao.ts';
import { ordemDeAvaliacao } from '../grafo.ts';
import type { Familia, Peca, Valor } from '../tipos.ts';
import { ILUMINACAO } from './index.ts';

/*
 * Fonte de luz fora do volume da peça (ficha W57). A `posicaoLocalMm` fica na boca da luminária e LEVEMENTE para fora
 * (abaixo do aro/forro ou acima do difusor) para a própria peça não bloquear a luz. O teste confere o z literal de
 * catálogo e, geometricamente, que o ponto não cai dentro de nenhuma caixa de peça.
 */

type Caixa = { id: string; min: [number, number, number]; max: [number, number, number] };

/** z (mm) da lâmpada em cada família, literal do catálogo. */
const Z_LUZ: ReadonlyArray<readonly [string, number]> = [
  ['fam_luz_spot_embutir', -10],
  ['fam_luz_plafon', -10],
  ['fam_luz_pendente', -15],
  ['fam_luz_arandela', 2110],
  ['fam_luz_piso', 1790],
  ['fam_luz_painel_led', -10],
  ['fam_luz_fita_led', -10],
  ['fam_luz_lustre', -15],
];

/** Ambiente padrão da família: parâmetros do tipo padrão, avaliados na ordem topológica. */
function ambiente(f: Familia): Record<string, Valor> {
  const ordem = ordemDeAvaliacao(f);
  if (!ordem.ok) throw new Error(`${f.id}: ciclo de fórmulas`);
  const env: Record<string, Valor> = {};
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  for (const p of f.parametros) if (p.formula === undefined) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  const expr = new Map<string, string>();
  for (const p of f.parametros) if (p.formula !== undefined) expr.set(p.id, p.formula);
  for (const id of ordem.ordem) {
    const formula = expr.get(id);
    if (formula === undefined) continue;
    const r = tentar(formula, env);
    if (!r.ok) throw new Error(`${f.id}:${id}: ${r.erro ?? 'fórmula inválida'}`);
    env[id] = r.valor;
  }
  return env;
}

function numero(expr: string, env: Record<string, Valor>, onde: string): number {
  const r = tentar(expr, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`${onde}: ${expr}`);
  return r.valor;
}

/** Caixa envolvente de uma peça nos eixos x/y/z, do mesmo modo que `resolverComponente` monta os sólidos. */
function caixaDaPeca(p: Peca, env: Record<string, Valor>, familiaId: string): Caixa {
  const [ox, oy, oz] = p.origem.map((e, i) => numero(e, env, `${familiaId}/${p.id}.origem[${i}]`)) as [number, number, number];
  const a = numero(p.tamanho[0], env, `${familiaId}/${p.id}.tamanho[0]`);
  const b = numero(p.tamanho[1], env, `${familiaId}/${p.id}.tamanho[1]`);
  const e = numero(p.espessura, env, `${familiaId}/${p.id}.espessura`);
  const tamanho: [number, number, number] = p.eixo === 'x' ? [e, a, b] : p.eixo === 'y' ? [a, e, b] : [a, b, e];
  return { id: p.id, min: [ox, oy, oz], max: [ox + tamanho[0], oy + tamanho[1], oz + tamanho[2]] };
}

/** Verdadeiro quando o ponto cai dentro (ou na face de) alguma caixa de peça. */
function bloqueada(ponto: { x: number; y: number; z: number }, caixas: readonly Caixa[]): string | null {
  for (const c of caixas) {
    const dentro =
      ponto.x >= c.min[0] && ponto.x <= c.max[0] &&
      ponto.y >= c.min[1] && ponto.y <= c.max[1] &&
      ponto.z >= c.min[2] && ponto.z <= c.max[2];
    if (dentro) return c.id;
  }
  return null;
}

describe('posição da lâmpada nas famílias de iluminação', () => {
  it('o z de catálogo é o literal esperado em cada família', () => {
    const lidos = ILUMINACAO.map((f) => [f.id, f.luz?.posicaoLocalMm?.z] as const);
    expect(lidos).toEqual(Z_LUZ);
  });

  it('a lâmpada de cada família fica fora de todas as caixas de peças', () => {
    for (const f of ILUMINACAO) {
      const env = ambiente(f);
      const caixas = f.pecas.filter((p) => !p.vazio).map((p) => caixaDaPeca(p, env, f.id));
      expect(caixas.length, f.id).toBeGreaterThanOrEqual(1);
      const ponto = f.luz!.posicaoLocalMm!;
      expect(bloqueada(ponto, caixas), `${f.id}: luz dentro de ${bloqueada(ponto, caixas)}`).toBeNull();
    }
  });

  it('pendente e lustre: a lâmpada fica abaixo da peça mais baixa (z < 0)', () => {
    for (const id of ['fam_luz_pendente', 'fam_luz_lustre']) {
      const f = ILUMINACAO.find((x) => x.id === id)!;
      const env = ambiente(f);
      const menorZ = Math.min(...f.pecas.map((p) => caixaDaPeca(p, env, f.id).min[2]));
      expect(menorZ, id).toBe(0);
      expect(f.luz!.posicaoLocalMm!.z, id).toBeLessThan(menorZ);
    }
  });

  it('arandela e piso: a lâmpada fica acima do topo da peça', () => {
    for (const id of ['fam_luz_arandela', 'fam_luz_piso']) {
      const f = ILUMINACAO.find((x) => x.id === id)!;
      const env = ambiente(f);
      const maiorZ = Math.max(...f.pecas.map((p) => caixaDaPeca(p, env, f.id).max[2]));
      expect(f.luz!.posicaoLocalMm!.z, id).toBeGreaterThan(maiorZ);
    }
  });
});
