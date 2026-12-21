import {
  createEmptyProject,
  dimensoesTipicasQuadro,
  disporModulosQuadro,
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
 * Quadro de distribuição por dentro (0.3.1, ficha elet-quadro): geometria do interior, knockouts nas faces descritas,
 * um corpo por módulo DIN gerado a partir de Component.modulos, bornes nomeados e medidas dentro de ±5% da referência.
 */

const QUADRO = 'fam_quadro_distribuicao_eletrico';
const f = (): ReturnType<typeof familiaDaBiblioteca> => familiaDaBiblioteca(QUADRO);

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

function projetoCom(modulos?: ModuloQuadro[], values?: Component['values']): { p: Project; c: Component } {
  const p = createEmptyProject('quadro');
  const fam = structuredClone(f()!);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    ...(modulos ? { modulos } : {}), ...(values ? { values } : {}),
  };
  p.elements.qd = c;
  return { p, c };
}

/*
 * Junção elet-hosp (hInst): a geometria do quadro passou a partir da altura de instalação padrão (hInst = 1500 mm até o
 * centro), então as cotas esperadas em z dos knockouts e dos módulos DIN incluem baseZ = 1500 − A / 2; a lista de corpos
 * fechados ganhou ainda o vão declarativo `vazioInterno` (embutir) junto com os novos corpos de integra/030.
 */

