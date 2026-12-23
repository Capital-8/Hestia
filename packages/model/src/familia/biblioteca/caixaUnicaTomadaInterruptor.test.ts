import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { createEmptyProject, migrateProject } from '../../index.ts';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP, familiaDaBiblioteca } from './index.ts';
import { tamanhoCaixaEmbutida } from './eletricaEncaixe.ts';

/*
 * Caixa única para tomada e interruptor (dono, 2026-12-22): toda peça de tomada/interruptor com placa 4×2 (largura até
 * 80 mm) usa a mesma caixa 4×2; 4×4 só quando a placa é de fato 4×4 (114 mm). A placa cobre a boca da caixa e o projeto
 * salvo continua abrindo. Valores literais de referência em mm: caixa 4×2 50 × 100, caixa 4×4 100 × 100, placa 4×2
 * 76 × 114, placa 4×4 114 × 114.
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

function ativo(c: Corpo, env: Env): boolean {
  if (c.quando === undefined) return true;
  const r = tentar(c.quando, env);
  return r.ok && r.valor === true;
}

function retanguloDe(c: Corpo, campo: 'largura' | 'altura'): string {
  if (c.forma.tipo !== 'extrusao') throw new Error(`${c.id}: forma não extrudada`);
  const p = c.forma.perfil;
  if (p.tipo !== 'retangulo' && p.tipo !== 'retanguloOco') throw new Error(`${c.id}: perfil não retangular`);
  return p[campo];
}

const COM_CAIXA = (() => {
  const vistos = new Set<string>();
  const out: Familia[] = [];
  for (const f of [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP]) {
    if (vistos.has(f.id) || f.caixaEmbutida === undefined) continue;
    vistos.add(f.id);
    out.push(f);
  }
  return out;
})();

describe('caixa única de tomada e interruptor: 4×2 para placa até 80 mm e 4×4 só para placa 4×4', () => {
  it('a varredura cobre todas as peças com caixa embutida, inclusive tomada dupla e interruptor + tomada', () => {
    expect(COM_CAIXA.length).toBeGreaterThanOrEqual(20);
    const ids = new Set(COM_CAIXA.map((f) => f.id));
    for (const id of ['fam_tomada_dupla', 'fam_interruptor_tomada', 'fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_placa_modular']) {
      expect(ids.has(id), id).toBe(true);
    }
    for (const id of ['fam_tomada_dupla', 'fam_interruptor_tomada'] as const) {
      const f = familiaDaBiblioteca(id)!;
      expect(f.caixaEmbutida, id).toBe('4x2');
      for (const t of f.tipos) expect([t.valores['L'], t.valores['A']], `${id}/${t.id}`).toEqual([76, 114]);
    }
  });

  for (const f of COM_CAIXA) {
    for (const tipo of f.tipos) {
      it(`${f.id}/${tipo.id}: caixa coerente com a largura da placa, placa cobre a boca e centro coincide`, () => {
        const env = ambiente(f, tipo.id);
        const L = numero('L', env);
        const A = numero('A', env);
        const esperado = L <= 80 ? '4x2' : '4x4';
        expect(tamanhoCaixaEmbutida(f, L), `${f.id}/${tipo.id}`).toBe(esperado);
        expect(f.caixaEmbutida === 'auto' || f.caixaEmbutida === esperado, `${f.id}/${tipo.id}`).toBe(true);

        const espelho = (f.corpos ?? []).find((c) => c.id === 'espelho');
        expect(espelho, `${f.id}.espelho`).toBeDefined();
        const placaL = numero(retanguloDe(espelho!, 'largura'), env);
        const placaA = numero(retanguloDe(espelho!, 'altura'), env);
        expect(placaL).toBeCloseTo(L, 9);
        expect(placaA).toBeCloseTo(A, 9);

        const caixas = (f.corpos ?? []).filter((c) => c.id.startsWith('caixaFundo') && ativo(c, env));
        expect(caixas.length, `${f.id}/${tipo.id}`).toBe(2);
        const caixa = caixas.find((c) => c.id === `caixaFundo${esperado}`)!;
        expect(caixa, `${f.id}/${tipo.id}`).toBeDefined();
        expect(caixas.some((c) => c.id === `caixaFundo${esperado === '4x2' ? '4x4' : '4x2'}`)).toBe(false);
        const caixaL = numero(retanguloDe(caixa, 'largura'), env);
        const caixaA = numero(retanguloDe(caixa, 'altura'), env);
        expect([caixaL, caixaA], `${f.id}/${tipo.id}`).toEqual(esperado === '4x2' ? [50, Math.min(100, A)] : [Math.min(100, L), Math.min(100, A)]);
        expect(placaL, `${f.id}: placa cobre a boca em largura`).toBeGreaterThanOrEqual(caixaL);
        expect(placaA, `${f.id}: placa cobre a boca em altura`).toBeGreaterThanOrEqual(caixaA);
        expect(numero(caixa.quadro.origem[0]!, env)).toBeCloseTo(numero(espelho!.quadro.origem[0]!, env), 9);
        expect(numero(caixa.quadro.origem[2]!, env)).toBeCloseTo(numero(espelho!.quadro.origem[2]!, env), 9);
        expect(caixa.material).toBe(esperado === '4x2' ? 'mat_pvc_amarelo' : 'mat_pvc_laranja');
      });
    }
  }

  it('tomada e interruptor de placa 4×2 usam exatamente a mesma caixa (mesmos ids, material e medidas)', () => {
    const assinatura = (f: Familia): string => {
      const env = ambiente(f);
      return (f.corpos ?? [])
        .filter((c) => c.id.startsWith('caixaFundo') && ativo(c, env))
        .map((c) => `${c.id}:${c.material}:${retanguloDe(c, 'largura')}x${retanguloDe(c, 'altura')}`)
        .sort()
        .join('|');
    };
    const tomadas = COM_CAIXA.filter((f) => f.id.includes('tomada') && numero('L', ambiente(f)) <= 80);
    const interruptores = COM_CAIXA.filter((f) => f.id.includes('interruptor') && numero('L', ambiente(f)) <= 80);
    expect(tomadas.length).toBeGreaterThan(0);
    expect(interruptores.length).toBeGreaterThan(0);
    const esperada = assinatura(familiaDaBiblioteca('fam_tomada_2p_t')!);
    expect(esperada).toContain('caixaFundo4x2:mat_pvc_amarelo:50xmin(100, A)');
    for (const f of [...tomadas, ...interruptores]) expect(assinatura(f), f.id).toBe(esperada);
  });

  it('projeto salvo com tomada dupla e interruptor + tomada abre sem erro e mantém as peças', () => {
    const base = createEmptyProject('caixa unica');
    for (const [id, familyId, order, x] of [
      ['t', 'fam_tomada_dupla', 1, 1],
      ['i', 'fam_interruptor_tomada', 2, 3],
    ] as const) {
      base.elements[id] = {
        id, kind: 'component', familyId, typeId: 'dn20', levelId: base.levels[0]!.id, order,
        x, y: 2, z: 0, rotation: 0, mirrored: false, mark: id.toUpperCase(),
      };
    }
    const p = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    const aberto = migrateProject(p) as unknown as { schemaVersion: number; elements: Record<string, { familyId: string }> };
    expect(aberto.schemaVersion).toBe(37);
    expect(aberto.elements.t!.familyId).toBe('fam_tomada_dupla');
    expect(aberto.elements.i!.familyId).toBe('fam_interruptor_tomada');
  });
});
