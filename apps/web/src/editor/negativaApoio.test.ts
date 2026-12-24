import { beforeEach, describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  gerarArmaduraEstrutural,
  makeBeam,
  makeLevel,
  makeSlab,
  tabelaFerrosDoProjeto,
  type Beam,
  type Id,
  type Project,
  type Slab,
} from '@hestia/model';
import { coletarBarrasEstruturais, coletarArmadurasDoProjeto, estatisticasGeracaoArmadura, projetarArmaduras, zerarEstatisticasGeracaoArmadura } from '@hestia/render';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import { useI18n } from './i18n.ts';
import {
  alvosNegativaApoio,
  aplicarNegativaApoio,
  ativarNegativaApoio,
  desativarNegativaApoio,
  dividirLajesParaNegativa,
  estatisticasNegativaApoio,
  lajesNaoDivididasParaViga,
  obterTrechosNegativaApoio,
  removerNegativaApoio,
  selecionarVigaNegativaApoio,
  useNegativaApoio,
  vigaElegivelNegativa,
  vigasElegiveisNegativaNoNivel,
  zerarEstatisticasNegativaApoio,
  type TrechoNegativaApoio,
  type ValoresNegativaApoio,
} from './negativaApoio.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];

function baseProject(): Project {
  const p = createEmptyProject('negativa apoio');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [{ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' }],
  };
  return p;
}

function addBeam(p: Project, id: Id, a: Vec2, b: Vec2, extra: Partial<Beam> = {}): void {
  p.elements[id] = {
    ...makeBeam({ id, typeId: 'bt_conc_15x40', levelId: 'lv_0', a, b, marca: id.toUpperCase(), ...extra }),
    order: p.nextOrder++,
  } as Beam;
}

/** Duas lajes lado a lado com uma viga no eixo x=4 (a viga do meio). */
function duasLajesComViga(opts: { rebaixo?: boolean; ordemBAntes?: boolean } = {}): { store: ProjectStore; a: Id; b: Id; v: Id } {
  const p = baseProject();
  let orderA = p.nextOrder++;
  let orderB = p.nextOrder++;
  if (opts.ordemBAntes) [orderA, orderB] = [orderB, orderA];
  addBeam(p, 'v', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
  p.elements.a = {
    ...makeSlab({
      id: 'a', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 4), marca: 'L1',
      apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }],
    }),
    order: orderA,
  } as Slab;
  p.elements.b = {
    ...makeSlab({
      id: 'b', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(4, 0, 8, 4), marca: 'L2',
      apoiosBorda: [{ borda: 3, tipo: 'eixo', vigaId: 'v' }],
      ...(opts.rebaixo ? { heightOffset: -0.25 } : {}),
    }),
    order: orderB,
  } as Slab;
  const store = new ProjectStore(p);
  editor.load(store.project, 'negativa-apoio.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null, dialog: null, dialogArg: null });
  editor.setTool('select');
  return { store: editor.store, a: 'a', b: 'b', v: 'v' };
}

