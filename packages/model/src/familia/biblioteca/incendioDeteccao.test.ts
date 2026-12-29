import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { INCENDIO_DETECCAO } from './incendioDeteccao.ts';

/*
 * Ficha M92: detecção e alarme. Este teste fica no modelo (sem o motor) e confere a validação, os ids, a categoria e a
 * disciplina, o IFC, o ponto de força e as ligações de eletroduto de cada família. As posições de referência são literais.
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
  const f = INCENDIO_DETECCAO.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

describe('detecção e alarme: cadastro (ficha M92)', () => {
  it('são 6 famílias com os ids obrigatórios, na ordem da ficha', () => {
    expect(INCENDIO_DETECCAO.map((f) => f.id)).toEqual([
      'fam_inc_detector_fumaca',
      'fam_inc_detector_temperatura',
      'fam_inc_acionador_manual',
      'fam_inc_avisador_sonoro',
      'fam_inc_central_alarme',
      'fam_inc_bloco_emergencia',
    ]);
  });

  it('as 6 famílias entram na BIBLIOTECA_MEP', () => {
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const f of INCENDIO_DETECCAO) expect(ids.has(f.id), f.id).toBe(true);
  });

  for (const f of INCENDIO_DETECCAO) {
    it(`${f.id}: valida sem erro, categoria dispositivo elétrico e disciplina elétrica`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('dispositivo_eletrico');
      expect(f.disciplina).toBe('eletrico');
      expect(f.ifc?.classe).toBeDefined();
    });

    it(`${f.id}: tipo padrão existe, cada tipo traz L, A e P e há ponto de eletroduto`, () => {
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      for (const t of f.tipos) {
        expect(t.valores['L']).toBeDefined();
        expect(t.valores['A']).toBeDefined();
        expect(t.valores['P']).toBeDefined();
      }
      const eletrodutos = (f.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto');
      expect(eletrodutos.length).toBeGreaterThanOrEqual(1);
      for (const l of eletrodutos) expect(l.diametro, `${f.id}.${l.id}`).toBeTruthy();
    });
  }
});

describe('detecção e alarme: detectores de teto', () => {
  it('detectores usam IFCSENSOR', () => {
    expect(porId('fam_inc_detector_fumaca').ifc?.classe).toBe('IFCSENSOR');
    expect(porId('fam_inc_detector_temperatura').ifc?.classe).toBe('IFCSENSOR');
  });

  it('fam_inc_detector_fumaca dn20: ponto de força em (50, 50, 2645), direção (0, 0, 1), laço no domínio incendio e 6 ligações', () => {
    const f = porId('fam_inc_detector_fumaca');
    const env = ambiente(f, 'dn20');
    expect((f.ligacoes ?? []).length).toBe(6);
    const forca = f.ligacoes?.find((l) => l.dominio === 'eletrica_forca');
    if (!forca) throw new Error('sem ponto de força');
    expect(forca.posicao.map((s) => numero(s, env))).toEqual([50, 50, 2645]);
    expect(forca.direcao.map((s) => numero(s, env))).toEqual([0, 0, 1]);
    const laco = f.ligacoes?.find((l) => l.dominio === 'incendio');
    expect(laco?.id).toBe('laco');
    expect(laco?.posicao.map((s) => numero(s, env))).toEqual([25, 50, 2645]);
  });

  it('fam_inc_detector_temperatura dn20: mesmo corpo, laço no domínio incendio e 6 ligações', () => {
    const f = porId('fam_inc_detector_temperatura');
    const env = ambiente(f, 'dn20');
    expect((f.ligacoes ?? []).length).toBe(6);
    const forca = f.ligacoes?.find((l) => l.dominio === 'eletrica_forca');
    if (!forca) throw new Error('sem ponto de força');
    expect(forca.posicao.map((s) => numero(s, env))).toEqual([50, 50, 2645]);
    const laco = f.ligacoes?.find((l) => l.dominio === 'incendio');
    expect(laco?.id).toBe('laco');
    expect(laco?.posicao.map((s) => numero(s, env))).toEqual([25, 50, 2645]);
  });
});

describe('detecção e alarme: dispositivos de parede', () => {
  it('acionador, avisador, central e bloco usam IFCALARM', () => {
    for (const id of ['fam_inc_acionador_manual', 'fam_inc_avisador_sonoro', 'fam_inc_central_alarme', 'fam_inc_bloco_emergencia']) expect(porId(id).ifc?.classe, id).toBe('IFCALARM');
  });

  it('fam_inc_acionador_manual dn20: ponto de força em (45, 0, 1245), laço no domínio incendio, 7 ligações e IFCALARM', () => {
    const f = porId('fam_inc_acionador_manual');
    const env = ambiente(f, 'dn20');
    expect((f.ligacoes ?? []).length).toBe(7);
    const forca = f.ligacoes?.find((l) => l.dominio === 'eletrica_forca');
    if (!forca) throw new Error('sem ponto de força');
    expect(forca.posicao.map((s) => numero(s, env))).toEqual([45, 0, 1245]);
    expect(forca.direcao.map((s) => numero(s, env))).toEqual([0, 1, 0]);
    const laco = f.ligacoes?.find((l) => l.dominio === 'incendio');
    expect(laco?.id).toBe('laco');
    expect(laco?.posicao.map((s) => numero(s, env))).toEqual([27, -25, 1290]);
    expect(f.ifc?.classe).toBe('IFCALARM');
  });

  it('as quatro famílias de parede têm força e as quatro entradas laterais, de topo e de base', () => {
    for (const id of ['fam_inc_acionador_manual', 'fam_inc_avisador_sonoro', 'fam_inc_central_alarme', 'fam_inc_bloco_emergencia']) {
      const f = porId(id);
      const eletrodutos = (f.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => l.id);
      expect(eletrodutos, id).toEqual(['eletroduto', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base']);
    }
  });
});
