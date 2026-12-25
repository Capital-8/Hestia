import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  barrasDoElemento,
  createEmptyProject,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  tabelaFerrosDoProjeto,
  type Beam,
  type Project,
  type Slab,
} from '@hestia/model';
import { coletarBarrasEstruturais } from '../armaduras/coleta.ts';
import { coletarArmadurasDoProjeto } from '../model3d/armaduraOverlay.ts';
import { detalharLaje } from './laje.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const };
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];
const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function cenario(): { store: ProjectStore; esq: Slab; dir: Slab } {
  const base = createEmptyProject('laje-armadura-cache-031');
  base.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  base.slabTypes.ls_mac12 = {
    ...base.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [{ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' }],
  };
  const s = new ProjectStore(base);
  for (const v of [
    reto('borda_esq', 0, 0, 0, 4),
    reto('borda_dir', 8, 0, 8, 4),
    reto('borda_baixo', 0, 0, 8, 0),
    reto('borda_cima', 0, 4, 8, 4),
    reto('meio', 4, 0, 4, 4),
  ]) s.exec({ type: 'addBeam', beam: v });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  const slabs = Object.values(s.project.elements).filter(isSlab).sort((a, b) => a.id.localeCompare(b.id));
  const esq = slabs[0]!;
  const dir = slabs[1]!;
  const apoio = esq.apoiosBorda!.find((a) => a.vigaId === 'meio')!;
  s.exec({
    type: 'updateElements',
    ids: [esq.id],
    patch: { armadurasApoio: [{ borda: apoio.borda, vigaId: 'meio', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.5 }] },
  });
  return { store: s, esq: s.project.elements[esq.id] as Slab, dir: s.project.elements[dir.id] as Slab };
}

const labels = (d: { lista: { labels: readonly { text: string }[] } }): string[] => d.lista.labels.map((l) => l.text);
const sup10 = <T extends { face?: string; bitolaMm: number }>(bars: readonly T[]): T[] => bars.filter((b) => b.face === 'superior' && b.bitolaMm === 10);

function estados(p: Project, esqId: string) {
  const slab = p.elements[esqId] as Slab;
  const detalhe = detalharLaje(p, esqId, OPC);
  const plantas = detalhe.desenhos.filter((d) => d.id.startsWith('planta-negativa-'));
  const textosPlanta = plantas.flatMap(labels);
  const tabela = tabelaFerrosDoProjeto(p);
  const pos10 = tabela.grupos.flatMap((g) => g.posicoes).filter((x) => x.bitolaMm === 10);
  const tresD = coletarArmadurasDoProjeto(p).barras;
  const coleta2d = coletarBarrasEstruturais(p).barras;
  const barrasEl = barrasDoElemento(p, slab.id);
  return {
    textosPlanta,
    pos10,
    tresD10: sup10(tresD),
    coleta2d10: sup10(coleta2d.map((x) => x.barra)),
    barrasEl10: sup10(barrasEl),
  };
}

describe('lajeArmaduraApoio: cache do índice por viga e desenho/tabela/3D após edições e desfazer', () => {
  it('mover viga, mudar/apagar vizinho e desfazer não deixam barras velhas em planta, tabela e 3D', () => {
    const { store, esq, dir } = cenario();
    const id = esq.id;
    const dirId = dir.id;

    // Conjunto único compartilhado: 16 barras de 1,25 m.
    let e = estados(store.project, id);
    expect(e.barrasEl10).toHaveLength(16);
    expect(e.tresD10).toHaveLength(16);
    expect(e.coleta2d10).toHaveLength(16);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 1.25) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.textosPlanta.some((t) => /^16 N\d+ ø10,0 c\/25 C=125$/.test(t))).toBe(true);

    // Mudar o vizinho para rebaixo: dois lados em faces opostas, 16 de 0,925 m + 16 de 0,675 m.
    store.exec({ type: 'updateElements', ids: [dirId], patch: { heightOffset: -0.3 } });
    e = estados(store.project, id);
    expect(e.barrasEl10).toHaveLength(32);
    expect(e.tresD10).toHaveLength(32);
    expect(e.coleta2d10).toHaveLength(32);
    expect(e.barrasEl10.filter((b) => Math.abs(b.comprimentoM - 0.925) < 1e-9)).toHaveLength(16);
    expect(e.barrasEl10.filter((b) => Math.abs(b.comprimentoM - 0.675) < 1e-9)).toHaveLength(16);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 0.925) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 0.675) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.pos10.some((x) => Math.abs(x.comprimentoUnitarioM - 1.25) < 1e-9)).toBe(false);
    expect(e.textosPlanta.some((t) => t.includes('C=125'))).toBe(false);
    // 925 mm arredonda para cima, como 675 mm (C=68).
    expect(e.textosPlanta.some((t) => /^16 N\d+ ø10,0 c\/25 C=93$/.test(t))).toBe(true);
    expect(e.textosPlanta.some((t) => /^16 N\d+ ø10,0 c\/25 C=68$/.test(t))).toBe(true);

    // Apagar o vizinho: só o lado do dono (16 barras dobradas na viga, 0,925 m).
    store.exec({ type: 'deleteElements', ids: [dirId] });
    e = estados(store.project, id);
    expect(e.barrasEl10).toHaveLength(16);
    expect(e.tresD10).toHaveLength(16);
    expect(e.coleta2d10).toHaveLength(16);
    for (const b of [...e.barrasEl10, ...e.tresD10]) expect(b.comprimentoM).toBeCloseTo(0.925, 9);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 0.925) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.textosPlanta.some((t) => t.includes('C=125'))).toBe(false);

    // Desfazer apagar e desfazer rebaixo: volta o conjunto único de 1,25 m nas três saídas.
    store.undo();
    e = estados(store.project, id);
    expect(e.barrasEl10).toHaveLength(32);
    expect(e.tresD10).toHaveLength(32);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 0.925) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 0.675) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.textosPlanta.some((t) => t.includes('C=125'))).toBe(false);

    store.undo();
    e = estados(store.project, id);
    expect(e.barrasEl10).toHaveLength(16);
    expect(e.tresD10).toHaveLength(16);
    expect(e.coleta2d10).toHaveLength(16);
    for (const b of [...e.barrasEl10, ...e.tresD10]) expect(b.comprimentoM).toBeCloseTo(1.25, 9);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 1.25) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.textosPlanta.some((t) => /^16 N\d+ ø10,0 c\/25 C=125$/.test(t))).toBe(true);
    expect(e.textosPlanta.some((t) => t.includes('C=93'))).toBe(false);

    // Mover a viga: o painel lançado acompanha (acompanhamento das vigas) e a armadura vai junto nas três saídas.
    const maiorX = (barras: typeof e.barrasEl10): number => Math.max(...barras.flatMap((b) => b.pontos.map((q) => q[0])));
    const antes = maiorX(e.barrasEl10);
    store.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 0.5, y: 0 } } });
    e = estados(store.project, id);
    expect(e.barrasEl10).toHaveLength(16);
    expect(e.tresD10).toHaveLength(16);
    expect(e.coleta2d10).toHaveLength(16);
    expect(maiorX(e.barrasEl10)).toBeCloseTo(antes + 0.5, 6);
    expect(e.textosPlanta.some((t) => /^16 N\d+ ø10,0 c\/25 C=125$/.test(t))).toBe(true);

    // Desfazer voltar o conjunto único.
    store.undo();
    e = estados(store.project, id);
    expect(e.barrasEl10).toHaveLength(16);
    expect(e.tresD10).toHaveLength(16);
    expect(e.coleta2d10).toHaveLength(16);
    for (const b of [...e.barrasEl10, ...e.tresD10]) expect(b.comprimentoM).toBeCloseTo(1.25, 9);
    expect(e.pos10.filter((x) => Math.abs(x.comprimentoUnitarioM - 1.25) < 1e-9).reduce((s, x) => s + x.quantidadeTotal, 0)).toBe(16);
    expect(e.textosPlanta.some((t) => /^16 N\d+ ø10,0 c\/25 C=125$/.test(t))).toBe(true);
  });
});
