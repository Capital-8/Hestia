import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  idCanonicoDeMaterial,
  type Component,
  type Project,
} from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Aparência e proporção do quadro (ficha elet-quadro-visual): moldura inteira fechada e aro no modo interior (E1),
 * knockouts visíveis com a porta fechada (E6), acabamento branco fosco, porta em tiras horizontais e fumê (E7).
 * Junção elet-hosp (hInst): a geometria parte da altura de instalação padrão (hInst = 1500 mm até o centro), então as
 * cotas em z dos knockouts e das tiras da porta incluem baseZ = 1500 − A / 2; só esses literais de cota mudaram.
 */

const QUADRO = 'fam_quadro_distribuicao_eletrico';
const f = () => familiaDaBiblioteca(QUADRO)!;

function bboxMm(corpos: NonNullable<ReturnType<typeof resolverFamilia>['corpos']>): { min: [number, number, number]; max: [number, number, number] } {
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

function projetoCom(values: Component['values']): { p: Project; c: Component } {
  const p = createEmptyProject('quadro');
  const fam = structuredClone(f());
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values,
  };
  p.elements.qd = c;
  return { p, c };
}

describe('quadro: E1 moldura inteira fechada e aro com vão central no modo interior', () => {
  it('fechada tem moldura maciça; aberta ou mostrarInterior troca por aro oco sem chapa tampando o interior', () => {
    const fechada = resolverFamilia(f(), { tipoId: 'dn20' });
    expect(fechada.erros).toEqual([]);
    const moldura = (fechada.corpos ?? []).find((c) => c.id === 'moldura')!;
    expect(moldura.forma.tipo).toBe('extrusao');
    if (moldura.forma.tipo === 'extrusao') expect(moldura.forma.perfil.furos).toEqual([]);
    expect((fechada.corpos ?? []).some((c) => c.id === 'molduraAro')).toBe(false);

    const variantes: NonNullable<Component['values']>[] = [{ mostrarInterior: true }, { anguloPorta: 90 }];
    for (const valores of variantes) {
      const aberta = resolverFamilia(f(), { tipoId: 'dn20', valores });
      expect(aberta.erros, JSON.stringify(aberta.erros)).toEqual([]);
      expect((aberta.corpos ?? []).some((c) => c.id === 'moldura'), 'chapa sólida some').toBe(false);
      const aro = (aberta.corpos ?? []).find((c) => c.id === 'molduraAro')!;
      expect(aro).toBeDefined();
      expect(aro.forma.tipo).toBe('extrusao');
      if (aro.forma.tipo === 'extrusao') {
        expect(aro.forma.perfil.furos).toHaveLength(1);
        const furo = aro.forma.perfil.furos[0]!;
        const us = furo.filter((_, i) => i % 2 === 0);
        const vs = furo.filter((_, i) => i % 2 === 1);
        expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(0.324, 3);
        expect(Math.max(...vs) - Math.min(...vs)).toBeCloseTo(0.264, 3);
      }
      for (const id of ['trilho1', 'barramentoNeutro', 'caixaParede', 'fundoCaixa']) {
        expect((aberta.corpos ?? []).some((c) => c.id === id), id).toBe(true);
      }
    }
  });
});

describe('quadro: E6 knockouts visíveis com a porta fechada', () => {
  it('fechado resolve os 12 discos de entrada no topo, fundo e laterais, com poucas definições repetidas', () => {
    const declarados = (f().corpos ?? []).filter((c) => c.id.startsWith('nocaute'));
    expect(declarados.map((c) => c.id)).toEqual(['nocauteTopo', 'nocauteFundo', 'nocauteLateralEsq', 'nocauteLateralDir']);
    for (const c of declarados) expect(c.repetir, c.id).toBeTruthy();

    const r = resolverFamilia(f(), { tipoId: 'dn20' });
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    expect(corpos.filter((c) => c.id === 'nocauteTopo')).toHaveLength(4);
    expect(corpos.filter((c) => c.id === 'nocauteFundo')).toHaveLength(4);
    expect(corpos.filter((c) => c.id === 'nocauteLateralEsq')).toHaveLength(2);
    expect(corpos.filter((c) => c.id === 'nocauteLateralDir')).toHaveLength(2);
    const L = 346, P = 108;
    for (let i = 0; i < 4; i++) {
      const topo = bboxMm([corpos.filter((c) => c.id === 'nocauteTopo').sort((a, b) => a.indice - b.indice)[i]!]);
      expect((topo.min[0] + topo.max[0]) / 2).toBeCloseTo(L * (i + 1) / 5, 3);
      expect((topo.min[1] + topo.max[1]) / 2).toBeCloseTo(P / 2, 3);
      // hInst 1500 com A 286: baseZ = 1357 mm; as entradas ficam nas faces do corpo, 10 mm para dentro da tampa.
      expect((topo.min[2] + topo.max[2]) / 2).toBeCloseTo(1632, 3);
      expect(topo.max[0] - topo.min[0]).toBeCloseTo(i === 0 || i === 3 ? 25 : 32, 2);
      const fundo = bboxMm([corpos.filter((c) => c.id === 'nocauteFundo').sort((a, b) => a.indice - b.indice)[i]!]);
      expect((fundo.min[2] + fundo.max[2]) / 2).toBeCloseTo(1368, 3);
    }
    const esq = bboxMm(corpos.filter((c) => c.id === 'nocauteLateralEsq'));
    const dir = bboxMm(corpos.filter((c) => c.id === 'nocauteLateralDir'));
    expect(esq.min[0]).toBeCloseTo(10, 3);
    expect(esq.max[0]).toBeCloseTo(12, 3);
    expect(dir.min[0]).toBeCloseTo(L - 12, 3);
    expect(dir.max[0]).toBeCloseTo(L - 10, 3);
  });
});

