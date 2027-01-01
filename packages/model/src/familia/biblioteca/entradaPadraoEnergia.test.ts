import { describe, expect, it } from 'vitest';
import { tentar } from '../expressao.ts';
import type { Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { FAMILIA_PADRAO_ENTRADA_ENERGIA as F, PADRAO_ENTRADA } from './entradaPadraoEnergia.ts';

/** Parâmetros do tipo com as trocas pedidas; os calculados vêm em ordem de dependência. */
function ambiente(tipoId: string, troca: Record<string, Valor> = {}): Record<string, Valor> {
  const tipo = F.tipos.find((t) => t.id === tipoId)!;
  const env: Record<string, Valor> = {};
  for (const p of F.parametros) {
    if (p.formula === undefined) { env[p.id] = troca[p.id] ?? tipo.valores[p.id] ?? p.padrao; continue; }
    const r = tentar(p.formula, env);
    expect(r.ok, `${p.id} = ${p.formula}`).toBe(true);
    if (r.ok) env[p.id] = r.valor;
  }
  return env;
}

function numero(f: string, env: Record<string, Valor>): number {
  const r = tentar(f, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${f}`);
  return r.valor;
}

describe('padrão de entrada de energia', () => {
  it('valida sem erro e traz os tipos monofásico, bifásico e trifásico', () => {
    expect(PADRAO_ENTRADA).toEqual([F]);
    expect(validarFamilia(F).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(F.tipos.map((t) => t.valores.fases)).toEqual([1, 2, 3, 3]);
    expect(F.pecas).toEqual([]);
  });

  it('diz de onde vem o arranjo e que não é aprovado por nenhuma concessionária', () => {
    expect(F.descricao).toContain('N-321.0001');
    expect(F.descricao).toContain('confira tudo com a concessionária local');
    expect(F.descricao).toContain('não é aprovada por nenhuma concessionária');
  });

  it('segue as medidas do documento', () => {
    const mono = ambiente('mono');
    // Poste de 7 m: 1,30 m enterrados e 5,70 m acima do solo.
    expect(mono.engaste).toBeCloseTo(1300, 3);
    expect([mono.Ac, mono.Pc, mono.hTopo]).toEqual([420, 140, 1800]);
    expect(ambiente('tri')).toMatchObject({ Ac: 520, Pc: 180 });
    const mureta = ambiente('mono', { montagem: 'mureta' });
    expect(mureta.prof).toBe(350);
    expect((mureta.xCx as number) - (mureta.xM as number)).toBeGreaterThanOrEqual(100);
    expect(mureta.hM).toBe(2000);
    for (const saida of ['subterranea', 'aerea']) {
      const e = ambiente('tri_mureta', { saida });
      expect((e.z1 as number) - (e.zT as number)).toBeGreaterThanOrEqual(300);
      expect((e.z2 as number) - (e.zTS as number)).toBeGreaterThanOrEqual(300);
    }
    // 50 cm entre a medição e a caixa de inspeção (aro de 312 mm).
    expect((mono.yI as number) - 156 - (mono.prof as number)).toBe(500);
  });

  it('tem a chegada do ramal, a saída para a casa e o aterramento, para fora', () => {
    expect(F.ligacoes!.map((l) => [l.id, l.dominio, l.fluxo])).toEqual([
      ['ramal_ligacao', 'eletrica_forca', 'entrada'],
      ['saida_subterranea', 'eletroduto', 'saida'],
      ['saida_aerea', 'eletrica_forca', 'saida'],
      ['aterramento', 'eletrica_forca', 'ambos'],
    ]);
    for (const tipo of F.tipos) {
      for (const ramal of [true, false]) {
        const env = ambiente(tipo.id, { ramal });
        const l = F.ligacoes![0]!;
        expect(l.direcao.map((e) => numero(e, env))).toEqual([0, -1, 0]);
        expect(numero(l.posicao[1], env)).toBeLessThan(env.yP as number);
        expect(numero(l.posicao[2], env)).toBeGreaterThan(5000);
      }
    }
  });
});
