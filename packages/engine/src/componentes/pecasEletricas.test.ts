import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  PECAS_ELETRICAS,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  legendaDaVista,
  type Component,
  type Project,
} from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';
import { simboloAtivoParaLegenda, simbolosDoComponenteNoConjunto } from './conjuntoSimbolosResolvidos.ts';
import { quantitativosEletricosDoProjeto } from '../eletrica/quantitativosEletricos.ts';

/*
 * Peças elétricas novas no motor: cada tipo resolve com malha sólida, tem símbolo no conjunto padrão e linha de legenda
 * resolvível; o quantitativo cobre as peças sem tabela por família; as variantes por tipo dos interruptores escolhem
 * o desenho certo.
 */

function volume(positions: number[], indices: number[]): number {
  let v = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
}

function projeto(): Project {
  const p = createEmptyProject('pecas-eletricas-motor');
  p.componentFamilies = {};
  for (const f of BIBLIOTECA_MEP) p.componentFamilies[f.id] = structuredClone(f);
  return p;
}

let ordem = 0;
function componente(p: Project, id: string, familyId: string, typeId: string | null = null): Component {
  const c: Component = {
    id, kind: 'component', familyId, typeId, levelId: p.levels[0]!.id, order: ++ordem,
    x: 1 + (ordem % 10) * 0.5, y: 1 + Math.floor(ordem / 10) * 0.5, z: 0, rotation: 0, mirrored: false, mark: id,
  };
  p.elements[id] = c;
  return c;
}

describe('peças elétricas novas no motor: 3D, símbolo e legenda', () => {
  for (const f of PECAS_ELETRICAS) {
    for (const t of f.tipos) {
      it(`${f.id} (${t.id}): resolve, gera malha sólida de volume positivo e símbolo de planta`, () => {
        const r = resolverFamilia(f, { tipoId: t.id });
        expect(r.erros).toEqual([]);
        expect((r.corpos ?? []).length).toBeGreaterThan(0);
        const m = malhaDosCorpos(r.corpos ?? [], { semCortes: true });
        expect(m.erros).toEqual([]);
        expect(m.solidas.indices.length).toBeGreaterThan(0);
        expect(Math.abs(volume(m.solidas.positions, m.solidas.indices))).toBeGreaterThan(1e-9);

        const p = projeto();
        const c = componente(p, `c_${f.id}`, f.id, t.id);
        const simb = simbolosDoComponenteNoConjunto(p, c, conjuntoPadraoDoPrograma(), 100);
        expect(simb).not.toBeNull();
        expect(simb!.length).toBeGreaterThan(0);
        expect(simb![0]!.primitivos.length).toBeGreaterThan(0);
      });
    }

    it(`${f.id}: entra na legenda automática com linha e símbolo resolvível`, () => {
      const p = projeto();
      componente(p, `leg_${f.id}`, f.id, f.tipoPadrao);
      const item = legendaDaVista(p, p.levels[0]!.id).find((i) => i.familiaId === f.id);
      expect(item).toBeDefined();
      expect(item!.chave).toBe(f.id);
      expect(item!.simbolo.trim()).not.toBe('');
      expect(simboloAtivoParaLegenda(p, f.id, conjuntoPadraoDoPrograma(), item!.variante)).not.toBeNull();
    });
  }

  it('variantes por tipo: 2 teclas, 3 teclas e intermediário usam o desenho do tipo, inclusive na legenda', () => {
    const p = projeto();
    const simples = familiaDaBiblioteca('fam_interruptor_simples')!;
    const paralelo = familiaDaBiblioteca('fam_interruptor_paralelo')!;
    const base = componente(p, 'base', 'fam_interruptor_simples', 'simples');
    const duplo = componente(p, 'duplo', 'fam_interruptor_simples', 'duplo');
    const triplo = componente(p, 'triplo', 'fam_interruptor_simples', 'triplo');
    const par = componente(p, 'par', 'fam_interruptor_paralelo', 'paralelo');
    const inter = componente(p, 'inter', 'fam_interruptor_paralelo', 'intermediario');
    const conjunto = conjuntoPadraoDoPrograma();
    expect(simbolosDoComponenteNoConjunto(p, base, conjunto, 100)![0]!.id).toBe('desenho_fam_interruptor_simples');
    expect(simbolosDoComponenteNoConjunto(p, duplo, conjunto, 100)![0]!.id).toBe('desenho_fam_interruptor_simples_duplo');
    expect(simbolosDoComponenteNoConjunto(p, triplo, conjunto, 100)![0]!.id).toBe('desenho_fam_interruptor_simples_triplo');
    expect(simbolosDoComponenteNoConjunto(p, par, conjunto, 100)![0]!.id).toBe('desenho_fam_interruptor_paralelo');
    expect(simbolosDoComponenteNoConjunto(p, inter, conjunto, 100)![0]!.id).toBe('desenho_fam_interruptor_paralelo_intermediario');
    expect(simples.tipos.some((x) => x.id === 'triplo')).toBe(true);
    expect(paralelo.tipos.some((x) => x.id === 'intermediario')).toBe(true);

    const itens = legendaDaVista(p, p.levels[0]!.id);
    const chaves = itens.map((i) => i.chave);
    expect(chaves).toEqual(expect.arrayContaining([
      'fam_interruptor_simples', 'fam_interruptor_simples#duplo', 'fam_interruptor_simples#triplo',
      'fam_interruptor_paralelo', 'fam_interruptor_paralelo#intermediario',
    ]));
    const duploItem = itens.find((i) => i.chave === 'fam_interruptor_simples#duplo')!;
    expect(duploItem.variante).toBe('duplo');
    expect(duploItem.rotulo).toBe('Interruptor 2 teclas');
    expect(simboloAtivoParaLegenda(p, 'fam_interruptor_simples', conjunto, 'duplo')!.id).toBe('desenho_fam_interruptor_simples_duplo');
    const interItem = itens.find((i) => i.chave === 'fam_interruptor_paralelo#intermediario')!;
    expect(interItem.variante).toBe('intermediario');
    expect(interItem.rotulo).toBe('Interruptor intermediário');
    expect(simboloAtivoParaLegenda(p, 'fam_interruptor_paralelo', conjunto, 'intermediario')!.id).toBe('desenho_fam_interruptor_paralelo_intermediario');
    expect(resolverComponente(p, triplo).erros).toEqual([]);
  });

  it('quantitativo cobre as peças novas sem casos especiais (pontos, caixas e outros)', () => {
    const p = projeto();
    for (const f of PECAS_ELETRICAS) componente(p, `q_${f.id}`, f.id, f.tipoPadrao);
    const q = quantitativosEletricosDoProjeto(p);
    expect(q.pontos.tomadas).toBe(2);
    expect(q.pontos.interruptores).toBe(0);
    expect(q.pontos.luminarias).toBe(3);
    expect(q.caixas.map((l) => [l.familiaId, l.quantidade])).toEqual([['fam_caixa_passagem_piso', 1]]);
    const outros = q.outros.map((l) => l.familiaId).sort();
    expect(outros).toEqual([
      'fam_botao_campainha_parede',
      'fam_botao_campainha_piso',
      'fam_caixa_telefone',
      'fam_campainha',
      'fam_cigarra',
      'fam_medidor',
      'fam_minuteria',
      'fam_quadro_geral',
      'fam_relogio_parede',
      'fam_relogio_teto',
      'fam_saida_som_parede',
      'fam_saida_som_teto',
    ]);
  });
});
