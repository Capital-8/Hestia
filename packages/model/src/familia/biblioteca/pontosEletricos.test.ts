import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { PONTOS_ELETRICOS } from './pontosEletricos.ts';

/*
 * Ficha M50: as sete famílias de pontos elétricos de parede (tomada dupla, tomada de uso específico, interruptor paralelo,
 * ponto de TV, ponto de dados, ponto de telefone e sensor de presença). Este teste fica no modelo (sem o motor): confere a
 * validação, a categoria, a disciplina e a hospedagem, as posições das ligações de força e de eletroduto em números literais,
 * a potência e a tensão por tipo, e o símbolo de planta. A resolução no motor é conferida pela biblioteca MEP no motor.
 */

/** Ambiente de um tipo: valores do tipo (ou padrão), `extra` por cima, e as fórmulas calculadas até estabilizar. */
function ambiente(f: Familia, tipoId: string, extra: Record<string, Valor> = {}): Env {
  const tipo = f.tipos.find((t) => t.id === tipoId);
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

const porId = (id: string): Familia => {
  const f = PONTOS_ELETRICOS.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

/** Posição (mm) de uma ligação do tipo, com as fórmulas do ambiente resolvidas. */
function posicao(f: Familia, tipoId: string, ligacaoId: string): number[] {
  const ligacao = (f.ligacoes ?? []).find((l) => l.id === ligacaoId);
  if (!ligacao) throw new Error(`${f.id}: ligação ausente ${ligacaoId}`);
  const env = ambiente(f, tipoId);
  return ligacao.posicao.map((s) => numero(s, env));
}

describe('pontos elétricos: cadastro (ficha M50)', () => {
  it('são 7 famílias, na ordem da ficha, e todos os ids estão na BIBLIOTECA_MEP', () => {
    expect(PONTOS_ELETRICOS.map((f) => f.id)).toEqual([
      'fam_tomada_dupla',
      'fam_tomada_especifica',
      'fam_interruptor_paralelo',
      'fam_ponto_tv',
      'fam_ponto_dados',
      'fam_ponto_telefone',
      'fam_sensor_presenca',
    ]);
    const idsBiblioteca = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const f of PONTOS_ELETRICOS) expect(idsBiblioteca.has(f.id), f.id).toBe(true);
  });

  for (const f of PONTOS_ELETRICOS) {
    it(`${f.id}: valida sem erro, é dispositivo elétrico de parede`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.disciplina).toBe('eletrico');
      expect(f.categoria).toBe('dispositivo_eletrico');
      expect(f.hospedagem).toBe('parede');
      expect(f.ifc?.classe).toBeDefined();
    });

    it(`${f.id}: tipo padrão existe, todo tipo traz L, A e P e há um símbolo de planta que substitui a geometria`, () => {
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      for (const t of f.tipos) {
        expect(t.valores['L']).toBeDefined();
        expect(t.valores['A']).toBeDefined();
        expect(t.valores['P']).toBeDefined();
      }
      expect(f.simbolos?.length).toBe(1);
      expect(f.simbolos?.[0]?.vistas).toEqual(['planta']);
      expect(f.simbolos?.[0]?.substituiGeometria).toBe(true);
    });

    it(`${f.id}: 6 ligações (força, eletroduto do fundo e 4 entradas laterais/topo/base)`, () => {
      expect((f.ligacoes ?? []).map((l) => l.id).sort()).toEqual(['eletroduto', 'eletroduto_base', 'eletroduto_dir', 'eletroduto_esq', 'eletroduto_topo', 'forca']);
      expect(new Set((f.ligacoes ?? []).map((l) => l.dominio))).toEqual(new Set(['eletrica_forca', 'eletroduto']));
    });
  }
});

describe('pontos elétricos: tomada dupla e tomada de uso específico', () => {
  it('tomada dupla dn20: força em (57, 50, 357) e eletroduto em (57, 50, 300)', () => {
    const f = porId('fam_tomada_dupla');
    // Ficha elet-fix-placa-aparencia: placa 4×4 114 × 114 mm → centro em L / 2 = 57 e hInst + A / 2 = 357.
    expect(posicao(f, 'dn20', 'forca')).toEqual([57, 50, 357]);
    expect(posicao(f, 'dn20', 'eletroduto')).toEqual([57, 50, 300]);
  });

  it('tomada dupla: dois tipos por DN (dn20 e dn25), com 114 × 114 × 50', () => {
    const f = porId('fam_tomada_dupla');
    expect(f.tipos.map((t) => t.id)).toEqual(['dn20', 'dn25']);
    for (const t of f.tipos) expect([t.valores['L'], t.valores['A'], t.valores['P']]).toEqual([114, 114, 50]);
  });

  it('tomada de uso específico: quatro tipos, com o tipo padrão tue_127', () => {
    const f = porId('fam_tomada_especifica');
    expect(f.tipos.map((t) => t.id)).toEqual(['tue_127', 'tue_220', 'ar_condicionado', 'forno']);
    expect(f.tipoPadrao).toBe('tue_127');
  });

  it('tomada de uso específico ar_condicionado: hInst 2200, força em (38, 50, 2257), potência 1800 e tensão 220', () => {
    const f = porId('fam_tomada_especifica');
    const env = ambiente(f, 'ar_condicionado');
    expect(env['hInst']).toBe(2200);
    expect(numero('hInst', env)).toBe(2200);
    // Ficha elet-fix-placa-aparencia: placa 4×2 retrato 76 × 114 mm → centro em 38 e 2200 + 57 = 2257.
    expect(posicao(f, 'ar_condicionado', 'forca')).toEqual([38, 50, 2257]);
    expect(numero('potencia', env)).toBe(1800);
    expect(numero('tensao', env)).toBe(220);
  });
});

describe('pontos elétricos: interruptor, comunicação e sensor', () => {
  it('interruptor paralelo e intermediário: 2 tipos com o mesmo tamanho 76 × 114 e altura 1,10 m', () => {
    const f = porId('fam_interruptor_paralelo');
    expect(f.tipos.map((t) => t.id)).toEqual(['paralelo', 'intermediario']);
    // Ficha elet-fix-placa-aparencia: placa 4×2 retrato 76 × 114 mm.
    for (const t of f.tipos) expect([t.valores['L'], t.valores['A'], t.valores['P'], t.valores['hInst']]).toEqual([76, 114, 50, 1100]);
  });

  it('sensor de presença usa IFCSENSOR', () => {
    expect(porId('fam_sensor_presenca').ifc?.classe).toBe('IFCSENSOR');
  });

  it('pontos de TV, dados, telefone e sensor começam em 0 W e 127 V', () => {
    for (const id of ['fam_ponto_tv', 'fam_ponto_dados', 'fam_ponto_telefone', 'fam_sensor_presenca']) {
      const f = porId(id);
      const env = ambiente(f, f.tipoPadrao ?? f.tipos[0]!.id);
      expect(numero('potencia', env), id).toBe(0);
      expect(numero('tensao', env), id).toBe(127);
    }
  });

  it('a ligação de força leva potência e tensão às propriedades do ponto', () => {
    for (const f of PONTOS_ELETRICOS) {
      const forca = (f.ligacoes ?? []).find((l) => l.id === 'forca');
      expect(forca?.dominio).toBe('eletrica_forca');
      expect(Object.keys(forca?.propriedades ?? {}).sort()).toEqual(['potencia', 'tensao']);
    }
  });
});
