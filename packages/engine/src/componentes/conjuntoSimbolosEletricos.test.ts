import { describe, expect, it } from 'vitest';
import type { PrimitivoResolvido } from './corposTipos.ts';
import {
  BIBLIOTECA_MEP,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  type Component,
  type ConjuntoSimbolos,
  type Familia,
  type Project,
} from '@hestia/model';
import {
  desenhoParaSimboloResolvido,
  estatisticasSimbolosConjunto,
  simbolosDoComponenteNoConjunto,
  varianteDaAltura,
  zerarEstatisticasSimbolosConjunto,
} from './conjuntoSimbolosResolvidos.ts';

const familiaDe = (id: string): Familia => {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};

function projetoCom(familiaId: string, valores?: Component['values'], tipoId: string | null = null): Project {
  const p = createEmptyProject('t');
  const f = familiaDe(familiaId);
  p.componentFamilies = { [f.id]: f };
  p.elements.c1 = {
    id: 'c1', kind: 'component', familyId: f.id, typeId: tipoId, levelId: p.levels[0]!.id, order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1', ...(valores ? { values: valores } : {}),
  };
  return p;
}

const componente = (p: Project): Component => p.elements.c1 as Component;

const area = (pts: ReadonlyArray<readonly [number, number]>): number => {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
};