describe('quadro: E7 acabamento branco fosco, porta em tiras, fumê, cantos e fecho', () => {
  it('moldura e porta usam o branco fosco da biblioteca única e cantos mais arredondados', () => {
    const r = resolverFamilia(f(), { tipoId: 'dn20' });
    expect(r.erros).toEqual([]);
    const moldura = (r.corpos ?? []).find((c) => c.id === 'moldura')!;
    const porta = (r.corpos ?? []).find((c) => c.id === 'portaRebaixo')!;
    for (const c of [moldura, porta]) {
      expect(c.material).toBe('comp_branco_eletrico');
      expect(idCanonicoDeMaterial(c.material!)).toBe('comp_branco_eletrico');
    }
    expect(moldura.material).not.toBe('mat_cinza_quadro');

    const definicao = (f().corpos ?? []).find((c) => c.id === 'moldura')!;
    expect(definicao.forma.tipo).toBe('extrusao');
    if (definicao.forma.tipo === 'extrusao' && definicao.forma.perfil.tipo === 'retangulo') {
      expect(Number(definicao.forma.perfil.raioCanto)).toBeGreaterThan(10);
    }
  });

  it('porta opaca tem uma tira horizontal por fileira de módulos, com fenda fina entre elas', () => {
    const { p, c } = projetoCom({ modulosDIN: 24, montagem: 'embutir', mostrarInterior: false });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const tiras = (r.corpos ?? []).filter((q) => q.id === 'portaRebaixo');
    expect(tiras).toHaveLength(2);
    const caixas = tiras.map((t) => bboxMm([t])).sort((a, b) => a.min[2] - b.min[2]);
    // hInst 1500 com A 436 (24 módulos): as tiras vão de 1282 a 1718 mm.
    expect(caixas[0]!.min[2]).toBeCloseTo(1282, 3);
    expect(caixas[1]!.max[2]).toBeCloseTo(1718, 3);
    const fenda = caixas[1]!.min[2] - caixas[0]!.max[2];
    expect(fenda).toBeGreaterThan(1);
    expect(fenda).toBeLessThanOrEqual(3);
    for (const b of caixas) {
      expect(b.max[0] - b.min[0]).toBeCloseTo(346, 3);
      expect(b.max[2] - b.min[2]).toBeGreaterThan(170);
    }
  });

  it('porta transparente é de fumê (material da biblioteca única)', () => {
    const r = resolverFamilia(f(), { tipoId: 'dn20', valores: { portaTransparente: true } });
    expect(r.erros).toEqual([]);
    const vidro = (r.corpos ?? []).find((c) => c.id === 'portaVidroFechada')!;
    expect(vidro.material).toBe('mat_vidro_fume');
    expect(idCanonicoDeMaterial(vidro.material!)).toBe('comp_vidro_fume');
    const visor = (r.corpos ?? []).find((c) => c.id === 'visorFume');
    expect(visor).toBeUndefined();
  });

  it('fecho embutido é estreito e não sobrepõe a borda do visor', () => {
    for (const familiaId of [QUADRO, 'fam_quadro_distribuicao']) {
      const r = resolverFamilia(familiaDaBiblioteca(familiaId)!, { tipoId: familiaId === QUADRO ? 'dn20' : 'quadro12' });
      expect(r.erros, familiaId).toEqual([]);
      const fecho = bboxMm([(r.corpos ?? []).find((c) => c.id === 'fecho')!]);
      const visor = bboxMm([(r.corpos ?? []).find((c) => c.id === 'visorFume')!]);
      expect(fecho.max[0] - fecho.min[0], familiaId).toBeLessThanOrEqual(10);
      expect(fecho.min[0] > visor.max[0] || fecho.max[0] < visor.min[0], `${familiaId}: fecho e visor não se sobrepõem`).toBe(true);
    }
  });
});
