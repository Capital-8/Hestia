import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  dimensoesTipicasQuadro,
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  type BarramentoQuadro,
  type Component,
  type ModuloQuadro,
  type Project,
  type TrilhoQuadro,
} from '@hestia/model';
import { resolverComponente } from './instancia.ts';
import { malhaDosCorpos } from './corposMalha.ts';

/*
 * Barramentos e trilhos configuráveis no 3D (ficha elet-quadro-trilhos2): geometria própria em
 * quadroBarramentosCorpos.ts, materiais do catálogo único por tipo, isoladores, terminais, listras do terra, posição
 * por lado e cache de resolução incluindo a lista de barramentos e as alturas dos trilhos.
 */

const QUADRO = ID_QUADRO_ELETRICO;
/** Junção elet-hosp (hInst): com 24 módulos (A = 360) e hInst = 1500, baseZ = 1500 − 360 / 2 = 1320 mm. */
// hInst 1500 com A 436 (24 módulos).
const BASE_Z = 1282;

function bboxMm(corpos: NonNullable<ReturnType<typeof resolverComponente>['corpos']>): { min: [number, number, number]; max: [number, number, number] } {
  const m = malhaDosCorpos(corpos).solidas;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, m.positions[i + k]! * 1000);
      max[k] = Math.max(max[k]!, m.positions[i + k]! * 1000);
    }
  }
  return { min, max };
}

