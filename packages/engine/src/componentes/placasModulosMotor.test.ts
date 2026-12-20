import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  createEmptyProject,
  familiaDaBiblioteca,
  makeLevel,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Placas e módulos elétricos reais no motor (ficha elet-placas-modulos): resolução sem erro, malha sólida, cores pelos
 * ids de material do catálogo (placa branca fosca, módulo vermelho em 220 V, LED laranja opcional), placa modular com
 * até seis módulos em 4×2/4×4 e cenário de 300 peças com cache por conteúdo.
 */

const NOVAS = [
  'fam_tomada_tv',
  'fam_tomada_dados',
  'fam_tomada_telefone',
  'fam_tomada_cabo',
  'fam_tomada_cego',
  'fam_tomada_campainha',
  'fam_interruptor_dimmer',
  'fam_interruptor_bipolar',
  'fam_interruptor_pulsador',
  'fam_sensor_presenca_placa',
  'fam_placa_modular',
] as const;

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

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

describe('placas e módulos novos no motor: resolução, malha e materiais', () => {
  for (const id of NOVAS) {
    it(`${id}: resolve sem erro, tem malha sólida de volume positivo e corpo com material do catálogo`, () => {
      const f = familia(id);
      const r = resolverFamilia(f, { tipoId: f.tipoPadrao });
      expect(r.erros).toEqual([]);
      expect((r.corpos ?? []).length).toBeGreaterThan(0);
      expect((r.corpos ?? []).length).toBeLessThanOrEqual(80);
      const m = malhaDosCorpos(r.corpos ?? [], { semCortes: true });
      expect(m.erros).toEqual([]);
      expect(m.solidas.indices.length).toBeGreaterThan(0);
      expect(Math.abs(volume(m.solidas.positions, m.solidas.indices))).toBeGreaterThan(1e-9);
      const materiais = new Set((r.corpos ?? []).map((c) => c.material));
      expect(materiais.has('comp_placa_branca_fosca')).toBe(true);
      expect(materiais.has('comp_cinza_neutro')).toBe(false);
      expect(BIBLIOTECA_MEP.some((x) => x.id === id)).toBe(true);
    });
  }

  it('placa 4×2: caixa envolvente 76 × 114 mm típicos (±5%) e profundidade até 50 mm', () => {
    const f = familia('fam_tomada_dados');
    const r = resolverFamilia(f, { tipoId: 'baixa' });
    expect(r.erros).toEqual([]);
    const b = r.caixaCorpos!;
    const L = (b.max[0] - b.min[0]) * 1000;
    const A = (b.max[2] - b.min[2]) * 1000;
    // Ficha elet-fix-placa-aparencia: placa 4×2 retrato 76 × 114 mm.
    expect(Math.abs(L - 76) / 76).toBeLessThanOrEqual(0.05);
    expect(Math.abs(A - 114) / 114).toBeLessThanOrEqual(0.05);
    expect(b.max[1] * 1000).toBeLessThanOrEqual(50 + 1e-6);
    expect(b.min[2] * 1000).toBeCloseTo(300, 3);
  });

  it('cores por id de material: 127 V branco, 220 V vermelho e LED laranja só quando led está ligado', () => {
    const f = familia('fam_tomada_tv');
    const branco = resolverFamilia(f, { tipoId: 'baixa', valores: { tensao: 127, led: false } });
    const vermelho = resolverFamilia(f, { tipoId: 'baixa', valores: { tensao: 220, led: true } });
    expect(branco.erros).toEqual([]);
    expect(vermelho.erros).toEqual([]);
    const matsBranco = new Set((branco.corpos ?? []).map((c) => c.material));
    const matsVermelho = new Set((vermelho.corpos ?? []).map((c) => c.material));
    expect(matsBranco.has('comp_placa_branca_fosca')).toBe(true);
    expect(matsBranco.has('comp_modulo_vermelho')).toBe(false);
    expect(matsBranco.has('comp_led_laranja')).toBe(false);
    expect(matsVermelho.has('comp_modulo_vermelho')).toBe(true);
    expect(matsVermelho.has('comp_led_laranja')).toBe(true);
  });

  it('placa modular: 1 módulo em 4×2 e 2 a 6 em 4×4, com os módulos escolhidos pela lista', () => {
    const f = familia('fam_placa_modular');
    const tres = resolverFamilia(f, { tipoId: 'm3', valores: { modulos: 'tomada10,tecla,dados', nModulos: 3 } });
    expect(tres.erros).toEqual([]);
    const b3 = tres.caixaCorpos!;
    const L3 = (b3.max[0] - b3.min[0]) * 1000;
    // Ficha elet-fix-placa-aparencia: placa 4×4 = 114 × 114 mm.
    expect(Math.abs(L3 - 114) / 114).toBeLessThanOrEqual(0.05);
    const A3 = (b3.max[2] - b3.min[2]) * 1000;
    expect(Math.abs(A3 - 114) / 114).toBeLessThanOrEqual(0.05);
    expect((tres.corpos ?? []).some((c) => c.id.includes('cfg_tomada10'))).toBe(true);
    expect((tres.corpos ?? []).some((c) => c.id.includes('cfg_dados'))).toBe(true);
    expect((tres.corpos ?? []).some((c) => c.id.includes('cfg_tv'))).toBe(false);

    const dois = resolverFamilia(f, { tipoId: 'm2', valores: { modulos: 'tecla,tecla2', nModulos: 2 } });
    expect(dois.erros).toEqual([]);
    const b2 = dois.caixaCorpos!;
    const L2 = (b2.max[0] - b2.min[0]) * 1000;
    expect(Math.abs(L2 - 114) / 114).toBeLessThanOrEqual(0.05);
    const A2 = (b2.max[2] - b2.min[2]) * 1000;
    expect(Math.abs(A2 - 114) / 114).toBeLessThanOrEqual(0.05);

    const seis = resolverFamilia(f, { tipoId: 'm6', valores: { modulos: 'tomada10,tomada20,tecla2,tecla3,tv,telefone', nModulos: 6, tensao: 220, led: true } });
    expect(seis.erros).toEqual([]);
    const b6 = seis.caixaCorpos!;
    const L6 = (b6.max[0] - b6.min[0]) * 1000;
    const A6 = (b6.max[2] - b6.min[2]) * 1000;
    expect(Math.abs(L6 - 114) / 114).toBeLessThanOrEqual(0.05);
    expect(Math.abs(A6 - 114) / 114).toBeLessThanOrEqual(0.05);
    expect((seis.corpos ?? []).some((c) => c.material === 'comp_modulo_vermelho')).toBe(true);
    expect((seis.corpos ?? []).some((c) => c.material === 'comp_led_laranja')).toBe(true);
    for (const id of ['cfg_tecla2_tecla1_vermelha', 'cfg_tecla2_tecla2_vermelha', 'cfg_tecla3_tecla1_vermelha', 'cfg_tecla3_tecla2_vermelha', 'cfg_tecla3_tecla3_vermelha']) {
      expect((seis.corpos ?? []).some((c) => c.id === id), id).toBe(true);
    }
  });
});

