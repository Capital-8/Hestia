import { describe, expect, it } from 'vitest';
import { DESENHOS_ELETRICOS_PADRAO } from '../../conjuntoEletricoPadrao.ts';
import { createEmptyProject } from '../../defaults.ts';
import type { Component, Project } from '../../types.ts';
import { validarFamilia } from '../validar.ts';
import type { Familia } from '../tipos.ts';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP, familiaDaBiblioteca } from './index.ts';
import { legendaDaVista } from './legendaEletrica.ts';
import { PECAS_ELETRICAS } from './pecasEletricas.ts';

/*
 * Peças elétricas novas: a biblioteca tem as 18 peças com validação, 3D, ligações elétricas e símbolo; cada chave do
 * conjunto padrão aponta para uma peça (ou tipo) inserível; a legenda automática uma linha por peça/variante.
 */

const NOVAS = [
  'fam_interruptor_tomada',
  'fam_tomada_piso',
  'fam_caixa_passagem_piso',
  'fam_botao_campainha_parede',
  'fam_botao_campainha_piso',
  'fam_campainha',
  'fam_cigarra',
  'fam_quadro_geral',
  'fam_caixa_telefone',
  'fam_medidor',
  'fam_ponto_luz_emergencia',
  'fam_refletor',
  'fam_lampada_sinalizacao',
  'fam_minuteria',
  'fam_saida_som_teto',
  'fam_saida_som_parede',
  'fam_relogio_teto',
  'fam_relogio_parede',
] as const;

const VARIANTES_DE_TIPO = [
  ['fam_interruptor_simples', 'duplo'],
  ['fam_interruptor_simples', 'triplo'],
  ['fam_interruptor_paralelo', 'intermediario'],
] as const;

const porId = (id: string): Familia => {
  const f = PECAS_ELETRICAS.find((x) => x.id === id);
  if (!f) throw new Error(`família nova ausente: ${id}`);
  return f;
};

function componente(p: Project, id: string, familyId: string, typeId: string | null = null, levelId = p.levels[0]!.id): Component {
  const c: Component = {
    id, kind: 'component', familyId, typeId, levelId, order: 0,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
  };
  p.elements[id] = c;
  return c;
}

function projetoComFamilias(ids: readonly string[]): Project {
  const p = createEmptyProject('pecas-eletricas');
  p.componentFamilies = {};
  for (const id of ids) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    p.componentFamilies[id] = structuredClone(f);
  }
  return p;
}