/** Quatro lajes em linha com três vigas (v1, v2, v3) entre elas. */
function quatroLajesTresVigas(): { store: ProjectStore; vigas: Id[]; slabs: Id[] } {
  const p = baseProject();
  addBeam(p, 'v1', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
  addBeam(p, 'v2', { x: 8, y: -0.5 }, { x: 8, y: 4.5 });
  addBeam(p, 'v3', { x: 12, y: -0.5 }, { x: 12, y: 4.5 });
  const apoios = [
    [{ borda: 1, tipo: 'eixo' as const, vigaId: 'v1' }],
    [{ borda: 3, tipo: 'eixo' as const, vigaId: 'v1' }, { borda: 1, tipo: 'eixo' as const, vigaId: 'v2' }],
    [{ borda: 3, tipo: 'eixo' as const, vigaId: 'v2' }, { borda: 1, tipo: 'eixo' as const, vigaId: 'v3' }],
    [{ borda: 3, tipo: 'eixo' as const, vigaId: 'v3' }],
  ];
  for (let i = 0; i < 4; i++) {
    p.elements[`l${i + 1}`] = {
      ...makeSlab({
        id: `l${i + 1}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(i * 4, 0, (i + 1) * 4, 4), marca: `L${i + 1}`,
        apoiosBorda: apoios[i]!,
      }),
      order: p.nextOrder++,
    } as Slab;
  }
  const store = new ProjectStore(p);
  editor.load(store.project, 'negativa-quatro.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null, dialog: null, dialogArg: null });
  editor.setTool('select');
  return { store: editor.store, vigas: ['v1', 'v2', 'v3'], slabs: ['l1', 'l2', 'l3', 'l4'] };
}

const itemDoApoio = (store: ProjectStore, slabId: Id, vigaId: Id) => (store.project.elements[slabId] as Slab).armadurasApoio?.find((x) => x.vigaId === vigaId);
const trechoUnico = (store: ProjectStore, vigaId: Id): TrechoNegativaApoio => {
  const t = obterTrechosNegativaApoio(store.project, vigaId);
  expect(t).toHaveLength(1);
  return t[0]!;
};
const aplicar = (store: ProjectStore, trechos: TrechoNegativaApoio[], valores: Partial<ValoresNegativaApoio>): boolean =>
  aplicarNegativaApoio(store, trechos.map((t) => ({ trecho: t, valores: { ...t.valores, ...valores } })), 'Aplicar negativa');

describe('armadura negativa: modelo, editor e planta/3D/tabela', () => {
  beforeEach(() => {
    useI18nReset();
    useNegativaApoio.setState({ ativo: false, beamId: null, escopo: 'viga', selecionadas: [], manterAjustadas: true, naoDivididas: [] });
  });

  it('1: uma viga entre duas lajes — ativação pede a viga, realce só elegível, clique abre a viga e aplica coerente nas duas lajes num desfazer', () => {
    const { store } = duasLajesComViga();
    ativarNegativaApoio();
    expect(useUi.getState().status).toEqual({ key: 'neg_msg_clique_viga' });
    expect(vigasElegiveisNegativaNoNivel(store.project, 'lv_0')).toEqual(['v']);
    expect(vigaElegivelNegativa(store.project, 'v')).toBe(true);
    // Realce na planta pela consulta espacial.
    editor.pointer('move', { raw: { x: 4, y: 2 }, shift: false, ctrl: false, alt: false });
    expect(useUi.getState().hover).toBe('v');
    editor.pointer('move', { raw: { x: 1, y: 1 }, shift: false, ctrl: false, alt: false });
    expect(useUi.getState().hover).toBeNull();
    editor.pointer('click', { raw: { x: 4, y: 2 }, shift: false, ctrl: false, alt: false });
    expect(useNegativaApoio.getState().beamId).toBe('v');
    const t = trechoUnico(store, 'v');
    expect(t.lados.a?.nome).toBe('L1');
    expect(t.lados.b?.nome).toBe('L2');
    expect(t.valores).toMatchObject({ bitolaMm: 8, espacamentoCm: 15, compA: 0.5, compB: 0.5, dobraM: 0.1 });
    expect(t.ajustado).toBe(false);

    expect(aplicar(store, [t], { bitolaMm: 10, espacamentoCm: 20, compA: 0.8, compB: 0.7, dobraM: 0.12 })).toBe(true);
    const ia = itemDoApoio(store, 'a', 'v')!;
    const ib = itemDoApoio(store, 'b', 'v')!;
    expect(ia).toMatchObject({ vigaId: 'v', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0.7, pernaM: 0.12 });
    expect(ib).toMatchObject({ vigaId: 'v', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.7, direitaM: 0.8, pernaM: 0.12 });
    expect(trechoUnico(store, 'v').valores).toMatchObject({ bitolaMm: 10, espacamentoCm: 20, compA: 0.8, compB: 0.7, dobraM: 0.12 });
    expect(trechoUnico(store, 'v').ajustado).toBe(true);

    // Planta (projeção 2D), corte/3D (coleta) e tabela leem o mesmo valor gerado pelo modelo.
    const barrasA = gerarArmaduraEstrutural(store.project, store.project.elements.a as Slab).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    const barrasB = gerarArmaduraEstrutural(store.project, store.project.elements.b as Slab).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    expect(barrasA.length).toBeGreaterThan(0);
    expect(barrasB).toHaveLength(0); // barra única, sem duplicar
    const coleta = coletarBarrasEstruturais(store.project, { levelIds: ['lv_0'] }).barras.filter((b) => b.barra.face === 'superior' && b.barra.bitolaMm === 10);
    expect(coleta).toHaveLength(barrasA.length);
    const dados3d = coletarArmadurasDoProjeto(store.project).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    expect(dados3d).toHaveLength(barrasA.length);
    const proj = projetarArmaduras(store.project, {
      origem: [0, 0, 0], direcao: [1, 0, 0], normal: [0, 1, 0],
      janela: { uMin: -10, uMax: 20, vMin: -10, vMax: 10 }, modo: 'elevacao', profundidadeMax: 20,
    });
    const linhasProj = proj.primitivas.filter((p) => p.elementoId === 'a' && p.face === 'superior');
    expect(linhasProj.length).toBeGreaterThan(0);
    expect(linhasProj.every((p) => p.bitolaMm === 10)).toBe(true);
    // Corte vertical atravessando o meio da laje: as barras aparecem cortadas com a mesma bitola.
    const corte = projetarArmaduras(store.project, {
      origem: [0, 2, 0], direcao: [1, 0, 0], normal: [0, 1, 0],
      janela: { uMin: -10, uMax: 20, vMin: -10, vMax: 10 }, modo: 'corte', profundidadeMax: 20,
    });
    const primCorte = corte.primitivas.filter((p) => p.elementoId === 'a' && p.face === 'superior' && p.bitolaMm === 10);
    expect(primCorte.length).toBeGreaterThan(0);
    const tabela = tabelaFerrosDoProjeto(store.project);
    const totalTabela = tabela.grupos.flatMap((g) => g.posicoes).filter((p) => p.bitolaMm === 10 && p.comprimentoUnitarioM > 1.3).reduce((s, p) => s + p.quantidadeTotal, 0);
    expect(totalTabela).toBeGreaterThan(0);
    expect(totalTabela).toBeLessThanOrEqual(barrasA.length);

    // Um único desfazer restaura as duas lajes.
    store.undo();
    expect((store.project.elements.a as Slab).armadurasApoio).toBeUndefined();
    expect((store.project.elements.b as Slab).armadurasApoio).toBeUndefined();
    store.redo();
    expect(itemDoApoio(store, 'a', 'v')?.bitolaMm).toBe(10);
    expect(itemDoApoio(store, 'b', 'v')?.bitolaMm).toBe(10);
  });

  it('funciona na 3D pela mesma via de seleção (hit3d da viga)', () => {
    const { store } = duasLajesComViga();
    useUi.setState({ view: '3d' });
    ativarNegativaApoio();
    editor.pointer('click', { raw: { x: 0, y: 0 }, hit3d: 'v', shift: false, ctrl: false, alt: false });
    expect(useNegativaApoio.getState().beamId).toBe('v');
    expect(obterTrechosNegativaApoio(store.project, 'v')).toHaveLength(1);
  });

  it('2: selecionadas e todas do pavimento — valores gerais, manter ajustadas (com contagem), sem manter, e um desfazer', () => {
    const { store, vigas } = quatroLajesTresVigas();
    ativarNegativaApoio();
    selecionarVigaNegativaApoio(store.project, 'v1', false);
    const t1 = trechoUnico(store, 'v1');
    expect(aplicar(store, [t1], { bitolaMm: 12, espacamentoCm: 18, compA: 0.9, compB: 0.4, dobraM: 0.15 })).toBe(true);

    // Vigas selecionadas: Shift+clique soma e tira, com contagem à vista.
    selecionarVigaNegativaApoio(store.project, 'v2', true);
    selecionarVigaNegativaApoio(store.project, 'v3', true);
    expect(useNegativaApoio.getState()).toMatchObject({ escopo: 'selecionadas', selecionadas: ['v1', 'v2', 'v3'] });
    selecionarVigaNegativaApoio(store.project, 'v2', true);
    expect(useNegativaApoio.getState().selecionadas).toEqual(['v1', 'v3']);
    const alvosSel = alvosNegativaApoio(store.project, { beamId: 'v1', escopo: 'selecionadas', selecionadas: ['v1', 'v3'], manterAjustadas: true });
    expect(alvosSel.vigasAlvo).toEqual(['v1', 'v3']);
    expect(alvosSel.trechos).toHaveLength(2);
    expect(aplicar(store, alvosSel.trechos, { bitolaMm: 10, espacamentoCm: 20, compA: 0.6, compB: 0.6, dobraM: 0.1 })).toBe(true);
    expect(itemDoApoio(store, 'l1', 'v1')?.bitolaMm).toBe(10);
    expect(itemDoApoio(store, 'l4', 'v3')?.bitolaMm).toBe(10);
    expect(obterTrechosNegativaApoio(store.project, 'v2')[0]!.valores.bitolaMm).toBe(8);
    store.undo();
    expect(obterTrechosNegativaApoio(store.project, 'v2')[0]!.valores.bitolaMm).toBe(8);
    expect(obterTrechosNegativaApoio(store.project, 'v3')[0]!.valores.bitolaMm).toBe(8);

    // Todas do pavimento mantendo as já ajustadas: v1 (ajustada) fica intacta; v2 e v3 recebem o valor geral.
    const alvosMantendo = alvosNegativaApoio(store.project, { beamId: 'v1', escopo: 'pavimento', selecionadas: [], manterAjustadas: true });
    expect(alvosMantendo.vigasMantidas).toEqual(['v1']);
    expect(alvosMantendo.vigasAlvo.sort()).toEqual(['v2', 'v3']);
    expect(aplicar(store, alvosMantendo.trechos, { bitolaMm: 9, espacamentoCm: 25, compA: 0.55, compB: 0.55, dobraM: 0.1 })).toBe(true);
    expect(itemDoApoio(store, 'l1', 'v1')).toMatchObject({ bitolaMm: 12, espacamentoCm: 18, esquerdaM: 0.9, direitaM: 0.4 });
    expect(itemDoApoio(store, 'l2', 'v2')?.bitolaMm).toBe(9);
    expect(itemDoApoio(store, 'l4', 'v3')?.bitolaMm).toBe(9);
    // Um desfazer volta v2 e v3 sem tocar em v1.
    store.undo();
    expect(itemDoApoio(store, 'l1', 'v1')?.bitolaMm).toBe(12);
    expect(obterTrechosNegativaApoio(store.project, 'v2')[0]!.valores.bitolaMm).toBe(8);
    expect(obterTrechosNegativaApoio(store.project, 'v3')[0]!.valores.bitolaMm).toBe(8);
    store.redo();

    // Todas sem manter: aplica em todas, inclusive a ajustada.
    const alvosSemManter = alvosNegativaApoio(store.project, { beamId: 'v1', escopo: 'pavimento', selecionadas: [], manterAjustadas: false });
    expect(alvosSemManter.vigasAlvo.sort()).toEqual([...vigas].sort());
    expect(alvosSemManter.vigasMantidas).toEqual([]);
    expect(aplicar(store, alvosSemManter.trechos, { bitolaMm: 8, espacamentoCm: 15, compA: 0.5, compB: 0.5, dobraM: 0.1 })).toBe(true);
    for (const v of vigas) {
      expect(obterTrechosNegativaApoio(store.project, v)[0]!.valores.bitolaMm).toBe(8);
    }
    store.undo();
    expect(itemDoApoio(store, 'l1', 'v1')?.bitolaMm).toBe(12);
    expect(itemDoApoio(store, 'l2', 'v2')?.bitolaMm).toBe(9);
  });

  it('5: remover tira a armadura do alcance num desfazer e a viga continua elegível para receber de novo', () => {
    const { store } = duasLajesComViga();
    const t0 = trechoUnico(store, 'v');
    expect(aplicar(store, [t0], { bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.6, dobraM: 0.1 })).toBe(true);
    const t1 = trechoUnico(store, 'v');
    expect(t1.valores.bitolaMm).toBe(10);
    expect(removerNegativaApoio(store, [t1], 'Remover negativa')).toBe(true);
    expect(itemDoApoio(store, 'a', 'v')).toBeUndefined();
    expect(itemDoApoio(store, 'b', 'v')).toBeUndefined();
    expect(gerarArmaduraEstrutural(store.project, store.project.elements.a as Slab).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10)).toHaveLength(0);
    expect(vigaElegivelNegativa(store.project, 'v')).toBe(true);
    // Recebe de novo e o valor gravado vale.
    const t2 = trechoUnico(store, 'v');
    expect(t2.valores.bitolaMm).toBe(8);
    expect(aplicar(store, [t2], { bitolaMm: 12 })).toBe(true);
    expect(itemDoApoio(store, 'a', 'v')?.bitolaMm).toBe(12);
    expect(itemDoApoio(store, 'b', 'v')?.bitolaMm).toBe(12);
    store.undo();
    expect(itemDoApoio(store, 'a', 'v')).toBeUndefined();
    store.undo();
    expect(itemDoApoio(store, 'a', 'v')).toMatchObject({ bitolaMm: 10, esquerdaM: 0.7, direitaM: 0.6 });
    expect(itemDoApoio(store, 'b', 'v')).toMatchObject({ bitolaMm: 10, esquerdaM: 0.6, direitaM: 0.7 });
    store.undo();
    expect(itemDoApoio(store, 'a', 'v')).toBeUndefined();
  });

  it('7: duas lajes com donos diferentes gravam coerente e a barra continua única (sem duplicar)', () => {
    const { store } = duasLajesComViga();
    // B tem o menor order: dono explícito pelo painel antigo, com comprimento 0.9 em B e 0.4 em A.
    store.exec({
      type: 'updateElements',
      ids: ['b'],
      patch: { armadurasApoio: [{ borda: 3, vigaId: 'v', bitolaMm: 12, espacamentoCm: 20, esquerdaM: 0.9, direitaM: 0.4 }] },
    });
    let t = trechoUnico(store, 'v');
    expect(t.valores).toMatchObject({ bitolaMm: 12, compA: 0.4, compB: 0.9 });
    expect(t.ajustado).toBe(true);
    // Antes de aplicar, B é a dona explícita (A ainda é o ponto de partida): a barra continua única.
    const antesA = gerarArmaduraEstrutural(store.project, store.project.elements.a as Slab).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 12);
    const antesB = gerarArmaduraEstrutural(store.project, store.project.elements.b as Slab).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 12);
    expect(antesA.length + antesB.length).toBeGreaterThan(0);
    expect(antesA.length === 0 || antesB.length === 0).toBe(true);
    expect(aplicar(store, [t], { bitolaMm: 10, espacamentoCm: 25, compA: 0.6, compB: 0.8, dobraM: 0.11 })).toBe(true);
    expect(itemDoApoio(store, 'a', 'v')).toMatchObject({ bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.6, direitaM: 0.8, pernaM: 0.11 });
    expect(itemDoApoio(store, 'b', 'v')).toMatchObject({ bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.8, direitaM: 0.6, pernaM: 0.11 });
    const barrasA = gerarArmaduraEstrutural(store.project, store.project.elements.a as Slab).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    const barrasB = gerarArmaduraEstrutural(store.project, store.project.elements.b as Slab).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    expect(barrasA.length + barrasB.length).toBeGreaterThan(0);
    expect(barrasA.length === 0 || barrasB.length === 0).toBe(true);
    const tabela = tabelaFerrosDoProjeto(store.project);
    const qtd = tabela.grupos.flatMap((g) => g.posicoes).filter((p) => p.bitolaMm === 10).reduce((s, p) => s + p.quantidadeTotal, 0);
    expect(qtd).toBe(Math.max(barrasA.length, barrasB.length));
    t = trechoUnico(store, 'v');
    expect(t.valores).toMatchObject({ compA: 0.6, compB: 0.8 });
  });

  it('rebaixo: mantém o par e grava coerente nas duas lajes com o aviso existente, sem duplicar barra', () => {
    const { store } = duasLajesComViga({ rebaixo: true });
    const t = trechoUnico(store, 'v');
    expect(aplicar(store, [t], { bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.6, dobraM: 0.1 })).toBe(true);
    expect(itemDoApoio(store, 'a', 'v')).toMatchObject({ esquerdaM: 0.7, direitaM: 0.6 });
    expect(itemDoApoio(store, 'b', 'v')).toMatchObject({ esquerdaM: 0.6, direitaM: 0.7 });
    const ga = gerarArmaduraEstrutural(store.project, store.project.elements.a as Slab);
    const gb = gerarArmaduraEstrutural(store.project, store.project.elements.b as Slab);
    expect(ga.avisos.some((x) => x.includes('rebaixo'))).toBe(true);
    const ba = ga.barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    const bb = gb.barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    expect(ba.length).toBeGreaterThan(0);
    expect(bb).toHaveLength(0);
  });

  it('balanço: borda engastada é elegível, edita armaduraBalanco (bitola, espaçamento, entrada e dobra) e desfaz', () => {
    const p = baseProject();
    addBeam(p, 'vb', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
    p.elements.esq = { ...makeSlab({ id: 'esq', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 4), marca: 'L1', apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'vb' }] }), order: p.nextOrder++ } as Slab;
    p.elements.bal = { ...makeSlab({ id: 'bal', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(4, 0, 6, 4), marca: 'BAL', apoiosBorda: [{ borda: 3, tipo: 'eixo', vigaId: 'vb' }], balanco: true }), order: p.nextOrder++ } as Slab;
    const store = new ProjectStore(p);
    editor.load(store.project, 'negativa-balanco.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
    editor.setTool('select');

    expect(vigaElegivelNegativa(store.project, 'vb')).toBe(true);
    const trechos = obterTrechosNegativaApoio(store.project, 'vb');
    const bal = trechos.find((t) => t.tipo === 'balanco')!;
    expect(bal).toBeDefined();
    expect(bal.lados.balanco?.nome).toBe('BAL');
    expect(bal.valores).toMatchObject({ bitolaMm: 8, espacamentoCm: 15, compA: null, compB: 0.5, dobraM: 0.05 });
    const antes = gerarArmaduraEstrutural(store.project, store.project.elements.bal as Slab).barras.length;
    expect(antes).toBeGreaterThan(0);
    expect(aplicar(store, [bal], { bitolaMm: 10, espacamentoCm: 20, compB: 0.65, dobraM: 0.04 })).toBe(true);
    expect((store.project.elements.bal as Slab).armaduraBalanco).toMatchObject({
      bitolaMm: 10, espacamentoCm: 20, dentroPainelM: 0.65, dobraPontaM: 0.04,
      distBitolaMm: 6.3, distEspacamentoCm: 20,
    });
    expect(gerarArmaduraEstrutural(store.project, store.project.elements.bal as Slab).barras.some((b) => b.bitolaMm === 10)).toBe(true);
    store.undo();
    expect((store.project.elements.bal as Slab).armaduraBalanco).toBeUndefined();
  });

  it('6: laje não dividida — clique abre o aviso e "Dividir pelas vigas" (comando existente) leva aos campos', () => {
    const p = baseProject();
    addBeam(p, 'v', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
    p.elements.laje = { ...makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4), marca: 'L1' }), order: p.nextOrder++ } as Slab;
    const store = new ProjectStore(p);
    editor.load(store.project, 'negativa-nao-dividida.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
    editor.setTool('select');
    ativarNegativaApoio();
    expect(lajesNaoDivididasParaViga(store.project, 'v')).toEqual(['laje']);
    editor.pointer('click', { raw: { x: 4, y: 2 }, shift: false, ctrl: false, alt: false });
    expect(useNegativaApoio.getState().beamId).toBe('v');
    expect(useNegativaApoio.getState().naoDivididas).toEqual(['laje']);
    expect(obterTrechosNegativaApoio(store.project, 'v')).toHaveLength(0);
    const ids = lajesNaoDivididasParaViga(store.project, 'v');
    expect(dividirLajesParaNegativa(store, ids, 'Dividir laje pelas vigas')).toBe(true);
    expect(obterTrechosNegativaApoio(store.project, 'v').length).toBeGreaterThan(0);
    expect((store.project.elements.laje as Slab).apoiosBorda).toBeDefined();
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'slab').length).toBeGreaterThan(1);
    store.undo();
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'slab')).toHaveLength(1);
    expect((store.project.elements.laje as Slab).apoiosBorda).toBeUndefined();
    expect(obterTrechosNegativaApoio(store.project, 'v')).toHaveLength(0);
  });

  it('viga com mais de um par de lajes ao longo do comprimento lista os trechos e edita cada um', () => {
    const p = baseProject();
    addBeam(p, 'v', { x: 4, y: -0.5 }, { x: 4, y: 8.5 });
    // Par de baixo: A/B (y 0..4) e par de cima: C/D (y 4..8), todos apoiados na mesma viga.
    const pares: Array<[Id, Vec2[], number, string]> = [
      ['a', rect(0, 0, 4, 4), 1, 'L1'],
      ['b', rect(4, 0, 8, 4), 3, 'L2'],
      ['c', rect(0, 4, 4, 8), 1, 'L3'],
      ['d', rect(4, 4, 8, 8), 3, 'L4'],
    ];
    for (const [id, boundary, borda, marca] of pares) {
      p.elements[id] = { ...makeSlab({ id, typeId: 'ls_mac12', levelId: 'lv_0', boundary, marca, apoiosBorda: [{ borda, tipo: 'eixo', vigaId: 'v' }] }), order: p.nextOrder++ } as Slab;
    }
    const store = new ProjectStore(p);
    const trechos = obterTrechosNegativaApoio(store.project, 'v');
    expect(trechos).toHaveLength(2);
    expect(trechos.map((t) => [t.lados.a?.nome, t.lados.b?.nome])).toEqual([['L1', 'L2'], ['L3', 'L4']]);
    expect(aplicarNegativaApoio(store, [
      { trecho: trechos[0]!, valores: { ...trechos[0]!.valores, bitolaMm: 10, compA: 0.6, compB: 0.6 } },
      { trecho: trechos[1]!, valores: { ...trechos[1]!.valores, bitolaMm: 12, compA: 0.8, compB: 0.9 } },
    ], 'Aplicar negativa')).toBe(true);
    expect(itemDoApoio(store, 'a', 'v')?.bitolaMm).toBe(10);
    expect(itemDoApoio(store, 'c', 'v')).toMatchObject({ bitolaMm: 12, esquerdaM: 0.8, direitaM: 0.9 });
    expect(itemDoApoio(store, 'd', 'v')).toMatchObject({ bitolaMm: 12, esquerdaM: 0.9, direitaM: 0.8 });
  });

  it('"Vários" e desempenho: campos mistos não são gravados sem preenchimento; hover em projeto grande não recalcula nem demora', () => {
    // Cenário grande: malha de 20x20 painéis de 1x1 m com 38 vigas nos eixos dos encontros.
    const p = baseProject();
    for (let i = 1; i < 20; i++) addBeam(p, `vx_${i}`, { x: i, y: 0 }, { x: i, y: 20 });
    for (let j = 1; j < 20; j++) addBeam(p, `hy_${j}`, { x: 0, y: j }, { x: 20, y: j });
    let n = 0;
    for (let i = 0; i < 20; i++) {
      for (let j = 0; j < 20; j++) {
        const id = `p_${i}_${j}`;
        const apoios: Array<{ borda: number; tipo: 'livre' | 'eixo'; vigaId?: string }> = [
          { borda: 0, tipo: 'livre' },
          { borda: 1, tipo: 'livre' },
          { borda: 2, tipo: 'livre' },
          { borda: 3, tipo: 'livre' },
        ];
        if (i > 0) apoios[3] = { borda: 3, tipo: 'eixo', vigaId: `vx_${i}` };
        if (i < 19) apoios[1] = { borda: 1, tipo: 'eixo', vigaId: `vx_${i + 1}` };
        if (j > 0) apoios[0] = { borda: 0, tipo: 'eixo', vigaId: `hy_${j}` };
        if (j < 19) apoios[2] = { borda: 2, tipo: 'eixo', vigaId: `hy_${j + 1}` };
        p.elements[id] = {
          ...makeSlab({ id, typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(i, j, i + 1, j + 1), marca: `L${++n}`, apoiosBorda: apoios }),
          order: p.nextOrder++,
        } as Slab;
      }
    }
    const store = new ProjectStore(p);
    editor.load(store.project, 'negativa-grande.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
    editor.setTool('select');
    ativarNegativaApoio();
    zerarEstatisticasNegativaApoio();
    zerarEstatisticasGeracaoArmadura();
    const t0 = performance.now();
    let ultimo: Id | null = null;
    for (let k = 0; k < 200; k++) {
      const x = 1 + (k % 18);
      const y = 0.5 + ((k * 7) % 19);
      editor.pointer('move', { raw: { x, y }, shift: false, ctrl: false, alt: false });
      ultimo = useUi.getState().hover;
    }
    const ms = performance.now() - t0;
    const est = estatisticasNegativaApoio();
    expect(est.indicesConstruidos).toBeLessThanOrEqual(1);
    expect(estatisticasGeracaoArmadura().geracoes).toBe(0);
    expect(ultimo).not.toBeNull();
    expect(ms).toBeLessThan(400);
    console.log(`[fluidez] negativa apoios 400 painéis/38 vigas: 200 mousemoves ${ms.toFixed(2)} ms, ${est.indicesConstruidos} índice, ${est.consultasViga} consultas, ${estatisticasGeracaoArmadura().geracoes} gerações de armadura`);

    // Escolhe duas vigas com valores diferentes: os campos ficam mistos e o preenchimento geral só grava o campo preenchido.
    const t1 = obterTrechosNegativaApoio(store.project, 'vx_1')[0]!;
    aplicar(store, [t1], { bitolaMm: 12, espacamentoCm: 20, compA: 0.7, compB: 0.7, dobraM: 0.1 });
    const alvos = alvosNegativaApoio(store.project, { beamId: 'vx_1', escopo: 'selecionadas', selecionadas: ['vx_1', 'vx_2'], manterAjustadas: false });
    const trechosAlvo = alvos.trechos.filter((t) => t.vigaId === 'vx_1' || t.vigaId === 'vx_2');
    const bitolas = new Set(trechosAlvo.map((t) => t.valores.bitolaMm));
    expect(bitolas.size).toBe(2); // "Vários" na janela
    // Preenche só bitola=10: espessura e comprimentos continuam os de cada viga.
    const updates = trechosAlvo.map((t) => ({ trecho: t, valores: { ...t.valores, bitolaMm: 10 } }));
    expect(aplicarNegativaApoio(store, updates, 'Aplicar negativa')).toBe(true);
    expect(obterTrechosNegativaApoio(store.project, 'vx_1')[0]!.valores).toMatchObject({ bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.7 });
    expect(obterTrechosNegativaApoio(store.project, 'vx_2')[0]!.valores).toMatchObject({ bitolaMm: 10, espacamentoCm: 15, compA: 0.5, compB: 0.5 });
  });
});

function useI18nReset(): void {
  useI18n.setState({ lang: 'pt' });
  useNegativaApoio.setState({ ativo: false, beamId: null, escopo: 'viga', selecionadas: [], manterAjustadas: true, naoDivididas: [] });
  desativarNegativaApoio(false);
}
