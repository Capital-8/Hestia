import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha elet-oito-modelos (fase 1): tomada 2P+T 10 A e interruptor simples com a aparência da referência de catálogo.
 * Confere a forma (corpos, furos, parafusos, proporção da placa) e que os ids de família e de corpos continuam os mesmos.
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

describe('tomada 2P+T e interruptor simples: aparência da referência (fase 1)', () => {
  it('tomada 2P+T: ids de família e de tipos preservados, placa 76 × 114 (proporção ≈ 0,67) sem erro de validação', () => {
    const f = familia('fam_tomada_2p_t');
    expect(f.id).toBe('fam_tomada_2p_t');
    expect(f.tipos.map((t) => t.id)).toContain('dn20');
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    for (const tipo of f.tipos) {
      const env = ambiente(f, tipo.id);
      expect([numero('L', env), numero('A', env)]).toEqual([76, 114]);
      expect(Math.abs(numero('L', env) / numero('A', env) - 0.6667)).toBeLessThan(0.01);
    }
  });

  it('tomada 2P+T: cantos da placa com raio 5 e espelho com o id e o material de sempre', () => {
    const f = familia('fam_tomada_2p_t');
    const espelho = f.corpos?.find((c) => c.id === 'espelho');
    expect(espelho).toBeDefined();
    expect(espelho!.material).toBe('comp_placa_branca_fosca');
    const forma = espelho!.forma;
    expect(forma.tipo === 'extrusao' && forma.perfil.tipo === 'retangulo' ? forma.perfil.raioCanto : null).toBe('5');
  });

  it('tomada 2P+T: três furos (dois polos e terra) com diâmetro de pino, pinos na mesma linha e terra 2,7 mm acima', () => {
    const f = familia('fam_tomada_2p_t');
    const env = ambiente(f, 'dn20');
    const pinos = (f.corpos ?? []).filter((c) => c.nome === 'Furo do pino');
    expect(pinos.map((c) => c.id).sort()).toEqual(['t1_pino_dir', 't1_pino_esq', 't1_terra']);
    const esq = pinos.find((c) => c.id === 't1_pino_esq')!;
    const dir = pinos.find((c) => c.id === 't1_pino_dir')!;
    const terra = pinos.find((c) => c.id === 't1_terra')!;
    const zEsq = numero(esq.quadro.origem[2]!, env);
    const zDir = numero(dir.quadro.origem[2]!, env);
    const zTerra = numero(terra.quadro.origem[2]!, env);
    expect(zEsq).toBeCloseTo(zDir, 9);
    expect(zTerra - zEsq).toBeCloseTo(2.7, 2);
    expect(numero(dir.quadro.origem[0]!, env) - numero(esq.quadro.origem[0]!, env)).toBeCloseTo(19, 9);
  });

  it('tomada 2P+T: dois parafusos de fixação cromados, perto do topo e da base, sem furos pretos extras', () => {
    const f = familia('fam_tomada_2p_t');
    const env = ambiente(f, 'dn20');
    const parafusos = ['furo_fixacao_1', 'furo_fixacao_2'].map((id) => f.corpos?.find((c) => c.id === id));
    expect(parafusos.every((c) => c !== undefined)).toBe(true);
    const zs = parafusos.map((c) => numero(c!.quadro.origem[2]!, env));
    expect(zs[0]! < 357 && zs[1]! > 357).toBe(true);
    expect(parafusos.every((c) => c!.material === 'comp_cromado')).toBe(true);
  });

  it('tomada 2P+T: janela da referência com moldura e módulo oval nas duas tensões', () => {
    const f = familia('fam_tomada_2p_t');
    expect(f.corpos?.find((c) => c.id === 'molduraJanela')).toBeDefined();
    const faceClara = f.corpos?.find((c) => c.id === 't1_face_clara');
    const faceVermelha = f.corpos?.find((c) => c.id === 't1_face_vermelha');
    expect(faceClara?.quando).toBe('tensao == 127');
    expect(faceVermelha?.quando).toBe('tensao == 220');
    expect(faceClara?.forma.tipo === 'extrusao' && faceClara.forma.perfil.tipo).toBe('retangulo');
  });

  it('interruptor simples: ids preservados, uma tecla com a janela da referência (50% × 15,5%)', () => {
    const f = familia('fam_interruptor_simples');
    expect(f.id).toBe('fam_interruptor_simples');
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    const env = ambiente(f, 'simples');
    expect(numero('L * (0.5 + 0.07 * (min(teclas, 2) - 1))', env)).toBeCloseTo(38, 9);
    expect(numero('A * (0.155 + 0.415 * (min(teclas, 2) - 1))', env)).toBeCloseTo(17.67, 2);
    const tecla = f.corpos?.find((c) => c.id === 'interruptor_tecla_clara');
    expect(tecla?.repetir).toBe('teclas');
    expect(f.corpos?.find((c) => c.id === 'molduraJanela')).toBeDefined();
  });

  it('interruptor duplo e triplo (mesma família): janela antiga de 57% × 57% mantida', () => {
    const f = familia('fam_interruptor_simples');
    for (const [tipo, n] of [['duplo', 2], ['triplo', 3]] as const) {
      const env = ambiente(f, tipo);
      expect(numero('L * (0.5 + 0.07 * (min(teclas, 2) - 1))', env), tipo).toBeCloseTo(43.32, 9);
      expect(numero('A * (0.155 + 0.415 * (min(teclas, 2) - 1))', env), tipo).toBeCloseTo(64.98, 9);
      expect(env['teclas'], tipo).toBe(n);
    }
  });
});