describe('quadro: interior visível e knockouts', () => {
  it('com mostrarInterior desligado resolve só a casca externa (porta fechada, visor, fecho e dobradiças)', () => {
    const r = resolverFamilia(f()!, { tipoId: 'dn20' });
    expect(r.erros).toEqual([]);
    expect(r.env.mostrarInterior).toBe(false);
    expect((r.corpos ?? []).map((c) => c.id)).toEqual([
      'caixa', 'moldura', 'portaRebaixo', 'visorFume', 'fecho', 'dobradica1', 'dobradica2', 'abaSuperior',
      'nocauteTopo', 'nocauteTopo', 'nocauteTopo', 'nocauteTopo',
      'nocauteFundo', 'nocauteFundo', 'nocauteFundo', 'nocauteFundo',
      'nocauteLateralEsq', 'nocauteLateralEsq', 'nocauteLateralDir', 'nocauteLateralDir', 'vazioInterno',
    ]);
    expect((r.corpos ?? []).some((c) => c.id === 'trilho1' || c.id.startsWith('modulo_'))).toBe(false);
  });

  it('com mostrarInterior ligado traz fundo, trilho 35 mm, barramentos com terminais, espelho e knockouts', () => {
    const r = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, espelhoInterno: false } });
    expect(r.erros).toEqual([]);
    const ids = new Set((r.corpos ?? []).map((c) => c.id));
    for (const id of ['portaAberta', 'caixaParede', 'fundoCaixa', 'trilho1', 'barramentoNeutro', 'barramentoTerra', 'espelhoRecortes', 'nocauteTopo', 'nocauteFundo', 'nocauteLateralEsq', 'nocauteLateralDir']) {
      expect(ids.has(id), id).toBe(true);
    }
    expect(ids.has('trilho2')).toBe(false);
    expect(ids.has('portaRebaixo')).toBe(false);
    const trilho = (r.corpos ?? []).find((c) => c.id === 'trilho1')!;
    expect(trilho.forma.tipo).toBe('extrusao');
    if (trilho.forma.tipo === 'extrusao') {
      const ys = trilho.forma.perfil.externo.filter((_, i) => i % 2 === 1).map((v) => v * 1000);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(35, 6);
      expect(trilho.forma.comprimento * 1000).toBeCloseTo(7.5, 6);
    }
    const bt = bboxMm([trilho]);
    expect(bt.max[2] - bt.min[2]).toBeCloseTo(35, 4);
    expect((r.corpos ?? []).filter((c) => c.id === 'terminaisNeutro')).toHaveLength(12);
    expect((r.corpos ?? []).filter((c) => c.id === 'terminaisTerra')).toHaveLength(12);
    expect((r.corpos ?? []).filter((c) => c.id === 'nocauteTopo')).toHaveLength(4);
    expect((r.corpos ?? []).filter((c) => c.id === 'nocauteFundo')).toHaveLength(4);
    expect((r.corpos ?? []).filter((c) => c.id === 'nocauteLateralEsq')).toHaveLength(2);
    expect((r.corpos ?? []).filter((c) => c.id === 'nocauteLateralDir')).toHaveLength(2);
  });

  it('36 e 54 módulos DIN têm três trilhos (12 e 18 posições por fileira)', () => {
    const r36 = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: 36 } });
    const r54 = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: 54 } });
    expect(r36.erros).toEqual([]);
    expect(r54.erros).toEqual([]);
    expect(r36.env.trilhos).toBe(3);
    expect(r36.env.posicoesPorTrilho).toBe(12);
    expect((r36.corpos ?? []).filter((c) => c.id.startsWith('trilho')).map((c) => c.id)).toEqual(['trilho1', 'trilho2', 'trilho3']);
    expect(r54.env.trilhos).toBe(3);
    expect(r54.env.posicoesPorTrilho).toBe(18);
    expect((r54.corpos ?? []).filter((c) => c.id.startsWith('trilho')).map((c) => c.id)).toEqual(['trilho1', 'trilho2', 'trilho3']);
  });

  it('knockouts nas faces e posições descritas, com diâmetros 25 e 32 mm', () => {
    for (const [n, L, A, P] of [[12, 275, 210, 95], [36, 330, 460, 95]] as const) {
      const r = resolverFamilia(f()!, { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: n } });
      const corpos = r.corpos ?? [];
      const baseZ = 1500 - A / 2;
      const topo = corpos.filter((c) => c.id === 'nocauteTopo').sort((a, b) => a.indice - b.indice);
      expect(topo).toHaveLength(4);
      for (let i = 0; i < 4; i++) {
        const b = bboxMm([topo[i]!]);
        const centroX = (b.min[0] + b.max[0]) / 2;
        const centroY = (b.min[1] + b.max[1]) / 2;
        const centroZ = (b.min[2] + b.max[2]) / 2;
        expect(centroX, `topo ${i + 1} x`).toBeCloseTo(L * (i + 1) / 5, 3);
        expect(centroY, `topo ${i + 1} y`).toBeCloseTo(P / 2, 3);
        expect(centroZ, `topo ${i + 1} z`).toBeCloseTo(baseZ + A - 1, 3);
        expect(b.max[0] - b.min[0], `topo ${i + 1} Ø`).toBeCloseTo(i === 0 || i === 3 ? 25 : 32, 2);
      }
      const fundo = corpos.filter((c) => c.id === 'nocauteFundo').sort((a, b) => a.indice - b.indice);
      expect(fundo).toHaveLength(4);
      for (let i = 0; i < 4; i++) {
        const b = bboxMm([fundo[i]!]);
        expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(L * (i + 1) / 5, 3);
        expect((b.min[1] + b.max[1]) / 2).toBeCloseTo(P / 2, 3);
        expect((b.min[2] + b.max[2]) / 2).toBeCloseTo(baseZ + 1, 3);
        expect(b.max[0] - b.min[0]).toBeCloseTo(i === 0 || i === 3 ? 25 : 32, 2);
      }
      const esq = corpos.filter((c) => c.id === 'nocauteLateralEsq').sort((a, b) => a.indice - b.indice);
      const dir = corpos.filter((c) => c.id === 'nocauteLateralDir').sort((a, b) => a.indice - b.indice);
      for (const [lista, lado] of [[esq, 0], [dir, L]] as const) {
        expect(lista).toHaveLength(2);
        for (let i = 0; i < 2; i++) {
          const b = bboxMm([lista[i]!]);
          const centroX = (b.min[0] + b.max[0]) / 2;
          expect(centroX, `lateral ${lado} x`).toBeCloseTo(lado === 0 ? 1 : L - 1, 3);
          expect((b.min[1] + b.max[1]) / 2).toBeCloseTo(P / 2, 3);
          expect((b.min[2] + b.max[2]) / 2).toBeCloseTo(baseZ + (i === 0 ? A * 0.70 : A * 0.35), 3);
          expect(b.max[2] - b.min[2]).toBeCloseTo(i === 0 ? 25 : 32, 2);
        }
      }
    }
  });
});

