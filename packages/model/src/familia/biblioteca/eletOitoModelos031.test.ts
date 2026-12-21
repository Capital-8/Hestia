import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha elet-oito-modelos (fase 2): as 6 peças que faltavam da folha de 8 modelos (fotos de referência, medidas por pixel):
 * interruptor duplo e triplo (teclas separadas, passo 46,8 e 23,4 mm), tomada dupla e tripla (módulos ovais empilhados) e as
 * composições interruptor + 1 tomada e interruptor + 2 tomadas. O interruptor simples (fam_interruptor_simples, tipo simples)
 * não muda; os tipos duplo e triplo dele usam o mesmo passo por fórmula.
 */

function ambiente(f: Familia, tipoId?: string, extra: Record<string, Valor> = {}): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = extra[p.id] ?? tipo?.valores[p.id] ?? p.padrao;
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

/** Centros z (mm, relativos a hInst + A/2) das molduras de janela de uma família, na ordem dos corpos. */
function centrosZ(f: Familia, env: Env): number[] {
  return (f.corpos ?? [])
    .filter((c) => c.nome === 'Moldura da janela')
    .map((c) => numero(c.quadro.origem[2] as string, env) - numero('hInst + A / 2', env));
}

const CASOS_6: ReadonlyArray<{ id: string; teclas: number; tomadas: number; retornos: number }> = [
  { id: 'fam_interruptor_duplo', teclas: 2, tomadas: 0, retornos: 2 },
  { id: 'fam_interruptor_triplo', teclas: 3, tomadas: 0, retornos: 3 },
  { id: 'fam_tomada_dupla_4x2', teclas: 0, tomadas: 2, retornos: 0 },
  { id: 'fam_tomada_tripla_4x2', teclas: 0, tomadas: 3, retornos: 0 },
  { id: 'fam_interruptor_1_tomada_4x2', teclas: 1, tomadas: 1, retornos: 0 },
  { id: 'fam_interruptor_2_tomadas_4x2', teclas: 1, tomadas: 2, retornos: 0 },
];