const TRILHOS: TrilhoQuadro[] = [
  { id: 't1', z: 280, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
  { id: 't2', z: 130, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
];

const MODULOS: ModuloQuadro[] = [
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R', rotulo: 'C1', trilho: 1, slot: 0 },
];

const BARRAS: BarramentoQuadro[] = [
  { id: 'b1', funcao: 'neutro', terminais: 4, montagem: 'fundo', lado: 'base', xMm: 40, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
  { id: 'b2', funcao: 'terra', terminais: 4, montagem: 'fundo', lado: 'base', xMm: 290, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
  { id: 'b3', funcao: 'faseR', terminais: 4, montagem: 'fundo', lado: 'topo', xMm: 165, zMm: 333, distanciaMm: 12, rotacao: 0, rotulo: '' },
  { id: 'b4', funcao: 'outro', terminais: 4, montagem: 'fundo', lado: 'esquerda', zMm: 180, distanciaMm: 12, rotacao: 90, rotulo: 'Aux', corMaterial: 'comp_terminal_fase_azul' },
  { id: 'b5', funcao: 'ponte', terminais: 4, montagem: 'fundo', lado: 'direita', zMm: 180, distanciaMm: 12, rotacao: 90, rotulo: '' },
];

function projetoCom(extra: Partial<Component> = {}): { p: Project; c: Component } {
  const p = createEmptyProject('quadro-barras-3d');
  p.componentFamilies = { [QUADRO]: structuredClone(FAMILIA_QUADRO_ELETRICO) };
  const tip = dimensoesTipicasQuadro(24, 'embutir');
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: 24, L: tip.L, A: tip.A, P: tip.P, posicoes: tip.posicoes, mostrarInterior: true, anguloEspelho: 90 },
    modulos: MODULOS,
    trilhosQuadro: TRILHOS,
    barramentosQuadro: BARRAS,
    ...extra,
  };
  p.elements.qd = c;
  return { p, c };
}

describe('quadro 3D: barramentos por lado, cores do catálogo único e trilhos distribuídos', () => {
  it('resolve os barramentos com material automático por tipo, listras do terra, terminais, isoladores e posição do lado', () => {
    const { p, c } = projetoCom();
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    const porId = (id: string) => corpos.find((q) => q.id === id);
    expect(porId('qint_barra_b1')?.material).toBe('comp_barramento_neutro_azul_claro');
    expect(porId('qint_barra_b2')?.material).toBe('comp_barramento_terra_verde');
    expect(corpos.filter((q) => q.id.startsWith('qint_barra_b2_listra_')).length).toBeGreaterThanOrEqual(2);
    expect(corpos.filter((q) => q.id.startsWith('qint_barra_b2_listra_')).every((q) => q.material === 'comp_barramento_terra_faixa_amarela')).toBe(true);
    expect(porId('qint_barra_b3')?.material).toBe('comp_terminal_fase_vermelho');
    expect(porId('qint_barra_b4')?.material).toBe('comp_terminal_fase_azul');
    expect(porId('qint_barra_b5')?.material).toBe('comp_cobre_barramento_pente');
    for (const id of ['b1', 'b2', 'b3', 'b4', 'b5']) {
      const terminais = corpos.filter((q) => q.id.startsWith(`qint_barra_${id}_terminal_`));
      expect(terminais, id).toHaveLength(4);
      expect(terminais.every((q) => q.material === 'comp_latao')).toBe(true);
      expect(corpos.filter((q) => q.id.startsWith(`qint_barra_${id}_isolador_`))).toHaveLength(2);
    }
    // Posição por lado: b1/b2 na base, b3 no topo, b4 na lateral esquerda (vertical).
    expect(bboxMm([porId('qint_barra_b1')!]).max[2] - BASE_Z).toBeLessThan(50);
    expect(bboxMm([porId('qint_barra_b2')!]).max[2] - BASE_Z).toBeLessThan(50);
    expect(bboxMm([porId('qint_barra_b3')!]).min[2] - BASE_Z).toBeGreaterThan(300);
    const b4 = bboxMm([porId('qint_barra_b4')!]);
    expect(b4.min[0]).toBeLessThan(30);
    expect(b4.max[2] - b4.min[2]).toBeGreaterThan(b4.max[0] - b4.min[0]);
  });

  it('os trilhos configuráveis ficam na altura distribuída e o módulo acompanha a altura do trilho', () => {
    const { p, c } = projetoCom();
    const r1 = resolverComponente(p, c);
    const corpos = r1.corpos ?? [];
    const t1 = bboxMm([corpos.find((q) => q.id === 'qint_trilho_t1')!]);
    const t2 = bboxMm([corpos.find((q) => q.id === 'qint_trilho_t2')!]);
    expect((t1.min[2] + t1.max[2]) / 2 - BASE_Z).toBeCloseTo(280, 2);
    expect((t2.min[2] + t2.max[2]) / 2 - BASE_Z).toBeCloseTo(130, 2);
    const m1 = bboxMm([corpos.find((q) => q.id === 'modulo_m1')!]);
    expect((m1.min[2] + m1.max[2]) / 2 - BASE_Z).toBeCloseTo(280, 1);
    expect((m1.min[2] + m1.max[2]) / 2).toBeCloseTo((t1.min[2] + t1.max[2]) / 2, 1);

    // Mover o trilho para 250 desce o módulo junto (e não reaproveita a resolução antiga).
    const c2: Component = { ...c, trilhosQuadro: TRILHOS.map((t) => (t.id === 't1' ? { ...t, z: 250 } : t)) };
    const r2 = resolverComponente(p, c2);
    expect(r2).not.toBe(r1);
    const m2 = bboxMm([(r2.corpos ?? []).find((q) => q.id === 'modulo_m1')!]);
    expect((m2.min[2] + m2.max[2]) / 2 - BASE_Z).toBeCloseTo(250, 1);
  });

  it('a resolução é memorizada por conteúdo e a chave inclui a lista de barramentos e as alturas dos trilhos', () => {
    const { p, c } = projetoCom();
    const r1 = resolverComponente(p, c);
    expect(resolverComponente(p, c)).toBe(r1);
    const mesmaLista: Component = { ...c, barramentosQuadro: c.barramentosQuadro!.map((b) => ({ ...b })) };
    expect(resolverComponente(p, mesmaLista)).toBe(r1);
    const barraMudada: Component = { ...c, barramentosQuadro: c.barramentosQuadro!.map((b) => (b.id === 'b1' ? { ...b, terminais: 6 } : b)) };
    expect(resolverComponente(p, barraMudada)).not.toBe(r1);
    const trilhoMudado: Component = { ...c, trilhosQuadro: TRILHOS.map((t) => (t.id === 't1' ? { ...t, z: 260 } : t)) };
    expect(resolverComponente(p, trilhoMudado)).not.toBe(r1);
  });
});
