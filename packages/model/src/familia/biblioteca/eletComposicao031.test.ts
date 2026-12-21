import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha elet-oito-modelos (fase 2): tomada dupla e tripla e as combinações interruptor + 1 tomada e interruptor + 2 tomadas,
 * em placa 4×2 retrato com módulos empilhados. Confere validação, ids, número de módulos, passo e os dois parafusos.
 */

function ambiente(f: Familia, tipoId?: string): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let rodada = 0; rodada <= f.parametros.length; rodada++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok) env[p.id] = r.valor;
    }
  }
  return env;
}

function numero(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const CASOS: ReadonlyArray<{ id: string; modulos: number; teclas: number; tomadas: number }> = [
  { id: 'fam_tomada_dupla_4x2', modulos: 2, teclas: 0, tomadas: 2 },
  { id: 'fam_tomada_tripla_4x2', modulos: 3, teclas: 0, tomadas: 3 },
  { id: 'fam_interruptor_1_tomada_4x2', modulos: 2, teclas: 1, tomadas: 1 },
  { id: 'fam_interruptor_2_tomadas_4x2', modulos: 3, teclas: 1, tomadas: 2 },
];

describe('composições de placa 4×2 (elet-oito-modelos, fase 2)', () => {
  for (const caso of CASOS) {
    it(`${caso.id}: valida sem erro, placa 76 × 114 (proporção ≈ 0,67), ids e tipo padrão`, () => {
      const f = familia(caso.id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.tipoPadrao).toBe('dn20');
      const env = ambiente(f);
      expect([numero('L', env), numero('A', env)]).toEqual([76, 114]);
      expect(Math.abs(numero('L', env) / numero('A', env) - 0.6667)).toBeLessThan(0.01);
      expect(f.corpos?.find((c) => c.id === 'espelho')).toBeDefined();
      expect(f.corpos?.find((c) => c.id === 'furo_fixacao_1')).toBeDefined();
      expect(f.corpos?.find((c) => c.id === 'furo_fixacao_2')).toBeDefined();
    });

    it(`${caso.id}: ${caso.modulos} módulos (${caso.teclas} tecla(s) e ${caso.tomadas} tomada(s)) com moldura e janela cada um`, () => {
      const f = familia(caso.id);
      const molduras = (f.corpos ?? []).filter((c) => c.nome === 'Moldura da janela');
      expect(molduras).toHaveLength(caso.modulos);
      const faces = (f.corpos ?? []).filter((c) => c.nome.startsWith('Face da tomada (127 V)'));
      expect(faces).toHaveLength(caso.tomadas);
      const teclas = (f.corpos ?? []).filter((c) => c.nome === 'Tecla do interruptor (127 V)');
      expect(teclas).toHaveLength(caso.teclas);
      const pinos = (f.corpos ?? []).filter((c) => c.nome === 'Furo do pino');
      expect(pinos).toHaveLength(caso.tomadas * 3);
    });

    it(`${caso.id}: módulos empilhados sem sobrepor a zona dos parafusos (±40 mm)`, () => {
      const f = familia(caso.id);
      const env = ambiente(f);
      const zs = (f.corpos ?? [])
        .filter((c) => c.nome === 'Moldura da janela')
        .map((c) => numero(c.quadro.origem[2] as string, env) - numero('hInst + A / 2', env));
      for (const z of zs) expect(Math.abs(z) + 8.9).toBeLessThan(40 - 2.8);
    });
  }

  it('tomada dupla: passo de 46,8 mm entre os dois módulos', () => {
    const f = familia('fam_tomada_dupla_4x2');
    const env = ambiente(f);
    const zs = (f.corpos ?? []).filter((c) => c.nome === 'Moldura da janela').map((c) => numero(c.quadro.origem[2] as string, env));
    expect(Math.abs(zs[0]! - zs[1]!)).toBeCloseTo(46.8, 6);
  });

  it('tomada tripla: passo de 20,9 mm entre os três módulos (medido nas fotos)', () => {
    const f = familia('fam_tomada_tripla_4x2');
    const env = ambiente(f);
    const zs = (f.corpos ?? []).filter((c) => c.nome === 'Moldura da janela').map((c) => numero(c.quadro.origem[2] as string, env));
    expect(Math.abs(zs[0]! - zs[1]!)).toBeCloseTo(20.9, 6);
    expect(Math.abs(zs[1]! - zs[2]!)).toBeCloseTo(20.9, 6);
  });

  it('interruptor + 1 tomada: a tecla fica acima da tomada e a altura padrão é a do interruptor (1,10 m)', () => {
    const f = familia('fam_interruptor_1_tomada_4x2');
    const env = ambiente(f);
    expect(env['hInst']).toBe(1100);
    const zs = (f.corpos ?? []).filter((c) => c.nome === 'Moldura da janela').map((c) => numero(c.quadro.origem[2] as string, env));
    expect(zs[0]! > zs[1]!).toBe(true);
  });
});