describe('elet-oito-modelos: as 6 peças da folha de 8 modelos', () => {
  for (const caso of CASOS_6) {
    it(`${caso.id}: valida sem erro, ids e tipo padrão preservados, placa 76 × 114`, () => {
      const f = familia(caso.id);
      expect(f.id).toBe(caso.id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      const env = ambiente(f);
      expect([numero('L', env), numero('A', env)]).toEqual([76, 114]);
      expect(f.corpos?.find((c) => c.id === 'espelho')).toBeDefined();
      expect(f.corpos?.find((c) => c.id === 'furo_fixacao_1')).toBeDefined();
      expect(f.corpos?.find((c) => c.id === 'furo_fixacao_2')).toBeDefined();
    });

    it(`${caso.id}: ${caso.teclas} tecla(s) e ${caso.tomadas} tomada(s), cada uma com a sua moldura de janela`, () => {
      const f = familia(caso.id);
      const molduras = (f.corpos ?? []).filter((c) => c.nome === 'Moldura da janela');
      expect(molduras).toHaveLength(caso.teclas + caso.tomadas);
      const teclas = (f.corpos ?? []).filter((c) => c.nome === 'Tecla do interruptor (127 V)');
      expect(teclas).toHaveLength(caso.teclas);
      const faces = (f.corpos ?? []).filter((c) => c.nome.startsWith('Face da tomada (127 V)'));
      expect(faces).toHaveLength(caso.tomadas);
      const pinos = (f.corpos ?? []).filter((c) => c.nome === 'Furo do pino');
      expect(pinos).toHaveLength(caso.tomadas * 3);
    });

    it(`${caso.id}: um retorno elétrico por tecla`, () => {
      const f = familia(caso.id);
      const retornos = (f.ligacoes ?? []).filter((l) => l.id.startsWith('retorno_tecla'));
      expect(retornos).toHaveLength(caso.retornos);
    });
  }

  it('interruptor duplo: teclas separadas (sem faixa contínua atrás), centradas, passo de 46,8 mm', () => {
    const f = familia('fam_interruptor_duplo');
    const env = ambiente(f);
    expect(f.corpos?.some((c) => c.nome === 'Face do módulo (interruptor)')).toBe(false);
    expect(f.corpos?.find((c) => c.id === 'interruptor_tecla1_clara')).toBeDefined();
    expect(f.corpos?.find((c) => c.id === 'interruptor_tecla2_clara')).toBeDefined();
    const zs = centrosZ(f, env);
    expect(zs).toHaveLength(2);
    expect(zs[0]! + zs[1]!).toBeCloseTo(0, 6);
    expect(Math.abs(zs[0]! - zs[1]!)).toBeCloseTo(46.8, 6);
  });

  it('interruptor triplo: três teclas separadas, centro na tecla do meio, passo de 23,4 mm', () => {
    const f = familia('fam_interruptor_triplo');
    const env = ambiente(f);
    expect(f.corpos?.some((c) => c.nome === 'Face do módulo (interruptor)')).toBe(false);
    for (const k of [1, 2, 3]) expect(f.corpos?.find((c) => c.id === `interruptor_tecla${k}_clara`), `tecla ${k}`).toBeDefined();
    const zs = centrosZ(f, env);
    expect(zs).toHaveLength(3);
    expect(zs[1]!).toBeCloseTo(0, 6);
    expect(Math.abs(zs[0]! - zs[1]!)).toBeCloseTo(23.4, 6);
    expect(Math.abs(zs[1]! - zs[2]!)).toBeCloseTo(23.4, 6);
  });

  it('interruptor simples (tipos duplo e triplo da mesma família): mesmo passo por fórmula, simples inalterado', () => {
    const f = familia('fam_interruptor_simples');
    const repetido = f.corpos?.find((c) => c.id === 'interruptor_moldura');
    expect(repetido?.repetir).toBe('teclas');
    for (const [tipo, n, passo] of [['duplo', 2, 46.8], ['triplo', 3, 23.4]] as const) {
      const base = ambiente(f, tipo);
      expect(base['teclas'], tipo).toBe(n);
      const zs = Array.from({ length: n }, (_, i) => numero(repetido!.quadro.origem[2] as string, { ...base, n, i: i + 1 }) - numero('hInst + A / 2', base));
      expect(Math.abs(zs[0]! - zs[1]!), tipo).toBeCloseTo(passo, 6);
    }
    const simples = ambiente(f, 'simples');
    expect(numero(repetido!.quadro.origem[2] as string, { ...simples, n: 1, i: 1 }) - numero('hInst + A / 2', simples)).toBeCloseTo(0, 9);
  });

  it('tomada dupla: passo de 46,8 mm; tomada tripla: passo de 20,9 mm', () => {
    const dupla = familia('fam_tomada_dupla_4x2');
    const zd = centrosZ(dupla, ambiente(dupla));
    expect(Math.abs(zd[0]! - zd[1]!)).toBeCloseTo(46.8, 6);
    const tripla = familia('fam_tomada_tripla_4x2');
    const zt = centrosZ(tripla, ambiente(tripla));
    expect(Math.abs(zt[0]! - zt[1]!)).toBeCloseTo(20.9, 6);
    expect(Math.abs(zt[1]! - zt[2]!)).toBeCloseTo(20.9, 6);
  });

  it('interruptor + 2 tomadas: tecla no topo e as tomadas abaixo, sem sobrepor a tecla', () => {
    const f = familia('fam_interruptor_2_tomadas_4x2');
    const env = ambiente(f);
    expect(env['hInst']).toBe(1100);
    const zs = centrosZ(f, env);
    expect(zs).toHaveLength(3);
    expect(zs[0]! > zs[1]! && zs[1]! > zs[2]!).toBe(true);
    expect(zs[0]! - zs[1]!).toBeGreaterThan(17.7);
  });
});
