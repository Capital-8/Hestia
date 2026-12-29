import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { familiaDaBiblioteca } from './index.ts';
import { zInicialNoNivel } from '../../luminaria.ts';
import { createEmptyProject } from '../../defaults.ts';

/*
 * Semelhança e faces das caixas reais (ficha elet-caixas). Referências escolhidas (valores típicos de mercado, conferir):
 * 4×2 em pé = 51 × 102 × 50 mm (nominal 4" × 2" com profundidade típica dentro da faixa 45–54); 4×4 e octogonal = 102 × 102 × 50;
 * passagem de sobrepor e de piso = 100/150/200 × 100/150/200 × 60; caixa de luminária = 100 × 100 × 50. Tudo literal.
 */

function ambiente(f: Familia, tipoId?: string): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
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

function num(expr: string, env: Env): number {
  const r = tentar(expr, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${expr}`);
  return r.valor;
}

function vetor(v: readonly string[], env: Env): number[] {
  return v.map((s) => num(s, env));
}

function corpo(f: Familia, id: string): Corpo {
  const c = f.corpos?.find((x) => x.id === id);
  if (!c) throw new Error(`corpo ausente: ${f.id}.${id}`);
  return c;
}

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

function dentroDe5PorCento(modelo: number, referencia: number): void {
  expect(Math.abs(modelo - referencia) / referencia).toBeLessThanOrEqual(0.05);
}

/** A posição está na superfície do envelope [min, max] e a direção aponta para fora da face. */
function conferirLigacaoNaSuperficie(pos: number[], dir: number[], min: number[], max: number[]): void {
  const eps = 1e-6;
  let faces = 0;
  for (let i = 0; i < 3; i++) {
    const p = pos[i]!;
    const d = dir[i]!;
    if (Math.abs(p - min[i]!) <= eps && d <= -0.999) faces++;
    if (Math.abs(p - max[i]!) <= eps && d >= 0.999) faces++;
  }
  expect(faces, `ligação fora da superfície ou para dentro: ${JSON.stringify({ pos, dir, min, max })}`).toBeGreaterThanOrEqual(1);
  expect(Math.hypot(...dir)).toBeCloseTo(1, 9);
}

describe('semelhança das caixas reais: medidas dentro de ±5% da referência escolhida', () => {
  for (const [id, ref] of [
    ['fam_caixa_4x2', [51, 102, 50]],
    ['fam_caixa_4x4', [102, 102, 50]],
    ['fam_caixa_octogonal', [102, 102, 50]],
  ] as const) {
    it(`${id}: L, A e P típicos`, () => {
      const f = familia(id);
      const env = ambiente(f);
      dentroDe5PorCento(num('L', env), ref[0]);
      dentroDe5PorCento(num('A', env), ref[1]);
      dentroDe5PorCento(num('P', env), ref[2]);
    });
  }

  it('passagem de sobrepor e de piso têm os três tamanhos 100, 150 e 200 mm (altura/profundidade 60 mm)', () => {
    const fSobrepor = familia('fam_caixa_passagem');
    const fPiso = familia('fam_caixa_passagem_piso');
    for (const tam of [100, 150, 200]) {
      const ts = fSobrepor.tipos.find((x) => x.valores.L === tam);
      expect(ts, `fam_caixa_passagem: tipo ${tam}`).toBeTruthy();
      const es = ambiente(fSobrepor, ts!.id);
      expect(num('L', es)).toBeCloseTo(tam, 9);
      expect(num('A', es)).toBeCloseTo(tam, 9);
      expect(num('P', es)).toBeCloseTo(60, 9);
      const tp = fPiso.tipos.find((x) => x.valores.L === tam);
      expect(tp, `fam_caixa_passagem_piso: tipo ${tam}`).toBeTruthy();
      const ep = ambiente(fPiso, tp!.id);
      expect(num('L', ep)).toBeCloseTo(tam, 9);
      expect(num('P', ep)).toBeCloseTo(tam, 9);
      expect(num('A', ep)).toBeCloseTo(60, 9);
    }
  });

  it('caixa de luminária: 100 × 100 × 50 mm típicos e embutida com a frente no forro (z = pé-direito)', () => {
    const f = familia('fam_caixa_luminaria');
    const env = ambiente(f);
    dentroDe5PorCento(num('L', env), 100);
    dentroDe5PorCento(num('P', env), 100);
    dentroDe5PorCento(num('A', env), 50);
    expect(f.montagemTeto).toEqual({ modo: 'embutida', espessuraMm: 0 });
    const p = createEmptyProject('caixa-luminaria');
    expect(zInicialNoNivel(p, f, p.levels[0]!.id, env)).toBe(3);
  });
});

describe('caixas 4×2 e 4×4: estrutura, orelhas, conicidade e knockouts com ligação no furo', () => {
  // Junção elet-hosp (hInst): o envelope das caixas sobe pela altura de instalação padrão da família (0,30 m e 1,10 m);
  // só as cotas esperadas mudam por isso.
  for (const [id, material, hInst] of [['fam_caixa_4x2', 'comp_pvc_amarelo_opaco', 300], ['fam_caixa_4x4', 'comp_pvc_laranja_opaco', 1100]] as const) {
    it(`${id}: parede, fundo, paredes cônicas, orelhas e knockouts de 1/2, 3/4 e 1 polegada`, () => {
      const f = familia(id);
      const env = ambiente(f);
      expect(f.parametros.find((p) => p.id === 'conicidade')?.padrao).toBe(1);
      expect(f.parametros.find((p) => p.id === 'dFix')?.padrao).toBe(60);
      expect(f.parametros.find((p) => p.id === 'dFuro')?.padrao).toBe(4.5);
      for (const cid of ['parede', 'fundo', 'paredeConicaEsq', 'paredeConicaDir', 'paredeConicaSup', 'paredeConicaInf', 'orelhaEsq', 'orelhaDir']) {
        expect(corpo(f, cid).material, cid).toBe(material);
      }
      expect((corpo(f, 'parede').forma as { tipo: string }).tipo).toBe('extrusao');
      const esq = vetor(corpo(f, 'orelhaEsq').quadro.origem, env);
      const dir = vetor(corpo(f, 'orelhaDir').quadro.origem, env);
      expect(Math.hypot(dir[0]! - esq[0]!, dir[1]! - esq[1]!, dir[2]! - esq[2]!)).toBeCloseTo(60, 9);
      for (const orelha of ['orelhaEsq', 'orelhaDir']) {
        const forma = corpo(f, orelha).forma;
        expect(forma.tipo).toBe('extrusao');
        if (forma.tipo === 'extrusao') {
          expect(forma.perfil.tipo).toBe('anel');
          if (forma.perfil.tipo === 'anel') expect(num(forma.perfil.diametroInterno, env)).toBeCloseTo(4.5, 9);
        }
      }
      const L = num('L', env);
      const A = num('A', env);
      const P = num('P', env);
      const min = [0, 0, hInst];
      const max = [L, P, hInst + A];
      const diametros = new Set<number>();
      for (const l of f.ligacoes ?? []) {
        const pos = vetor(l.posicao, env);
        const dir = vetor(l.direcao, env);
        conferirLigacaoNaSuperficie(pos, dir, min, max);
        const k = corpo(f, `nocaute_${l.id}`);
        expect(k.forma.tipo).toBe('extrusao');
        if (k.forma.tipo === 'extrusao' && k.forma.perfil.tipo === 'circulo') diametros.add(Math.round(num(k.forma.perfil.diametro, env)));
        const centro = vetor(k.quadro.origem, env);
        expect(centro[0]).toBeCloseTo(pos[0]!, 6);
        expect(centro[1]).toBeCloseTo(pos[1]!, 6);
        expect(centro[2]).toBeCloseTo(pos[2]!, 6);
      }
      expect([...diametros].sort((a, b) => a - b)).toEqual([20, 25, 32]);
      expect((f.ligacoes ?? []).map((l) => l.id)).toContain('a');
      expect((f.ligacoes ?? []).map((l) => l.id)).toContain('b');
      expect((f.ligacoes ?? []).map((l) => l.id)).toContain('c');
      expect((f.ligacoes ?? []).map((l) => l.id)).toContain('d');
      expect((f.ligacoes ?? []).map((l) => l.id)).toContain('e');
    });
  }
});

describe('caixa octogonal: oito lados, fundo e tampa, orelhas e furo central', () => {
  it('corpo octogonal com knockouts nas laterais/topo/base/fundo e furo central de fixação no fundo', () => {
    const f = familia('fam_caixa_octogonal');
    const env = ambiente(f);
    const parede = corpo(f, 'parede').forma;
    expect(parede.tipo).toBe('extrusao');
    if (parede.tipo === 'extrusao') {
      expect(parede.perfil.tipo).toBe('anel');
      if (parede.perfil.tipo === 'anel') expect(parede.perfil.segmentos).toBe('8');
    }
    expect(corpo(f, 'fundo').forma.tipo).toBe('extrusao');
    expect(corpo(f, 'tampa').papel).toBe('tampa');
    expect(corpo(f, 'furoFixacao').forma.tipo).toBe('extrusao');
    const furo = corpo(f, 'furoFixacao').forma;
    if (furo.tipo === 'extrusao' && furo.perfil.tipo === 'anel') expect(num(furo.perfil.diametroInterno, env)).toBeCloseTo(4.5, 9);
    const L = num('L', env);
    const A = num('A', env);
    const P = num('P', env);
    const min = [0, 0, 0];
    const max = [L, P, A];
    expect((f.ligacoes ?? []).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    for (const l of f.ligacoes ?? []) {
      conferirLigacaoNaSuperficie(vetor(l.posicao, env), vetor(l.direcao, env), min, max);
      expect(corpo(f, `nocaute_${l.id}`).forma.tipo).toBe('extrusao');
    }
  });
});

describe('caixas de passagem: tampa parafusada, buchas e entradas nas 4 laterais e no fundo', () => {
  it('sobrepor: fundo em y = 0, corpo para −Y, 5 entradas em relevo, 2 parafusos de 1/4 de volta e entradas a..e', () => {
    const f = familia('fam_caixa_passagem');
    const env = ambiente(f);
    expect(corpo(f, 'tampa').papel).toBe('tampa');
    expect(corpo(f, 'fundo').nome).toBe('Fundo');
    for (const p of ['p1', 'p2']) expect(corpo(f, p).nome).toContain('Parafuso');
    expect((f.corpos ?? []).filter((c) => c.nome.includes('Parafuso'))).toHaveLength(2);
    for (const b of ['esq', 'dir', 'topo', 'base', 'fundo']) expect(corpo(f, `bucha_${b}`).forma.tipo).toBe('extrusao');
    expect((f.ligacoes ?? []).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    const L = num('L', env);
    const A = num('A', env);
    const P = num('P', env);
    for (const l of f.ligacoes ?? []) conferirLigacaoNaSuperficie(vetor(l.posicao, env), vetor(l.direcao, env), [0, -P, 2000], [L, 0, 2000 + A]);
  });

  it('piso: tampa no piso (z = hInst), corpo embutido abaixo, 5 buchas, 4 parafusos e entradas nas 4 laterais e no fundo', () => {
    const f = familia('fam_caixa_passagem_piso');
    const env = ambiente(f);
    expect(corpo(f, 'tampa').papel).toBe('tampa');
    for (const p of ['p1', 'p2', 'p3', 'p4']) expect(corpo(f, p).nome).toContain('Parafuso');
    for (const b of ['esq', 'dir', 'frente', 'tras', 'fundo']) expect(corpo(f, `bucha_${b}`).forma.tipo).toBe('extrusao');
    expect((f.ligacoes ?? []).map((l) => l.id)).toEqual(['eletroduto', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_frente', 'eletroduto_tras']);
    const L = num('L', env);
    const P = num('P', env);
    const A = num('A', env);
    for (const l of f.ligacoes ?? []) conferirLigacaoNaSuperficie(vetor(l.posicao, env), vetor(l.direcao, env), [0, 0, -A], [L, P, 0]);
  });
});

describe('caixa de luminária: todas as entradas nas faces certas', () => {
  it('seis entradas axiais (4 laterais, base e fundo), no centro da face e para fora', () => {
    const f = familia('fam_caixa_luminaria');
    const env = ambiente(f);
    expect(corpo(f, 'parede').forma.tipo).toBe('extrusao');
    expect(corpo(f, 'fundo').forma.tipo).toBe('extrusao');
    for (const b of ['esq', 'dir', 'frente', 'tras', 'base', 'fundo']) expect(corpo(f, `bucha_${b}`).forma.tipo).toBe('extrusao');
    const L = num('L', env);
    const A = num('A', env);
    const P = num('P', env);
    const esperado: Record<string, { pos: number[]; dir: number[] }> = {
      eletroduto_esq: { pos: [0, P / 2, A / 2], dir: [-1, 0, 0] },
      eletroduto_dir: { pos: [L, P / 2, A / 2], dir: [1, 0, 0] },
      eletroduto_frente: { pos: [L / 2, 0, A / 2], dir: [0, -1, 0] },
      eletroduto_tras: { pos: [L / 2, P, A / 2], dir: [0, 1, 0] },
      eletroduto_base: { pos: [L / 2, P / 2, 0], dir: [0, 0, -1] },
      eletroduto_fundo: { pos: [L / 2, P / 2, A], dir: [0, 0, 1] },
    };
    expect((f.ligacoes ?? []).map((l) => l.id)).toEqual(Object.keys(esperado));
    for (const l of f.ligacoes ?? []) {
      const e = esperado[l.id]!;
      const pos = vetor(l.posicao, env);
      expect(pos).toHaveLength(3);
      pos.forEach((v, i) => expect(v).toBeCloseTo(e.pos[i]!, 9));
      expect(vetor(l.direcao, env)).toEqual(e.dir);
      conferirLigacaoNaSuperficie(pos, vetor(l.direcao, env), [0, 0, 0], [L, P, A]);
    }
  });
});
