import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha elet-fix-placa-aparencia: forma das placas modulares. Valores literais de referência (mm): placa 4×2 retrato =
 * 76 × 114 (largura:altura ≈ 0,66), placa 4×4 = 114 × 114; raio de canto 2,5 e chanfro 1; janela de teclas 57% × 57%,
 * janela de tomada 57,5% × 30% um pouco acima do meio, janela 4×4 70% × 70% centralizada; caixa traseira reaproveitada
 * 50 × 100 (4×2 retrato) e 100 × 100 (4×4), parede 3, fundo em P e furos de fixação a 60 mm.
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

/** Ficha elet-oito-modelos (fase 1): tomada 2P+T, tomada de uso específico 20 A e interruptor simples têm a placa da referência (cantos raio 5). */
const PLACAS_REFERENCIA = new Set<string>(['fam_tomada_2p_t', 'fam_tomada_especifica', 'fam_interruptor_simples']);

const PLACAS_4X2 = [
  'fam_tomada_2p_t',
  'fam_tomada_especifica',
  'fam_interruptor_simples',
  'fam_interruptor_paralelo',
  'fam_interruptor_duplo',
  'fam_interruptor_triplo',
  'fam_tomada_tv',
  'fam_tomada_dados',
  'fam_tomada_telefone',
  'fam_tomada_cabo',
  'fam_tomada_cego',
  'fam_tomada_campainha',
  'fam_interruptor_dimmer',
  'fam_interruptor_bipolar',
  'fam_interruptor_pulsador',
  'fam_sensor_presenca_placa',
] as const;