function projetoGrande(): Project {
  const p = createEmptyProject('placas-300');
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  p.componentFamilies = {};
  for (const id of NOVAS) p.componentFamilies[id] = structuredClone(familia(id));
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const id = NOVAS[i % NOVAS.length]!;
    const f = p.componentFamilies[id]!;
    const c: Component = {
      id: `p${i}`, kind: 'component', familyId: id, typeId: f.tipoPadrao ?? null, levelId: 'lv_0', order: order++,
      x: 1 + (i % 20) * 0.5, y: 1 + Math.floor(i / 20) * 0.5, z: 0, rotation: 0, mirrored: false, mark: `p${i}`,
    };
    p.elements[c.id] = c;
  }
  return p;
}

describe('cenário de 300 peças novas: cache e tempo', () => {
  it('resolve uma vez por conteúdo, reusa a mesma referência nas repetidas e fica dentro do teto folgado', () => {
    const p = projetoGrande();
    expect(Object.values(p.elements).filter((e) => e.kind === 'component')).toHaveLength(300);
    const replicas = new Map<string, unknown>();
    for (let i = 0; i < 300; i++) {
      const c = p.elements[`p${i}`] as Component;
      const r = resolverComponente(p, c);
      if (replicas.has(c.familyId)) expect(r).toBe(replicas.get(c.familyId));
      else replicas.set(c.familyId, r);
    }
    const t0 = performance.now();
    for (let rodada = 0; rodada < 20; rodada++) {
      for (let i = 0; i < 300; i++) resolverComponente(p, p.elements[`p${i}`] as Component);
    }
    const ms = performance.now() - t0;
    // units-ok: teto de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 300 placas/módulos: 20 leituras em cache ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(1500);
  });
});