describe('desenhos elétricos do conjunto padrão: variantes, âncora e escala', () => {
  it('variante da tomada pelos limites literais de altura', () => {
    expect(varianteDaAltura('fam_tomada_2p_t', 800)).toBe('baixa');
    expect(varianteDaAltura('fam_tomada_2p_t', 801)).toBe('media');
    expect(varianteDaAltura('fam_tomada_2p_t', 1650)).toBe('media');
    expect(varianteDaAltura('fam_tomada_2p_t', 1651)).toBe('alta');
    expect(varianteDaAltura('fam_tomada_dupla', 300)).toBe('baixa');
    expect(varianteDaAltura('fam_tomada_especifica', 2200)).toBe('alta');
    expect(varianteDaAltura('fam_interruptor_simples', 300)).toBeUndefined();
  });

  it('a tomada resolve a variante pela altura de instalação (baixa vazia, média metade, alta cheia)', () => {
    const padrao = conjuntoPadraoDoPrograma();
    const preenchimentos = (hInst: number): Array<Extract<PrimitivoResolvido, { tipo: 'mascara' }>> => {
      const p = projetoCom('fam_tomada_2p_t', { hInst });
      const simb = simbolosDoComponenteNoConjunto(p, componente(p), padrao, 100)!;
      expect(simb).toHaveLength(1);
      return simb[0]!.primitivos.filter((q): q is Extract<PrimitivoResolvido, { tipo: 'mascara' }> => q.tipo === 'mascara' && q.preenchimento === true);
    };
    expect(preenchimentos(300)).toHaveLength(0);
    const media = preenchimentos(1200);
    expect(media).toHaveLength(1);
    expect(area(media[0]!.pontos)).toBeCloseTo(0.02625, 6);
    const alta = preenchimentos(2000);
    expect(alta).toHaveLength(1);
    expect(area(alta[0]!.pontos)).toBeCloseTo(0.0525, 6);
  });

  it('a âncora fundo-centro fica em (L/2, P) independente da escala', () => {
    const p = projetoCom('fam_tomada_2p_t', { hInst: 300 });
    const conjunto: ConjuntoSimbolos = {
      id: 'fundo', nome: 'Fundo', origem: 'escritorio', escala: 'papel',
      desenhos: {
        fam_tomada_2p_t: {
          id: 'desenho_fundo', nome: 'Fundo', vistas: ['planta'], plano: 'xy', ancora: 'fundo-centro',
          primitivos: [{ tipo: 'linha', de: [0, 0], ate: [10, 0] }],
        },
      },
    };
    p.conjuntosSimbolos = [conjunto];
    for (const escala of [20, 50, 100]) {
      const fundo = simbolosDoComponenteNoConjunto(p, componente(p), conjunto, escala)![0]!.primitivos[0]!;
      expect(fundo.tipo, `escala ${escala}`).toBe('linha');
      if (fundo.tipo === 'linha') {
        // Ficha elet-fix-placa-aparencia: a placa 4×2 retrato tem L = 76 mm, então a âncora fundo-centro fica em 38 mm.
        expect(fundo.de).toEqual([0.038, 0.05]);
        expect(fundo.ate[0]).toBeCloseTo(0.038 + (10 * escala) / 1000, 9);
        expect(fundo.ate[1]).toBe(0.05);
      }
    }
  });

  it('o âncora centro usa o centro da família', () => {
    const familia = familiaDe('fam_luminaria_plafon_redondo');
    const p = projetoCom('fam_luminaria_plafon_redondo');
    const c: ConjuntoSimbolos = {
      id: 'centro', nome: 'Centro', origem: 'escritorio', escala: 'papel',
      desenhos: {
        [familia.id]: { id: 'desenho_c', nome: 'C', vistas: ['planta'], plano: 'xy', ancora: 'centro', primitivos: [{ tipo: 'linha', de: [0, 0], ate: [10, 0] }] },
      },
    };
    p.conjuntosSimbolos = [c];
    for (const escala of [20, 50, 100]) {
      const prim = simbolosDoComponenteNoConjunto(p, componente(p), c, escala)![0]!.primitivos[0]!;
      expect(prim.tipo).toBe('linha');
      // L = P = 300 mm: centro em (0,15; 0,15).
      if (prim.tipo === 'linha') expect(prim.de).toEqual([0.15, 0.15]);
    }
  });

  it('o tamanho no papel é o mesmo em 1:20, 1:50 e 1:100 (círculo de 5 mm de papel)', () => {
    const p = projetoCom('fam_luminaria_plafon_redondo');
    const padrao = conjuntoPadraoDoPrograma();
    const raios: Array<[number, number]> = [[20, 0.05], [50, 0.125], [100, 0.25]];
    for (const [escala, esperado] of raios) {
      const simb = simbolosDoComponenteNoConjunto(p, componente(p), padrao, escala)!;
      const arco = simb[0]!.primitivos.find((q) => q.tipo === 'arco');
      expect(arco, `escala ${escala}`).toBeDefined();
      if (arco?.tipo === 'arco') expect(arco.raio).toBeCloseTo(esperado, 9);
    }
  });

  it('desenhoParaSimboloResolvido mantém o comportamento antigo sem âncora', () => {
    const s = desenhoParaSimboloResolvido({
      id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy',
      primitivos: [{ tipo: 'preenchimento', pontos: [[0, 0], [10, 0], [0, 10]] }],
    }, 50);
    const p = s.primitivos[0]!;
    expect(p.tipo).toBe('mascara');
    if (p.tipo === 'mascara') {
      expect(p.borda).toBe(false);
      expect(p.preenchimento).toBe(true);
      expect(p.pontos).toEqual([[0, 0], [0.5, 0], [0, 0.5]]);
    }
  });

  it('resolve o mesmo desenho uma vez por conjunto+chave+escala (cache)', () => {
    const p = createEmptyProject('cache');
    const c: ConjuntoSimbolos = {
      id: 'cache', nome: 'Cache', origem: 'escritorio', escala: 'papel',
      desenhos: {
        fam_cache_teste: {
          id: 'desenho_cache', nome: 'Cache', vistas: ['planta'], plano: 'xy',
          primitivos: [{ tipo: 'linha', de: [0, 0], ate: [10, 0] }],
        },
      },
    };
    p.conjuntosSimbolos = [c];
    const comp = { id: 'c1', kind: 'component', familyId: 'fam_cache_teste', typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c1' } as Component;
    zerarEstatisticasSimbolosConjunto();
    const a = simbolosDoComponenteNoConjunto(p, comp, c, 100);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 1, acertos: 0 });
    const b = simbolosDoComponenteNoConjunto(p, comp, c, 100);
    expect(a).toBe(b);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 1, acertos: 1 });
    simbolosDoComponenteNoConjunto(p, comp, c, 50);
    expect(estatisticasSimbolosConjunto().calculos).toBe(2);
  });
});
