import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP } from './index.ts';

/*
 * Numa caixa real as aberturas de eletroduto pré-marcadas não se cruzam nem passam da borda. Vale para toda família da
 * biblioteca com nocautes ou buchas, em cada tipo: dois na mesma face (mesmo eixo e mesmo plano) ficam separados.
 */

function ambiente(f: Familia, tipoId: string | undefined): Env {
  const tipo = f.tipos.find((t) => t.id === tipoId);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let r = 0; r <= f.parametros.length; r++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const x = tentar(p.formula, env);
      if (x.ok) env[p.id] = x.valor;
    }
  }
  return env;
}

interface Abertura { id: string; eixo: number; c: number[]; raio: number }

function aberturas(f: Familia, env: Env): Abertura[] {
  let i = 1;
  const num = (e: string): number => {
    const r = tentar(e, { ...env, i });
    if (!r.ok || typeof r.valor !== 'number') throw new Error(`${f.id}: fórmula ${e}`);
    return r.valor;
  };
  const porId = new Map<string, Abertura>();
  // Corpos repetidos (`repetir`) são uma abertura por repetição.
  const copias = (f.corpos ?? []).flatMap((k) => Array.from({ length: k.repetir === undefined ? 1 : num(k.repetir) }, (_, n) => ({ k, n: n + 1 })));
  for (const { k, n } of copias) {
    i = n;
    if (!/nocaute|bucha/.test(k.id) || k.forma.tipo !== 'extrusao') continue;
    const perfil = k.forma.perfil;
    if (perfil.tipo !== 'circulo' && perfil.tipo !== 'anel') continue;
    const id = `${k.id.replace(/_aro$/, '')}${k.repetir === undefined ? '' : `#${n}`}`;
    const raio = num(perfil.tipo === 'anel' ? perfil.diametroExterno : perfil.diametro) / 2;
    const rot = (k.quadro.rotacao ?? ['0', '0', '0']).map(num);
    // Eixo da extrusão: Z, levado a X pela rotação em Y e a Y pela rotação em X.
    const eixo = Math.abs(rot[1]!) === 90 ? 0 : Math.abs(rot[0]!) === 90 ? 1 : 2;
    const antes = porId.get(id);
    porId.set(id, { id, eixo, c: k.quadro.origem.map(num), raio: Math.max(raio, antes?.raio ?? 0) });
  }
  return [...porId.values()];
}

describe('nocautes e buchas das caixas não se sobrepõem', () => {
  const familias = [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP].filter((f) => (f.corpos ?? []).some((k) => /nocaute|bucha/.test(k.id)));
  it('a biblioteca tem caixas com aberturas', () => {
    expect(familias.map((f) => f.id)).toEqual(expect.arrayContaining(['fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem']));
  });
  for (const f of familias) {
    it(`${f.id}: separadas e dentro da face em todos os tipos`, () => {
      const erros: string[] = [];
      for (const tipo of f.tipos.length > 0 ? f.tipos.map((t) => t.id) : [undefined]) {
        const env = ambiente(f, tipo);
        const lista = aberturas(f, env);
        for (let i = 0; i < lista.length; i++) {
          const a = lista[i]!;
          for (const b of lista.slice(i + 1)) {
            if (a.eixo !== b.eixo || Math.abs(a.c[a.eixo]! - b.c[b.eixo]!) > 1) continue;
            const d = Math.hypot(a.c[0]! - b.c[0]!, a.c[1]! - b.c[1]!, a.c[2]! - b.c[2]!);
            if (d < a.raio + b.raio - 1e-6) erros.push(`${tipo}: ${a.id} × ${b.id} (${d.toFixed(1)} < ${(a.raio + b.raio).toFixed(1)})`);
          }
          // Nas caixas retangulares de embutir a face vai de 0 a L, P e de hInst a hInst + A.
          if (f.id !== 'fam_caixa_4x2' && f.id !== 'fam_caixa_4x4') continue;
          const n = (k: string): number => Number(env[k]);
          const lim = [[0, n('L')], [0, n('P')], [n('hInst'), n('hInst') + n('A')]];
          for (let e = 0; e < 3; e++) {
            if (e === a.eixo) continue;
            if (a.c[e]! - a.raio < lim[e]![0]! - 1e-6 || a.c[e]! + a.raio > lim[e]![1]! + 1e-6) erros.push(`${tipo}: ${a.id} sai da face no eixo ${e}`);
          }
        }
      }
      expect(erros).toEqual([]);
    });
  }
});