describe('placas modulares: forma e medidas da ficha elet-fix-placa-aparencia', () => {
  for (const id of PLACAS_4X2) {
    it(`${id}: placa 4×2 retrato 76 × 114 × 50, cantos raio 2,5, chanfro 1 e material da biblioteca`, () => {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      for (const tipo of f.tipos) {
        const env = ambiente(f, tipo.id);
        expect([numero('L', env), numero('A', env), numero('P', env)], `${id}/${tipo.id}`).toEqual([76, 114, 50]);
        expect(Math.abs(numero('L', env) / numero('A', env) - 0.6667)).toBeLessThan(0.01);
      }
      if (id === 'fam_interruptor_simples') {
        expect(f.tipos.map((t) => [t.id, t.valores['teclas']])).toEqual([['simples', 1], ['duplo', 2], ['triplo', 3]]);
        for (const t of f.tipos) expect([t.valores['L'], t.valores['A'], t.valores['hInst']]).toEqual([76, 114, 1100]);
      }
      if (id === 'fam_tomada_2p_t' || id === 'fam_tomada_especifica') {
        expect(f.tipos.every((t) => t.valores['hInst'] === 300 || t.id === 'ar_condicionado' || t.id === 'forno')).toBe(true);
      }
      const espelho = f.corpos?.find((c) => c.id === 'espelho');
      expect(espelho, `${id}.espelho`).toBeDefined();
      expect(espelho!.material).toBe('comp_placa_branca_fosca');
      expect(espelho!.quadro.origem).toEqual(['L / 2', '-6', 'hInst + A / 2']);
      const forma = espelho!.forma;
      expect(forma.tipo).toBe('extrusao');
      if (forma.tipo === 'extrusao' && PLACAS_REFERENCIA.has(id)) {
        // placa maciça da referência: retângulo com cantos raio 5 (sem anel vazado)
        expect(forma.perfil.tipo).toBe('retangulo');
        expect(forma.perfil.tipo === 'retangulo' ? forma.perfil.raioCanto : null).toBe('5');
        expect(forma.comprimento).toBe('6');
        expect(forma.chanfrarArestas).toBe('1');
      } else if (forma.tipo === 'extrusao') {
        expect(forma.perfil.tipo).toBe('retanguloOco');
        if (forma.perfil.tipo === 'retanguloOco') {
          expect(forma.perfil.largura).toBe('L');
          expect(forma.perfil.altura).toBe('A');
          expect(forma.perfil.raioCanto).toBe(PLACAS_REFERENCIA.has(id) ? '5' : '2.5');
          expect(forma.perfil.espessura).toBeTruthy();
        }
        expect(forma.comprimento).toBe('6');
        expect(forma.chanfrarArestas).toBe('1');
      }
      const caixa4x2 = f.corpos?.find((c) => c.id === 'caixaFundo4x2');
      const caixa4x4 = f.corpos?.find((c) => c.id === 'caixaFundo4x4');
      expect(caixa4x2?.material).toBe('mat_pvc_amarelo');
      expect(caixa4x4?.material).toBe('mat_pvc_laranja');
      expect(caixa4x2?.quando).toBe('L <= 80');
      expect(caixa4x4?.quando).toBe('L > 80');
      const formaCaixa = caixa4x2?.forma;
      expect(formaCaixa?.tipo).toBe('extrusao');
      if (formaCaixa?.tipo === 'extrusao' && formaCaixa.perfil.tipo === 'retanguloOco') {
        expect([formaCaixa.perfil.largura, formaCaixa.perfil.altura, formaCaixa.perfil.espessura]).toEqual(['50', 'min(100, A)', '3']);
      }
      expect(f.corpos?.find((c) => c.id === 'furo_fixacao_1')).toBeDefined();
      expect(f.corpos?.find((c) => c.id === 'furo_fixacao_2')).toBeDefined();
    });
  }

  for (const id of ['fam_tomada_dupla', 'fam_interruptor_tomada'] as const) {
    it(`${id}: placa 4×4 114 × 114 × 50, janela 70% × 70% e caixa 4×4 reaproveitada`, () => {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      for (const tipo of f.tipos) {
        const env = ambiente(f, tipo.id);
        expect([numero('L', env), numero('A', env), numero('P', env)], `${id}/${tipo.id}`).toEqual([114, 114, 50]);
      }
      const espelho = (f.corpos ?? []).find((c) => c.id === 'espelho')!;
      const forma = espelho.forma;
      expect(forma.tipo).toBe('extrusao');
      if (forma.tipo === 'extrusao' && forma.perfil.tipo === 'retanguloOco') {
        const env = ambiente(f);
        expect(forma.perfil.raioCanto).toBe('2.5');
        expect(forma.chanfrarArestas).toBe('1');
        expect(numero(forma.perfil.espessura, env)).toBeCloseTo(17.1, 9);
        expect(114 - 2 * numero(forma.perfil.espessura, env)).toBeCloseTo(79.8, 9);
        expect((114 - 2 * numero(forma.perfil.espessura, env)) / 114).toBeCloseTo(0.70, 9);
      }
      const caixa = (f.corpos ?? []).find((c) => c.id === 'caixaFundo4x4')!;
      expect(caixa.material).toBe('mat_pvc_laranja');
      expect(caixa.quando).toBe('L > 80');
      const formaCaixa = caixa.forma;
      if (formaCaixa.tipo === 'extrusao' && formaCaixa.perfil.tipo === 'retanguloOco') {
        expect([formaCaixa.perfil.largura, formaCaixa.perfil.altura, formaCaixa.perfil.espessura]).toEqual(['min(100, L)', 'min(100, A)', '3']);
      }
    });
  }

  it('placa configurável: m1 4×2 76 × 114 e m2 a m6 4×4 114 × 114, com a janela de 70% centralizada', () => {
    const f = familia('fam_placa_modular');
    const m1 = f.tipos.find((t) => t.id === 'm1')!;
    expect([m1.valores['L'], m1.valores['A'], m1.valores['P'], m1.valores['hInst']]).toEqual([76, 114, 50, 300]);
    for (const n of [2, 3, 4, 5, 6]) {
      const t = f.tipos.find((x) => x.id === `m${n}`)!;
      expect([t.valores['L'], t.valores['A'], t.valores['P'], t.valores['hInst']], `m${n}`).toEqual([114, 114, 50, 300]);
    }
    const env4x4 = ambiente(f, 'm3', { nModulos: 3, modulos: 'tecla,tecla2,tecla3' });
    expect(numero('jL', env4x4)).toBeCloseTo(79.8, 9);
    expect(numero('jA', env4x4)).toBeCloseTo(79.8, 9);
    expect(numero('jZ', env4x4)).toBe(0);
    const envTomada = ambiente(f, 'm1', { nModulos: 1, modulos: 'tomada10' });
    expect(numero('jL', envTomada)).toBeCloseTo(43.7, 9);
    expect(numero('jA', envTomada)).toBeCloseTo(34.2, 9);
    expect(numero('jZ', envTomada)).toBeCloseTo(4.56, 9);
    const envTecla = ambiente(f, 'm1', { nModulos: 1, modulos: 'tecla2' });
    expect(numero('jL', envTecla)).toBeCloseTo(43.32, 9);
    expect(numero('jA', envTecla)).toBeCloseTo(64.98, 9);
    const espelho = (f.corpos ?? []).find((c) => c.id === 'espelho')!;
    expect(espelho.material).toBe('comp_placa_branca_fosca');
    expect(espelho.quadro.origem).toEqual(['L / 2', '-6', 'hInst + A / 2']);
  });

  it('interruptor de 3 teclas: janela 57% × 57% e teclas de mesma altura com vãos de 1 mm', () => {
    for (const [id, tipo, qtd] of [
      ['fam_interruptor_triplo', undefined, 3],
      ['fam_interruptor_simples', 'triplo', 3],
      ['fam_interruptor_duplo', undefined, 2],
      ['fam_interruptor_simples', 'duplo', 2],
    ] as const) {
      const f = familia(id);
      const env = ambiente(f, tipo);
      const janelaL = numero('L * 0.57', env);
      const janelaA = numero('A * 0.57', env);
      expect(janelaL, `${id}/${tipo}`).toBeCloseTo(43.32, 9);
      expect(janelaA, `${id}/${tipo}`).toBeCloseTo(64.98, 9);
      expect(janelaL / numero('L', env)).toBeCloseTo(0.57, 9);
      expect(janelaA / numero('A', env)).toBeCloseTo(0.57, 9);
      if (id === 'fam_interruptor_simples') {
        const teclas = f.corpos?.filter((c) => c.id === 'interruptor_tecla_clara') ?? [];
        expect(teclas.length, `${id}/${tipo}`).toBeGreaterThanOrEqual(1);
        const tecla = teclas[0]!;
        expect(tecla.repetir).toBe('teclas');
        const e = { ...env, n: qtd, i: 1 };
        const forma = tecla.forma;
        expect(forma.tipo).toBe('extrusao');
        if (forma.tipo === 'extrusao' && forma.perfil.tipo === 'retangulo') {
          expect(numero(forma.perfil.largura, e)).toBeCloseTo(43.32, 9);
          const alturaEsperada = qtd === 3 ? 20.993333333 : 31.99;
        expect(numero(forma.perfil.altura, e)).toBeCloseTo(alturaEsperada, 5);
        }
      } else {
        const first = (f.corpos ?? []).find((c) => c.id === 'interruptor_tecla1_clara')!;
        const forma = first.forma;
        expect(forma.tipo).toBe('extrusao');
        if (forma.tipo === 'extrusao' && forma.perfil.tipo === 'retangulo') {
          const alturaEsperada = qtd === 3 ? 20.993333333 : 31.99;
          expect(numero(forma.perfil.largura, env)).toBeCloseTo(43.32, 9);
          expect(numero(forma.perfil.altura, env)).toBeCloseTo(alturaEsperada, 5);
        }
      }
    }
  });

  it('tomada 2P+T: janela da referência de 38 × 17,7 mm (50% × 15,5%) com face hexagonal e 1,1 mm acima do meio', () => {
    const f = familia('fam_tomada_2p_t');
    const env = ambiente(f, 'dn20');
    const face = (f.corpos ?? []).find((c) => c.id === 't1_face_clara')!;
    const forma = face.forma;
    expect(forma.tipo).toBe('extrusao');
    if (forma.tipo === 'extrusao' && forma.perfil.tipo === 'retangulo') expect(numero(forma.perfil.largura, env)).toBeCloseTo(36.1, 2);
    const fundo = (f.corpos ?? []).find((c) => c.id === 't1_fundo_janela')!;
    const fForma = fundo.forma;
    if (fForma.tipo === 'extrusao' && fForma.perfil.tipo === 'retangulo') {
      expect(numero(fForma.perfil.largura, env)).toBeCloseTo(38, 9);
      expect(numero(fForma.perfil.altura, env)).toBeCloseTo(17.67, 2);
    }
    const z = numero(face.quadro.origem[2]!, env);
    expect(z).toBeCloseTo(358.14, 2);
    const holes = ['t1_pino_esq', 't1_pino_dir', 't1_terra'].map((id) => f.corpos?.find((c) => c.id === id));
    expect(holes.every((c) => c !== undefined)).toBe(true);
  });
});
