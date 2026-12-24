import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  definicaoMaterialUnico,
  familiaDaBiblioteca,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Defeitos restantes do quadro e módulos DIN (ficha elet-quadro-visual2, conferência ELET-3): geometria da alavanca
 * pelo estado do módulo, DPS e GERAL/seccionador/cego com perfil próprio, LED vermelho de falha do DPS e visor das
 * portas de 24/54 DIN contido em cada tira horizontal.
 */

const QUADRO = ID_QUADRO_ELETRICO;

function projetoCom(modulos: ModuloQuadro[], values: Component['values']): { p: Project; c: Component } {
  const p = createEmptyProject('defeitos031');
  const fam = structuredClone(familiaDaBiblioteca(QUADRO)!);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos, values,
  };
  p.elements.qd = c;
  return { p, c };
}

function resolver(modulos: ModuloQuadro[], values: Component['values']) {
  const { p, c } = projetoCom(modulos, values);
  return resolverComponente(p, c);
}

type Corpos = NonNullable<ReturnType<typeof resolverFamilia>['corpos']>;

function bboxMm(corpos: Corpos): { min: [number, number, number]; max: [number, number, number] } {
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

const corDoMaterial = (id: string | null | undefined): string | undefined => definicaoMaterialUnico(id)?.cor;
const VALORES: Component['values'] = { mostrarInterior: true, modulosDIN: 18, montagem: 'embutir', L: 380, A: 320, P: 95 };

describe('módulos DIN: defeitos restantes (ELET-3)', () => {
  it('a alavanca muda de geometria pelo estado ligado/desligado do próprio módulo e pelo parâmetro da instância', () => {
    const ligado = resolver([{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, ligado: true }], VALORES);
    const desligado = resolver([{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, ligado: false }], VALORES);
    const aLig = (ligado.corpos ?? []).find((q) => q.id === 'din_m1_alavanca1')!;
    const aDes = (desligado.corpos ?? []).find((q) => q.id === 'din_m1_alavanca1')!;
    expect(aLig.origem[2]).toBeGreaterThan(aDes.origem[2] + 0.005);
    expect(corDoMaterial(aDes.material)).toBe('#24272b');

    // Módulo antigo sem `ligado`: vale o parâmetro da instância.
    const semEstado = (posicao: 'ligada' | 'desligada') => {
      const r = resolver([{ id: 'm1', tipo: '1P', polos: 1, corrente: 16 }], { ...VALORES, alavancaPosicao: posicao });
      return (r.corpos ?? []).find((q) => q.id === 'din_m1_alavanca1')!;
    };
    expect(semEstado('ligada').origem[2]).toBeGreaterThan(semEstado('desligada').origem[2] + 0.005);
  });

  it('DPS tem perfil próprio com ombros, bloco frontal mais largo/alto e LED vermelho de falha quando dpsFalha', () => {
    const modulo: ModuloQuadro[] = [{ id: 'dps', tipo: 'DPS', polos: 2, corrente: 20 }];
    const ok = resolver(modulo, VALORES);
    const falha = resolver(modulo, { ...VALORES, dpsFalha: true });
    const corpoOk = ok.corpos ?? [];
    const principal = corpoOk.find((q) => q.id === 'modulo_dps')!;
    expect(principal.forma.tipo).toBe('extrusao');
    if (principal.forma.tipo === 'extrusao') expect(principal.forma.perfil.externo.length).toBe(24);
    const bloco = corpoOk.find((q) => q.id === 'din_dps_blocoFrontal')!;
    const bb = bboxMm([bloco]);
    expect(bb.max[0] - bb.min[0]).toBeCloseTo(34, 2);
    expect(bb.max[2] - bb.min[2]).toBeCloseTo(70, 2);
    expect(corpoOk.find((q) => q.id === 'din_dps_janelaIndicacao')?.material).toBe('comp_indicador_dps_ok_verde');
    expect(corpoOk.some((q) => q.id === 'din_dps_ledFalha')).toBe(false);
    const falhaCorpos = falha.corpos ?? [];
    expect(corpoOk.find((q) => q.id === 'din_dps_janelaIndicacao')?.material).toBe('comp_indicador_dps_ok_verde');
    expect(falhaCorpos.find((q) => q.id === 'din_dps_janelaIndicacao')?.material).toBe('comp_indicador_dps_falha_vermelho');
    const led = falhaCorpos.find((q) => q.id === 'din_dps_ledFalha')!;
    expect(corDoMaterial(led.material)).toBe('#c62a24');
    expect(led.nome).toContain('LED vermelho de falha');
  });

  it('GERAL é um disjuntor de trilho com uma alavanca por polo; seccionador e cego têm o degrau do perfil', () => {
    const modulos: ModuloQuadro[] = [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
      { id: 'd', tipo: '3P', polos: 3, corrente: 63 },
      { id: 's', tipo: 'SECCIONADOR', polos: 2, corrente: 63 },
      { id: 'c', tipo: 'CEGO', polos: 1, corrente: 16 },
    ];
    const r = resolver(modulos, VALORES);
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    const principalDe = (id: string) => corpos.find((q) => q.id === `modulo_${id}`)!;
    expect(principalDe('g').material).toBe(principalDe('d').material);
    const alturaDe = (id: string) => { const b = bboxMm([principalDe(id)]); return b.max[2] - b.min[2]; };
    expect(alturaDe('g')).toBeCloseTo(alturaDe('d'), 2);
    for (const polo of [1, 2, 3]) expect(corpos.some((q) => q.id === `din_g_alavanca${polo}`)).toBe(true);
    expect(corpos.some((q) => q.id === 'din_g_barraAcoplamento')).toBe(true);
    expect(corpos.some((q) => q.id === 'din_g_frente' || q.id === 'din_g_botaoTeste')).toBe(false);

    for (const [id, pontosPerfil] of [['modulo_s', 24], ['modulo_c', 16]] as const) {
      const principal = corpos.find((q) => q.id === id)!;
      expect(principal.forma.tipo).toBe('extrusao');
      if (principal.forma.tipo === 'extrusao') expect(principal.forma.perfil.externo.length).toBe(pontosPerfil);
    }
  });
});

describe('porta do quadro: tiras horizontais e visor por tira (24 e 54 DIN)', () => {
  it('24 DIN tem 2 tiras e cada visor fica contido numa tira, sem cruzar a emenda; o fecho também fica numa tira', () => {
    const { p, c } = projetoCom([], { modulosDIN: 24, montagem: 'embutir', mostrarInterior: false });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const tiras = (r.corpos ?? []).filter((q) => q.id === 'portaRebaixo').map((q) => bboxMm([q])).sort((a, b) => a.min[2] - b.min[2]);
    const visores = (r.corpos ?? []).filter((q) => q.id === 'visorFume').map((q) => bboxMm([q])).sort((a, b) => a.min[2] - b.min[2]);
    expect(tiras).toHaveLength(2);
    expect(visores).toHaveLength(2);
    const contem = (exterior: ReturnType<typeof bboxMm>, interior: ReturnType<typeof bboxMm>): boolean =>
      interior.min[2] >= exterior.min[2] - 1e-6 && interior.max[2] <= exterior.max[2] + 1e-6
      && interior.min[0] >= exterior.min[0] - 1e-6 && interior.max[0] <= exterior.max[0] + 1e-6;
    for (const v of visores) {
      expect(tiras.filter((t) => contem(t, v))).toHaveLength(1);
    }
    const fecho = (r.corpos ?? []).filter((q) => q.id === 'fecho').map((q) => bboxMm([q]));
    expect(fecho).toHaveLength(1);
    expect(tiras.filter((t) => contem(t, fecho[0]!))).toHaveLength(1);
  });

  it('54 DIN tem 3 tiras, 3 visores contidos cada um na sua tira e sem a dobradiça central do quadro de 5 tiras', () => {
    const { p, c } = projetoCom([], { modulosDIN: 54, montagem: 'embutir', mostrarInterior: false });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const tiras = (r.corpos ?? []).filter((q) => q.id === 'portaRebaixo').map((q) => bboxMm([q])).sort((a, b) => a.min[2] - b.min[2]);
    const visores = (r.corpos ?? []).filter((q) => q.id === 'visorFume').map((q) => bboxMm([q])).sort((a, b) => a.min[2] - b.min[2]);
    expect(tiras).toHaveLength(3);
    expect(visores).toHaveLength(3);
    for (const v of visores) {
      const dentro = tiras.filter((t) => v.min[2] >= t.min[2] - 1e-6 && v.max[2] <= t.max[2] + 1e-6);
      expect(dentro).toHaveLength(1);
    }
    expect((r.corpos ?? []).some((q) => q.id === 'dobradica3')).toBe(false);

    const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
    expect(familia.id).toBe(QUADRO);
  });
});
