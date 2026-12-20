import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP, familiaDaBiblioteca } from './index.ts';
import { INTERRUPTORES_SIMPLES_031 } from './pecasEletricasInterruptores.ts';

/*
 * Ficha elet-fix-placa-modular: a placa modular com 2 e 3 módulos cresce para 4×4 (125 × 125 mm) e os cartões prontos
 * Interruptor duplo e Interruptor triplo têm 2/3 teclas independentes com retornos elétricos próprios. Medidas literais
 * (mm) e alturas literais (mm) escritas à mão; as famílias atuais não mudam.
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

describe('placa modular com 2 e 3 módulos (ficha elet-fix-placa-modular)', () => {
  it('1 módulo permanece 4×2 (80 × 125) e 2 a 6 módulos usam o espelho/caixa 4×4 (125 × 125), com altura 0,30 m', () => {
    const f = familia('fam_placa_modular');
    const um = f.tipos.find((t) => t.id === 'm1')!;
    expect([um.valores['L'], um.valores['A'], um.valores['P'], um.valores['hInst']]).toEqual([80, 125, 50, 300]);
    expect(um.nome).toBe('1 módulo (4×2)');
    for (const n of [2, 3, 4, 5, 6]) {
      const t = f.tipos.find((x) => x.id === `m${n}`)!;
      expect([t.valores['L'], t.valores['A'], t.valores['P'], t.valores['hInst']], `m${n}`).toEqual([125, 125, 50, 300]);
      expect(t.nome, `m${n}`).toContain('4×4');
    }
    expect(f.parametros.find((p) => p.id === 'hInst')?.padrao).toBe(300);
  });

  it('2 e 3 módulos ficam em uma fileira centrada na placa 4×4, sem sair da caixa e sem apertar as teclas', () => {
    const f = familia('fam_placa_modular');
    for (const [tipoId, n, chaves] of [
      ['m2', 2, ['tecla', 'tecla2']],
      ['m3', 3, ['tecla', 'tecla2', 'tecla3']],
    ] as const) {
      const env = ambiente(f, tipoId, { nModulos: n, modulos: chaves.join(',') });
      expect(numero('L', env)).toBe(125);
      expect(numero('A', env)).toBe(125);
      const xs: number[] = [];
      for (let i = 1; i <= n; i++) {
        const x = numero(`nModulos > 3 ? L / 2 + (((i - 1) - 3 * floor((i - 1) / 3)) - 1) * 25 : L / 2 + (i - (nModulos + 1) / 2) * 25`, { ...env, i });
        const z = numero(`hInst + A / 2 + (nModulos > 3 ? (floor((i - 1) / 3) == 0 ? 28 : -28) : 0)`, { ...env, i });
        expect(x, `${tipoId} posição ${i}`).toBeGreaterThanOrEqual(12);
        expect(x, `${tipoId} posição ${i}`).toBeLessThanOrEqual(125 - 12);
        expect(z, `${tipoId} posição ${i}`).toBe(300 + 125 / 2);
        xs.push(x);
      }
      expect(xs.reduce((s, x) => s + x, 0) / xs.length).toBeCloseTo(125 / 2, 9);
      expect(new Set(xs).size).toBe(n);
      if (n === 2) expect(xs.map((x) => Math.round(x * 10) / 10)).toEqual([50, 75]);
      if (n === 3) expect(xs.map((x) => Math.round(x * 10) / 10)).toEqual([37.5, 62.5, 87.5]);
    }
  });

  it('placa modular 4×4 usa a caixa traseira 4×4 (não a 4×2) e mantém o centro em L/2', () => {
    const f = familia('fam_placa_modular');
    const caixa4x2 = f.corpos?.find((c) => c.id === 'caixaFundo4x2');
    const caixa4x4 = f.corpos?.find((c) => c.id === 'caixaFundo4x4');
    const espelho = f.corpos?.find((c) => c.id === 'espelho');
    if (!caixa4x2 || !caixa4x4 || !espelho) throw new Error('corpos esperados ausentes');
    expect(caixa4x4.quando).toBe('L > 80');
    expect(caixa4x2.quando).toBe('L <= 80');
    expect(espelho.quadro.origem[0]).toBe('L / 2');
    for (const tipoId of ['m2', 'm3']) {
      const env = ambiente(f, tipoId);
      expect(tentar(caixa4x4.quando ?? 'L > 80', env)).toEqual({ ok: true, valor: true });
      expect(tentar(caixa4x2.quando ?? 'L <= 80', env)).toEqual({ ok: true, valor: false });
    }
  });

  it('CPU — placa modular m2/m3: validação e avaliação das fórmulas ficam dentro de teto folgado', () => {
    const f = familia('fam_placa_modular');
    const t0 = performance.now();
    for (let rodada = 0; rodada < 100; rodada++) {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      for (const tipoId of ['m2', 'm3']) {
        const env = ambiente(f, tipoId);
        expect(numero('L', env)).toBe(125);
        expect(numero('A', env)).toBe(125);
        expect(numero('hInst', env)).toBe(300);
      }
    }
    const ms = performance.now() - t0;
    // units-ok: medida de diagnóstico do teste de CPU (ms)
    expect(ms).toBeLessThan(1500);
  });
});

describe('cartões prontos Interruptor duplo e Interruptor triplo (ficha elet-fix-placa-modular)', () => {
  it('estão na BIBLIOTECA_MEP com os nomes exatos, sem mudar o Interruptor simples atual', () => {
    expect(INTERRUPTORES_SIMPLES_031.map((f) => f.id)).toEqual(['fam_interruptor_duplo', 'fam_interruptor_triplo']);
    expect(INTERRUPTORES_SIMPLES_031.map((f) => f.nome)).toEqual(['Interruptor duplo', 'Interruptor triplo']);
    const mep = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const f of INTERRUPTORES_SIMPLES_031) {
      expect(mep.has(f.id), f.id).toBe(true);
      expect(f.disciplina).toBe('eletrico');
      expect(f.categoria).toBe('dispositivo_eletrico');
      expect(f.hospedagem).toBe('parede');
      expect(f.ifc?.classe).toBe('IFCSWITCHINGDEVICE');
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro'), f.id).toEqual([]);
      expect(f.parametros.find((p) => p.id === 'hInst')?.padrao).toBe(1100);
      expect(f.tipos.find((t) => t.id === f.tipoPadrao)?.valores['hInst']).toBe(1100);
      expect(f.tipos.find((t) => t.id === f.tipoPadrao)?.valores['L']).toBe(80);
      expect(f.tipos.find((t) => t.id === f.tipoPadrao)?.valores['A']).toBe(125);
      expect(f.tipos.find((t) => t.id === f.tipoPadrao)?.valores['P']).toBe(50);
      expect(f.simbolos?.length).toBe(1);
      expect(f.simbolos?.[0]?.substituiGeometria).toBe(true);
    }
    const atual = familia('fam_interruptor_simples');
    expect(atual.tipos.map((t) => [t.id, t.valores['L'], t.valores['A'], t.valores['hInst']])).toEqual([
      ['simples', 80, 80, 1100],
      ['duplo', 100, 80, 1100],
      ['triplo', 120, 80, 1100],
    ]);
  });

  for (const [id, quantidade] of [['fam_interruptor_duplo', 2], ['fam_interruptor_triplo', 3]] as const) {
    it(`${id}: placa 4×2 80 × 125 × 50, com ${quantidade} teclas independentes e um retorno próprio por tecla`, () => {
      const f = familia(id);
      const env = ambiente(f, 'padrao');
      expect([numero('L', env), numero('A', env), numero('P', env)]).toEqual([80, 125, 50]);
      expect(numero('hInst', env)).toBe(1100);
      const ids = new Set((f.corpos ?? []).map((c) => c.id));
      expect(ids.has('espelho')).toBe(true);
      expect(ids.has('caixaFundo4x2')).toBe(true);
      expect(ids.has('interruptor_face_clara')).toBe(true);
      expect(ids.has('interruptor_face_vermelha')).toBe(true);
      expect(f.corpos?.find((c) => c.id === 'espelho')?.quadro.origem[0]).toBe('L / 2');
      for (let k = 1; k <= quantidade; k++) {
        expect(ids.has(`interruptor_tecla${k}_clara`), `tecla ${k}`).toBe(true);
        expect(ids.has(`interruptor_tecla${k}_vermelha`), `tecla ${k}`).toBe(true);
      }
      expect(ids.has(`interruptor_tecla${quantidade + 1}_clara`)).toBe(false);

      const ligs = f.ligacoes ?? [];
      for (const base of ['forca', 'eletroduto', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base']) {
        expect(ligs.some((l) => l.id === base), base).toBe(true);
      }
      const retornos = (f.ligacoes ?? []).filter((l) => l.id.startsWith('retorno_tecla'));
      expect(retornos.map((l) => l.id)).toEqual(Array.from({ length: quantidade }, (_, i) => `retorno_tecla${i + 1}`));
      const posicoes: Array<[number, number, number]> = [];
      for (const l of retornos) {
        expect(l.dominio).toBe('eletrica_forca');
        expect(l.fluxo).toBe('saida');
        expect(Object.keys(l.propriedades ?? {}).sort()).toEqual(['potencia', 'tensao']);
        const pos: [number, number, number] = [numero(l.posicao[0]!, env), numero(l.posicao[1]!, env), numero(l.posicao[2]!, env)];
        expect(pos[0]).toBeGreaterThanOrEqual(0);
        expect(pos[0]).toBeLessThanOrEqual(80);
        expect(pos[1]).toBe(50);
        expect(pos[2]).toBeGreaterThanOrEqual(1100);
        expect(pos[2]).toBeLessThanOrEqual(1225);
        const dir = l.direcao.map((s) => numero(s, env));
        expect(dir).toEqual([0, 1, 0]);
        for (const outra of posicoes) {
          expect(Math.hypot(pos[0] - outra[0], pos[1] - outra[1], pos[2] - outra[2])).toBeGreaterThan(5);
        }
        posicoes.push(pos);
      }
      const forca = ligs.find((l) => l.id === 'forca')!;
      const posForca: [number, number, number] = [numero(forca.posicao[0]!, env), numero(forca.posicao[1]!, env), numero(forca.posicao[2]!, env)];
      for (const p of posicoes) {
        expect(Math.hypot(p[0] - posForca[0], p[1] - posForca[1], p[2] - posForca[2])).toBeGreaterThan(5);
      }
    });

    it(`${id}: CPU — validação e avaliação de todas as fórmulas ficam dentro de teto folgado`, () => {
      const f = familia(id);
      const t0 = performance.now();
      for (let rodada = 0; rodada < 100; rodada++) {
        expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
        const t = f.tipos.find((x) => x.id === f.tipoPadrao)!;
        const env = ambiente(f, t.id);
        for (const p of f.parametros) {
          if (p.formula !== undefined) expect(tentar(p.formula, env).ok, p.id).toBe(true);
        }
      }
      const ms = performance.now() - t0;
      // units-ok: medida de diagnóstico do teste de CPU (ms)
      expect(ms).toBeLessThan(1500);
    });
  }
});
