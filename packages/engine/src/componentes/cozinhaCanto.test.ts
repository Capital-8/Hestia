import {
  dividirVao,
  familiaDaBiblioteca,
  preencherVao,
  resolverVaosCaixaria,
  validarFamilia,
  type Familia,
  type Parametro,
  type Valor,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { conferirFamilia, type ResultadoConferencia } from './conferenciaFamilia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * F8 — Canto em L (D9): a conferência não pode acusar as peças da ala lateral/tampo fora do contorno, e o Interior
 * (Prateleira, Divisória e Gavetas) precisa gerar peças dentro da ala frontal. Valores de referência literais.
 */

const biblioteca = familiaDaBiblioteca;
const FAMILIA_CANTO_L = familiaDaBiblioteca('fam_canto_l')!;

function conferir(f: Familia, tipoId = f.tipoPadrao, valores?: Record<string, Valor>): { conf: ResultadoConferencia; erros: unknown[] } {
  const r = resolverFamilia(f, {
    ...(tipoId === undefined ? {} : { tipoId }),
    ...(valores === undefined ? {} : { valores }),
    biblioteca,
  });
  const conf = conferirFamilia({ familia: f, pecas: r.pecas, env: r.env, errosResolucao: r.erros });
  return { conf, erros: r.erros };
}

function extremos(p: Parametro): Valor[] {
  if (p.tipo === 'comprimento' || p.tipo === 'numero' || p.tipo === 'inteiro') {
    return p.min !== undefined && p.max !== undefined ? [p.min, p.max] : [];
  }
  if (p.tipo === 'chapa') return (p.opcoes ?? []).map((o) => o.valor);
  return [];
}

describe('Canto em L (D9): conferência sem erros falsos', () => {
  it('abre sem achados em todos os tipos, no tipo padrão e nos extremos dos parâmetros', () => {
    expect(validarFamilia(FAMILIA_CANTO_L)).toEqual([]);
    for (const tipo of FAMILIA_CANTO_L.tipos) {
      const { conf, erros } = conferir(FAMILIA_CANTO_L, tipo.id);
      expect(erros, tipo.id).toEqual([]);
      expect(conf.achados, tipo.id).toEqual([]);
    }
    const { conf: semTipo, erros: errosSemTipo } = conferir(FAMILIA_CANTO_L, 'sem_tipo');
    expect(errosSemTipo).toEqual([]);
    expect(semTipo.achados).toEqual([]);
    for (const p of FAMILIA_CANTO_L.parametros.filter((q) => q.formula === undefined)) {
      for (const v of extremos(p)) {
        const { conf, erros } = conferir(FAMILIA_CANTO_L, FAMILIA_CANTO_L.tipoPadrao, { [p.id]: v });
        expect(erros, `${p.id}=${String(v)}`).toEqual([]);
        expect(conf.achados, `${p.id}=${String(v)}`).toEqual([]);
      }
    }
    // As duas alas e o tampo continuam resolvidos como peças.
    const r = resolverFamilia(FAMILIA_CANTO_L, { tipoId: 'L90', biblioteca });
    expect(r.pecas.filter((p) => p.deAninhado === 'ala1')).toHaveLength(9);
    expect(r.pecas.filter((p) => p.deAninhado === 'ala2')).toHaveLength(9);
    expect(r.pecas.filter((p) => p.papel === 'tampo')).toHaveLength(1);
  });
});

describe('Canto em L (D9): editar o interior pela caixaria', () => {
  it('Prateleira, Divisória e Gavetas agem na ala frontal sem duplicar a carcaça nem acusar erro', () => {
    const f = structuredClone(FAMILIA_CANTO_L);
    const r0 = resolverFamilia(f, { tipoId: 'L90', biblioteca });
    expect(f.caixaria).toBeDefined();
    expect(resolverVaosCaixaria(f, r0.env).map((v) => v.id)).toEqual(['raiz']);

    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
    const r1 = resolverFamilia(f, { tipoId: 'L90', biblioteca });
    const prat = r1.pecas.find((p) => p.id.startsWith('cx_prat_'));
    expect(prat).toBeDefined();
    // Ala frontal 900 × 560 × 720 (rodapé 100, chapa 18, tampo 25): interior x 18..882, y 0..539, z 118..677.
    expect(prat!.origem).toEqual([0.018, 0, 0.3885]);
    expect(prat!.extensao).toEqual([0.864, 0.539, 0.018]);
    expect(conferirFamilia({ familia: f, pecas: r1.pecas, env: r1.env, errosResolucao: r1.erros }).achados).toEqual([]);

    const d = structuredClone(FAMILIA_CANTO_L);
    expect(dividirVao(d, 'raiz', 'x', 'proporcional', 0.5)).toBeNull();
    const r2 = resolverFamilia(d, { tipoId: 'L90', biblioteca });
    const div = r2.pecas.find((p) => p.id.startsWith('cx_div_'));
    expect(div).toBeDefined();
    expect(div!.origem).toEqual([0.441, 0, 0.118]);
    expect(div!.extensao).toEqual([0.018, 0.539, 0.559]);

    const g = structuredClone(FAMILIA_CANTO_L);
    expect(preencherVao(g, 'raiz', { tipo: 'gavetas', quantidade: 2, montagem: 'sobreposta' })).toBeNull();
    const rg = resolverFamilia(g, { tipoId: 'L90', biblioteca });
    expect(rg.pecas.filter((p) => p.id.startsWith('cx_gav_frente_'))).toHaveLength(2);
    // A caixaria não duplica a carcaça da ala (latE/latD/base/travessas/fundo/rodapé continuam só no aninhado).
    expect(rg.pecas.some((p) => p.id.startsWith('cx_latE'))).toBe(false);
    expect(rg.pecas.filter((p) => p.id === 'cx_base')).toHaveLength(0);
  });
});
