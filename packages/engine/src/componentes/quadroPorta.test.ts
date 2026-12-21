import {
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';
import { corposNoCorte } from './cortarCorpos.ts';

/*
 * Quadro de distribuição com porta articulada e espelho interno (ficha elet-quadro-porta): interior só construído com
 * a porta aberta (ou mostrarInterior), dobradiças visíveis, espelho girando por expressão, disjuntores e fiação com o
 * espelho aberto, porta transparente/opaca e geometria da porta respeitando o lado da dobradiça.
 * Junção elet-hosp: a lista de corpos fechados inclui o vão declarativo `vazioInterno` (embutir abre furo na parede).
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

function projetoCom(modulos?: ModuloQuadro[], values?: Component['values']): { p: Project; c: Component } {
  const p = createEmptyProject('quadro');
  const fam = structuredClone(f());
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    ...(modulos ? { modulos } : {}), ...(values ? { values } : {}),
  };
  p.elements.qd = c;
  return { p, c };
}

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
  { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, circuitoId: 'c1' },
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
];

describe('quadro: porta articulada e interior condicional', () => {
  it('fechada (padrão) mostra casca externa, porta fechada, visor, fecho e duas dobradiças; sem interior', () => {
    const r = resolverFamilia(f(), { tipoId: 'dn20' });
    expect(r.erros).toEqual([]);
    const ids = (r.corpos ?? []).map((c) => c.id);
    expect(ids).toEqual([
      'caixa', 'moldura', 'portaRebaixo', 'visorFume', 'fecho', 'dobradica1', 'dobradica2', 'abaSuperior',
      'nocauteTopo', 'nocauteTopo', 'nocauteTopo', 'nocauteTopo',
      'nocauteFundo', 'nocauteFundo', 'nocauteFundo', 'nocauteFundo',
      'nocauteLateralEsq', 'nocauteLateralEsq', 'nocauteLateralDir', 'nocauteLateralDir', 'vazioInterno',
    ]);
    for (const id of ['caixaParede', 'fundoCaixa', 'trilho1', 'barramentoNeutro', 'espelhoRecortes', 'fiacao1', 'portaAberta']) {
      expect(ids, id).not.toContain(id);
    }
  });

  it('anguloPorta > 0 constrói o interior mesmo sem mostrarInterior', () => {
    const r = resolverFamilia(f(), { tipoId: 'dn20', valores: { anguloPorta: 45, espelhoInterno: false } });
    expect(r.erros).toEqual([]);
    const ids = (r.corpos ?? []).map((c) => c.id);
    for (const id of ['portaAberta', 'caixaParede', 'fundoCaixa', 'trilho1', 'barramentoNeutro', 'espelhoRecortes', 'nocauteTopo']) {
      expect(ids, id).toContain(id);
    }
    expect(ids).not.toContain('portaRebaixo');
    expect(ids).not.toContain('caixa');
  });

  it('a porta aberta gira em torno da dobradiça: esquerda abre à esquerda, direita abre à direita', () => {
    const fechada = resolverFamilia(f(), { tipoId: 'dn20', valores: { L: 400, A: 500, P: 95 } });
    const bf = bboxMm([(fechada.corpos ?? []).find((c) => c.id === 'portaRebaixo')!]);
    expect(bf.max[1] - bf.min[1]).toBeLessThanOrEqual(10);

    const esq = resolverFamilia(f(), { tipoId: 'dn20', valores: { anguloPorta: 90, ladoDobradica: 'esquerda', L: 400, A: 500, P: 95 } });
    const be = bboxMm([(esq.corpos ?? []).find((c) => c.id === 'portaAberta')!]);
    expect(be.min[1]).toBeLessThan(-390);
    expect((be.min[0] + be.max[0]) / 2).toBeLessThan(10);

    const dir = resolverFamilia(f(), { tipoId: 'dn20', valores: { anguloPorta: 90, ladoDobradica: 'direita', L: 400, A: 500, P: 95 } });
    const bd = bboxMm([(dir.corpos ?? []).find((c) => c.id === 'portaAberta')!]);
    expect(bd.min[1]).toBeLessThan(-390);
    expect((bd.min[0] + bd.max[0]) / 2).toBeGreaterThan(390);
  });

  it('portaTransparente troca a porta opaca por uma porta de vidro', () => {
    const r = resolverFamilia(f(), { tipoId: 'dn20', valores: { anguloPorta: 60, portaTransparente: true } });
    expect(r.erros).toEqual([]);
    const ids = (r.corpos ?? []).map((c) => c.id);
    expect(ids).toContain('portaVidroAberta');
    expect(ids).not.toContain('portaAberta');
    expect(ids).not.toContain('visorFume');
    const vidro = (r.corpos ?? []).find((c) => c.id === 'portaVidroAberta')!;
    expect(vidro.material).toBe('mat_vidro_fume');
  });
});

describe('quadro: espelho interno articulado, disjuntores e fiação', () => {
  it('espelho lateral e superior giram por expressão, com origens distintas na dobradiça', () => {
    const lat0 = resolverFamilia(f(), { tipoId: 'dn20', valores: { anguloPorta: 30, anguloEspelho: 0, ladoEspelho: 'lateral', espelhoInterno: false } });
    const lat45 = resolverFamilia(f(), { tipoId: 'dn20', valores: { anguloPorta: 30, anguloEspelho: 45, ladoEspelho: 'lateral', espelhoInterno: false } });
    const sup45 = resolverFamilia(f(), { tipoId: 'dn20', valores: { anguloPorta: 30, anguloEspelho: 45, ladoEspelho: 'superior', espelhoInterno: false } });
    expect(lat45.erros).toEqual([]);
    expect(sup45.erros).toEqual([]);
    const e0 = (lat0.corpos ?? []).find((c) => c.id === 'espelhoRecortes')!;
    const e45 = (lat45.corpos ?? []).find((c) => c.id === 'espelhoRecortes')!;
    const s45 = (sup45.corpos ?? []).find((c) => c.id === 'espelhoRecortes')!;
    expect(e45.origem[2]).toBeCloseTo(e0.origem[2], 6);
    expect(s45.origem[2]).toBeGreaterThan(e45.origem[2] + 0.05);
    const b0 = bboxMm([e0]);
    const b45 = bboxMm([e45]);
    const bs45 = bboxMm([s45]);
    expect(b0.min[1]).toBeGreaterThanOrEqual(7.9);
    expect(b45.min[1]).toBeLessThan(0);
    expect(bs45.min[1]).toBeLessThan(0);
  });

  it('com espelho fechado (0°) os disjuntores e a fiação não aparecem; abertos, aparecem', () => {
    const fechado = projetoCom(MODULOS, { anguloPorta: 60, anguloEspelho: 0, espelhoInterno: false });
    const rf = resolverComponente(fechado.p, fechado.c);
    expect(rf.erros).toEqual([]);
    expect((rf.corpos ?? []).some((c) => c.id.startsWith('modulo_'))).toBe(false);
    expect((rf.corpos ?? []).some((c) => c.id.startsWith('fiacao'))).toBe(false);
    expect((rf.corpos ?? []).some((c) => c.id === 'espelhoRecortes')).toBe(true);

    const aberto = projetoCom(MODULOS, { anguloPorta: 60, anguloEspelho: 45, espelhoInterno: false });
    const ra = resolverComponente(aberto.p, aberto.c);
    expect(ra.erros).toEqual([]);
    expect((ra.corpos ?? []).filter((c) => c.id.startsWith('modulo_'))).toHaveLength(MODULOS.length);
    expect((ra.corpos ?? []).filter((c) => c.id.startsWith('fiacao'))).toHaveLength(3);
  });

  it('interior não é construído só com espelho aberto se a porta estiver fechada; mostrarInterior legado mantém os módulos', () => {
    const soEspelho = projetoCom(MODULOS, { anguloPorta: 0, anguloEspelho: 45, espelhoInterno: false });
    const rs = resolverComponente(soEspelho.p, soEspelho.c);
    expect(rs.erros).toEqual([]);
    expect((rs.corpos ?? []).map((c) => c.id)).toEqual([
      'caixa', 'moldura', 'portaRebaixo', 'visorFume', 'fecho', 'dobradica1', 'dobradica2', 'abaSuperior',
      'nocauteTopo', 'nocauteTopo', 'nocauteTopo', 'nocauteTopo',
      'nocauteFundo', 'nocauteFundo', 'nocauteFundo', 'nocauteFundo',
      'nocauteLateralEsq', 'nocauteLateralEsq', 'nocauteLateralDir', 'nocauteLateralDir', 'vazioInterno',
    ]);

    const legado = projetoCom(MODULOS, { mostrarInterior: true });
    const rl = resolverComponente(legado.p, legado.c);
    expect(rl.erros).toEqual([]);
    expect((rl.corpos ?? []).filter((c) => c.id.startsWith('modulo_'))).toHaveLength(MODULOS.length);
  });
});

describe('quadro: corte e elevação mostram o estado atual', () => {
  it('a projeção do quadro muda entre porta fechada e aberta; a planta continua com o símbolo de sempre', () => {
    const linha = { a: { x: 0, y: -1 }, b: { x: 1, y: -1 }, depth: 2 };
    const fechado = projetoCom(undefined, { anguloPorta: 0, L: 400, A: 500, P: 95 });
    const aberto = projetoCom(undefined, { anguloPorta: 90, L: 400, A: 500, P: 95 });
    const cf = corposNoCorte(fechado.p, linha);
    const ca = corposNoCorte(aberto.p, linha);
    expect(cf.beyond.some((b) => b.componentId === 'qd')).toBe(true);
    expect(ca.beyond.some((b) => b.componentId === 'qd')).toBe(true);
    expect(JSON.stringify(ca.beyond)).not.toBe(JSON.stringify(cf.beyond));
    expect(f()!.simbolos?.map((s) => s.id)).toEqual(['planta']);
  });
});