describe('peças elétricas novas (0.3.0)', () => {
  it('são 18 peças novas, na ordem, todas na BIBLIOTECA_MEP e fora da base de móveis', () => {
    expect(PECAS_ELETRICAS.map((f) => f.id)).toEqual([...NOVAS]);
    const mep = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    const base = new Set(BIBLIOTECA_BASE.map((f) => f.id));
    for (const id of NOVAS) {
      expect(mep.has(id), id).toBe(true);
      expect(base.has(id), id).toBe(false);
    }
  });

  for (const f of PECAS_ELETRICAS) {
    it(`${f.id}: valida, tem 3D, ligação elétrica, símbolo e desenho do conjunto com a própria chave`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.disciplina).toBe('eletrico');
      expect(['dispositivo_eletrico', 'luminaria']).toContain(f.categoria);
      expect(['parede', 'nivel']).toContain(f.hospedagem);
      expect(f.ifc?.classe).toBeDefined();
      expect((f.corpos ?? []).length).toBeGreaterThan(0);
      expect(f.simbolos?.length).toBeGreaterThan(0);
      const eletrodutos = (f.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto');
      expect(eletrodutos.length).toBeGreaterThanOrEqual(1);
      expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      for (const t of f.tipos) {
        expect(t.valores['L'], `${f.id}/${t.id}`).toBeDefined();
        expect(t.valores['A'], `${f.id}/${t.id}`).toBeDefined();
        expect(t.valores['P'], `${f.id}/${t.id}`).toBeDefined();
      }
      const desenho = DESENHOS_ELETRICOS_PADRAO[f.id];
      expect(desenho, f.id).toBeDefined();
      expect(desenho!.primitivos.length).toBeGreaterThan(0);
    });
  }

  it('hospedagem: parede nas peças de parede, piso/teto nas de nível; teto declara montagemTeto', () => {
    const parede = NOVAS.filter((id) => !/piso|teto|emergencia|refletor/.test(id));
    for (const id of parede) expect(porId(id).hospedagem, id).toBe('parede');
    for (const id of ['fam_tomada_piso', 'fam_caixa_passagem_piso', 'fam_botao_campainha_piso']) {
      expect(porId(id).hospedagem, id).toBe('nivel');
      expect(porId(id).montagemTeto, id).toBeUndefined();
    }
    for (const id of ['fam_ponto_luz_emergencia', 'fam_refletor', 'fam_saida_som_teto', 'fam_relogio_teto']) {
      expect(porId(id).hospedagem, id).toBe('nivel');
      expect(porId(id).montagemTeto, id).toEqual({ modo: 'sobreposta' });
    }
    expect(porId('fam_lampada_sinalizacao').hospedagem).toBe('parede');
  });

  it('interruptor simples ganhou o tipo triplo, e os tipos 2/3 teclas e intermediário têm desenho por tipo', () => {
    const simples = familiaDaBiblioteca('fam_interruptor_simples')!;
    const paralelo = familiaDaBiblioteca('fam_interruptor_paralelo')!;
    expect(simples.tipos.map((t) => t.id)).toEqual(['simples', 'duplo', 'triplo']);
    // Ficha elet-fix-placa-aparencia: a placa 4×2 (1, 2 ou 3 teclas) é retrato 76 × 114 mm.
    expect(simples.tipos.find((t) => t.id === 'triplo')?.valores).toMatchObject({ L: 76, A: 114, P: 50, hInst: 1100 });
    expect(paralelo.tipos.map((t) => t.id)).toEqual(['paralelo', 'intermediario']);
    expect(DESENHOS_ELETRICOS_PADRAO['fam_interruptor_simples#duplo']).toBeDefined();
    expect(DESENHOS_ELETRICOS_PADRAO['fam_interruptor_simples#triplo']).toBeDefined();
    expect(DESENHOS_ELETRICOS_PADRAO['fam_interruptor_paralelo#intermediario']).toBeDefined();
  });

  const VARIANTES_DO_QUADRO: Readonly<Record<string, { montagem: string; uso: 'geral' | 'distribuicao' }>> = {
    sobrepor: { montagem: 'sobrepor', uso: 'distribuicao' },
    geral: { montagem: 'embutir', uso: 'geral' },
    'geral-sobrepor': { montagem: 'sobrepor', uso: 'geral' },
  };

  it.each(Object.entries(VARIANTES_DO_QUADRO))('o quadro inserido como %s produz a chave do desenho', (variante, { montagem, uso }) => {
    const familia = 'fam_quadro_distribuicao_eletrico';
    expect(familiaDaBiblioteca(familia)!.parametros.find((q) => q.id === 'montagem')!.opcoes!.map((o) => o.valor)).toContain(montagem);
    const p = projetoComFamilias([familia]);
    componente(p, 'qd', familia);
    (p.elements['qd'] as Component).values = { montagem };
    p.quadrosEletricos = { qd: { uso } } as unknown as Project['quadrosEletricos'];
    const chaves = legendaDaVista(p, p.levels[0]!.id).map((i) => i.chave);
    expect(chaves).toEqual([`${familia}#${variante}`]);
    expect(DESENHOS_ELETRICOS_PADRAO[`${familia}#${variante}`]).toBeDefined();
  });

  it('toda chave do conjunto corresponde a uma peça da biblioteca (ou a um tipo de peça) inserível; nenhuma chave leg_*', () => {
    const biblioteca = new Set([...BIBLIOTECA_MEP, ...BIBLIOTECA_BASE].map((f) => f.id));
    for (const chave of Object.keys(DESENHOS_ELETRICOS_PADRAO)) {
      expect(chave.startsWith('leg_'), chave).toBe(false);
      const [familiaId, variante, extra] = chave.split('#');
      expect(extra, chave).toBeUndefined();
      expect(familiaId, chave).toBeTruthy();
      expect(biblioteca.has(familiaId!), chave).toBe(true);
      const familia = familiaDaBiblioteca(familiaId!);
      expect(familia, chave).toBeDefined();
      if (variante === undefined) continue;
      const altura = /^fam_tomada_(2p_t|dupla|especifica)$/.test(familiaId!) && ['baixa', 'media', 'alta'].includes(variante);
      const tipo = familia!.tipos.some((t) => t.id === variante);
      // O quadro tem variantes que não são tipos: saem da montagem (parâmetro) e do uso do quadro. Valem as que a
      // legenda realmente produz ao inserir a peça assim (conferido no teste seguinte).
      const doQuadro = familiaId === 'fam_quadro_distribuicao_eletrico' && variante in VARIANTES_DO_QUADRO;
      expect(altura || tipo || doQuadro, chave).toBe(true);
    }
    for (const [familiaId, tipoId] of VARIANTES_DE_TIPO) {
      expect(familiaDaBiblioteca(familiaId)!.tipos.some((t) => t.id === tipoId), `${familiaId}#${tipoId}`).toBe(true);
      expect(DESENHOS_ELETRICOS_PADRAO[`${familiaId}#${tipoId}`]).toBeDefined();
    }
  });

  it('legenda automática traz uma linha para cada peça nova e para as variantes de tipo, sem símbolo vazio', () => {
    const p = projetoComFamilias([...NOVAS, 'fam_interruptor_simples', 'fam_interruptor_paralelo']);
    const ids = ['fam_interruptor_simples', 'fam_interruptor_paralelo', ...NOVAS];
    ids.forEach((id, i) => componente(p, `c${i}`, id));
    componente(p, 'duplo', 'fam_interruptor_simples', 'duplo');
    componente(p, 'triplo', 'fam_interruptor_simples', 'triplo');
    componente(p, 'intermediario', 'fam_interruptor_paralelo', 'intermediario');
    const itens = legendaDaVista(p, p.levels[0]!.id);
    const chaves = new Set(itens.map((i) => i.chave ?? i.familiaId));
    for (const id of NOVAS) expect(chaves.has(id), id).toBe(true);
    expect(chaves.has('fam_interruptor_simples')).toBe(true);
    expect(chaves.has('fam_interruptor_simples#duplo')).toBe(true);
    expect(chaves.has('fam_interruptor_simples#triplo')).toBe(true);
    expect(chaves.has('fam_interruptor_paralelo')).toBe(true);
    expect(chaves.has('fam_interruptor_paralelo#intermediario')).toBe(true);
    for (const item of itens) expect(item.rotulo.trim().length, item.chave ?? item.familiaId).toBeGreaterThan(0);
  });
});