describe('quadro: medidas do modelo dentro de ±5% da referência escolhida', () => {
  const REFERENCIA: ReadonlyArray<readonly [number, number, number, number]> = [
    [4, 136, 221, 95],
    [8, 200, 250, 95],
    [12, 275, 210, 95],
    [18, 380, 210, 95],
    [24, 330, 360, 95],
    [36, 330, 460, 95],
    [54, 380, 460, 95],
    [72, 380, 610, 95],
    [96, 490, 610, 95],
  ];

  it('L, A e P resolvidos ficam dentro de ±5% da tabela para todos os módulos DIN, embutir e sobrepor', () => {
    for (const [n, L, A, P] of REFERENCIA) {
      for (const montagem of ['embutir', 'sobrepor'] as const) {
        const { p, c } = projetoCom(undefined, { modulosDIN: n, montagem, mostrarInterior: false });
        const r = resolverComponente(p, c);
        expect(r.erros, `${n}/${montagem}`).toEqual([]);
        const refP = montagem === 'sobrepor' ? 100 : P;
        expect(r.env.L).toBeCloseTo(dimensoesTipicasQuadro(n, montagem).L, 6);
        const moldura = (r.corpos ?? []).find((q) => q.id === 'moldura')!;
        const caixa = (r.corpos ?? []).find((q) => q.id === 'caixa')!;
        const bm = bboxMm([moldura]);
        const bc = bboxMm([caixa]);
        const largura = bm.max[0] - bm.min[0];
        const altura = bm.max[2] - bm.min[2];
        const profundidade = bc.max[1] - bm.min[1];
        expect(Math.abs(largura - L) / L, `${n}/${montagem} L`).toBeLessThanOrEqual(0.05);
        expect(Math.abs(altura - A) / A, `${n}/${montagem} A`).toBeLessThanOrEqual(0.05);
        expect(Math.abs(profundidade - refP) / refP, `${n}/${montagem} P`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  it('o disjuntor resolvido mede 18 mm por polo, 83/90/100 mm de altura e 70 mm de profundidade', () => {
    const modulos: ModuloQuadro[] = [
      { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
      { id: 'm2', tipo: '2P', polos: 2, corrente: 20 },
      { id: 'm3', tipo: '3P', polos: 3, corrente: 25 },
      { id: 'dr2', tipo: 'DR2P', polos: 2, corrente: 25 },
      { id: 'dr4', tipo: 'DR4P', polos: 4, corrente: 40 },
      { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20 },
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
    ];
    const { p, c } = projetoCom(modulos, { mostrarInterior: true, modulosDIN: 18, montagem: 'embutir', L: 380, A: 320, P: 95 });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const refs: Record<string, [number, number, number]> = {
      m1: [18, 83, 70], m2: [36, 83, 70], m3: [54, 83, 70], dr2: [36, 90, 70], dr4: [72, 90, 70], dps: [36, 90, 70], g: [54, 100, 70],
    };
    for (const m of modulos) {
      const corpo = (r.corpos ?? []).filter((q) => q.id === `modulo_${m.id}`);
      expect(corpo, `um corpo por módulo ${m.id}`).toHaveLength(1);
      const b = bboxMm(corpo);
      const dims = [b.max[0] - b.min[0], b.max[2] - b.min[2], b.max[1] - b.min[1]];
      const ref = refs[m.id]!;
      for (let k = 0; k < 3; k++) expect(Math.abs(dims[k]! - ref[k]!) / ref[k]!, `${m.id} dim ${k}`).toBeLessThanOrEqual(0.05);
    }
  });
});

describe('quadro: módulos DIN resolvidos e bornes nomeados', () => {
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
    { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, circuitoId: 'c1' },
    { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
  ];

  it('gera exatamente um corpo por módulo e respeita trilho/índice/posição do disporModulosQuadro', () => {
    const { p, c } = projetoCom(modulos, { mostrarInterior: true, modulosDIN: 8, montagem: 'embutir', L: 200, A: 250, P: 95 });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const corposMod = (r.corpos ?? []).filter((q) => q.id.startsWith('modulo_'));
    expect(corposMod).toHaveLength(modulos.length);
    const disp = disporModulosQuadro(modulos, { L: 200, A: 250, P: 95, trilhos: 1, posicoesPorTrilho: 8 });
    const baseZ = 1500 - 250 / 2;
    for (const d of disp) {
      const corpo = (r.corpos ?? []).find((q) => q.id === `modulo_${d.moduloId}`)!;
      const b = bboxMm([corpo]);
      expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(d.xCentroMm, 2);
      expect((b.min[1] + b.max[1]) / 2).toBeCloseTo(d.yFrontalMm + d.profundidadeMm / 2, 2);
      expect((b.min[2] + b.max[2]) / 2).toBeCloseTo(baseZ + d.zCentroMm, 2);
    }
  });

  it('sem mostrarInterior não gera corpos dos módulos, mas a lista continua nos dados da instância', () => {
    const { p, c } = projetoCom(modulos, { mostrarInterior: false, modulosDIN: 8 });
    const r = resolverComponente(p, c);
    expect((r.corpos ?? []).some((q) => q.id.startsWith('modulo_'))).toBe(false);
    expect(c.modulos?.map((m) => m.id)).toEqual(['g', 'dr', 'm1']);
  });

  it('a lista de módulos entra na chave da memória de resolução: mudar a lista muda a geometria resolvida', () => {
    const a = projetoCom(modulos, { mostrarInterior: true, modulosDIN: 8 });
    const b = projetoCom(modulos.slice(0, 2), { mostrarInterior: true, modulosDIN: 8 });
    const ra = resolverComponente(a.p, a.c);
    const rb = resolverComponente(b.p, b.c);
    expect(ra).not.toBe(rb);
    expect((ra.corpos ?? []).filter((q) => q.id.startsWith('modulo_'))).toHaveLength(3);
    expect((rb.corpos ?? []).filter((q) => q.id.startsWith('modulo_'))).toHaveLength(2);
  });
});
