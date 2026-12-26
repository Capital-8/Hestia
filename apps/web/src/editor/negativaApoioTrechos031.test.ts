import { beforeEach, describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  barrasDoElemento,
  createEmptyProject,
  estatisticasCacheArmadura,
  gerarArmaduraEstrutural,
  limparEstatisticasCacheArmadura,
  makeBeam,
  makeLevel,
  makeSlab,
  tabelaFerrosDoProjeto,
  type Beam,
  type Id,
  type Project,
  type Slab,
} from '@hestia/model';
import {
  coletarArmadurasDoProjeto,
  coletarBarrasEstruturais,
  estatisticasGeracaoArmadura,
  projetarArmaduras,
  zerarEstatisticasGeracaoArmadura,
} from '@hestia/render';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import { useI18n } from './i18n.ts';
import {
  alvosNegativaApoio,
  aplicarNegativaApoio,
  ativarNegativaApoio,
  estatisticasNegativaApoio,
  obterTrechosNegativaApoio,
  removerNegativaApoio,
  useNegativaApoio,
  vigaElegivelNegativa,
  zerarEstatisticasNegativaApoio,
  type TrechoNegativaApoio,
  type ValoresNegativaApoio,
} from './negativaApoio.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function baseProject(): Project {
  const p = createEmptyProject('negativa trechos 031');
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
    ...makeBeam({ id, typeId: 'bt_conc_15x40', levelId: 'lv_0', a, b, marca: id, ...extra }),
    order: p.nextOrder++,
  } as Beam;
}

function addSlab(p: Project, id: Id, marca: string, boundary: Vec2[], borda: number, vigaId: Id): void {
  p.elements[id] = {
    ...makeSlab({
      id,
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary,
      marca,
      apoiosBorda: [{ borda, tipo: 'eixo', vigaId }],
    }),
    order: p.nextOrder++,
  } as Slab;
}

/**
 * V15 (V-S06) atravessando três trechos: LJ9/LJ12, LJ10/LJ12 e LJ10/LJ13.
 * LJ10 e LJ12 participam de dois trechos cada (mesma borda/viga em segmentos diferentes).
 */
function cenarioV15(): { store: ProjectStore } {
  const p = baseProject();
  addBeam(p, 'V-S06', { x: 4, y: 0 }, { x: 4, y: 12 });
  addSlab(p, 'lj9', 'LJ9', rect(0, 0, 4, 4), 1, 'V-S06');
  addSlab(p, 'lj10', 'LJ10', rect(0, 4, 4, 12), 1, 'V-S06');
  addSlab(p, 'lj12', 'LJ12', rect(4, 0, 8, 8), 3, 'V-S06');
  addSlab(p, 'lj13', 'LJ13', rect(4, 8, 8, 12), 3, 'V-S06');
  const store = new ProjectStore(p);
  editor.load(store.project, 'negativa-trechos-031.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null, dialog: null, dialogArg: null });
  editor.setTool('select');
  return { store: editor.store };
}

const trechoDoPar = (store: ProjectStore, slabA: Id, slabB: Id): TrechoNegativaApoio => {
  const t = obterTrechosNegativaApoio(store.project, 'V-S06').find(
    (x) => (x.lados.a?.slabId === slabA && x.lados.b?.slabId === slabB) || (x.lados.a?.slabId === slabB && x.lados.b?.slabId === slabA),
  );
  if (!t) throw new Error(`trecho ${slabA}/${slabB} não encontrado`);
  return t;
};

const aplicar = (store: ProjectStore, trechos: TrechoNegativaApoio[], valores: Partial<ValoresNegativaApoio>): boolean =>
  aplicarNegativaApoio(store, trechos.map((t) => ({ trecho: t, valores: { ...t.valores, ...valores } })), 'Aplicar negativa');

const sup = <T extends { face?: string; bitolaMm: number }>(bars: readonly T[], bitola: number): T[] =>
  bars.filter((b) => b.face === 'superior' && b.bitolaMm === bitola);

const slabDe = (store: ProjectStore, id: Id): Slab => store.project.elements[id] as Slab;

describe('armadura negativa por trecho (vizinhoId): V15 com várias lajes na mesma viga', () => {
  beforeEach(() => {
    useI18n.setState({ lang: 'pt' });
    useNegativaApoio.setState({ ativo: false, beamId: null, escopo: 'viga', selecionadas: [], manterAjustadas: true, naoDivididas: [] });
  });

  it('V15: 8/10/8 com comprimentos diferentes grava por trecho e gera barras únicas em 3D, planta, corte e tabela', () => {
    const { store } = cenarioV15();
    ativarNegativaApoio();
    expect(vigaElegivelNegativa(store.project, 'V-S06')).toBe(true);
    const trechos = obterTrechosNegativaApoio(store.project, 'V-S06');
    expect(trechos).toHaveLength(3);
    expect(trechos.map((t) => [t.lados.a?.slabId, t.lados.b?.slabId])).toEqual([
      ['lj9', 'lj12'],
      ['lj10', 'lj12'],
      ['lj10', 'lj13'],
    ]);
    for (const t of trechos) {
      expect(t.valores).toMatchObject({ bitolaMm: 8, espacamentoCm: 15, compA: 0.5, compB: 0.5, dobraM: 0.1 });
    }

    // Muda só o trecho 2 (LJ10 | LJ12) para 10 mm e comprimentos/dobra próprios.
    const t2 = trechoDoPar(store, 'lj10', 'lj12');
    expect(aplicar(store, [t2], { bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12 })).toBe(true);
    expect(trechoDoPar(store, 'lj9', 'lj12').valores).toMatchObject({
      bitolaMm: 8, espacamentoCm: 15, compA: 0.5, compB: 0.5, dobraM: 0.1,
    });
    expect(trechoDoPar(store, 'lj10', 'lj12').valores).toMatchObject({
      bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12,
    });
    expect(trechoDoPar(store, 'lj10', 'lj13').valores).toMatchObject({
      bitolaMm: 8, espacamentoCm: 15, compA: 0.5, compB: 0.5, dobraM: 0.1,
    });

    // Modelo guarda o item do par com vizinhoId nas duas lajes do trecho, sem tocar nas demais lajes.
    const parLj10 = slabDe(store, 'lj10').armadurasApoio?.find((x) => x.vizinhoId === 'lj12');
    expect(parLj10).toMatchObject({
      vigaId: 'V-S06', vizinhoId: 'lj12', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.7, direitaM: 0.4, pernaM: 0.12,
    });
    const parLj12 = slabDe(store, 'lj12').armadurasApoio?.find((x) => x.vizinhoId === 'lj10');
    expect(parLj12).toMatchObject({
      vigaId: 'V-S06', vizinhoId: 'lj10', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.4, direitaM: 0.7, pernaM: 0.12,
    });
    expect(slabDe(store, 'lj10').armadurasApoio?.find((x) => x.vizinhoId === undefined)).toMatchObject({ bitolaMm: 8 });
    expect(slabDe(store, 'lj12').armadurasApoio?.find((x) => x.vizinhoId === undefined)).toMatchObject({ bitolaMm: 8 });
    expect(slabDe(store, 'lj9').armadurasApoio).toBeUndefined();
    expect(slabDe(store, 'lj13').armadurasApoio).toBeUndefined();

    // Barras do modelo: um único dono por trecho, segmento 2 só em 10 mm e com o comprimento próprio.
    const bLj10 = barrasDoElemento(store.project, 'lj10');
    const bLj12 = barrasDoElemento(store.project, 'lj12');
    const bLj9 = barrasDoElemento(store.project, 'lj9');
    const bLj13 = barrasDoElemento(store.project, 'lj13');
    const dezLj10 = sup(bLj10, 10);
    const dezLj12 = sup(bLj12, 10);
    expect(dezLj10).toHaveLength(20);
    expect(dezLj12).toHaveLength(0); // dono único: LJ10
    for (const b of dezLj10) {
      expect(b.comprimentoM).toBeCloseTo(1.1, 9);
      for (const q of b.pontos) expect(q[1]).toBeGreaterThanOrEqual(4 - 1e-6);
      for (const q of b.pontos) expect(q[1]).toBeLessThan(8 - 1e-6);
    }
    // Segmento 3 (LJ10 | LJ13) continua 8 mm; segmento 1 (LJ9 | LJ12) continua 8 mm no dono LJ12.
    const oitoLj10 = sup(bLj10, 8);
    const oitoLj12 = sup(bLj12, 8);
    expect(oitoLj10).toHaveLength(28);
    expect(oitoLj12).toHaveLength(28);
    for (const b of oitoLj10) {
      expect(b.comprimentoM).toBeCloseTo(1.0, 9);
      for (const q of b.pontos) expect(q[1]).toBeGreaterThanOrEqual(8 - 1e-6);
    }
    for (const b of oitoLj12) {
      expect(b.comprimentoM).toBeCloseTo(1.0, 9);
      for (const q of b.pontos) expect(q[1]).toBeLessThanOrEqual(4 + 1e-6);
    }
    expect(sup(bLj9, 8)).toHaveLength(0);
    expect(sup(bLj13, 8)).toHaveLength(0);

    // 3D, coleta 2D/planta e corte usam a mesma geração (mesma contagem de 10 mm).
    const tresD = sup(coletarArmadurasDoProjeto(store.project).barras, 10);
    const coleta = sup(coletarBarrasEstruturais(store.project, { levelIds: ['lv_0'] }).barras.map((b) => b.barra), 10);
    expect(tresD).toHaveLength(20);
    expect(coleta).toHaveLength(20);
    const projPlanta = projetarArmaduras(store.project, {
      origem: [0, 0, 0], direcao: [1, 0, 0], normal: [0, 1, 0],
      janela: { uMin: -10, uMax: 20, vMin: -10, vMax: 10 }, modo: 'elevacao', profundidadeMax: 20,
    });
    expect(new Set(projPlanta.primitivas.filter((p) => p.face === 'superior' && p.bitolaMm === 10).map((p) => p.barraId)).size).toBe(20);
    const corte = projetarArmaduras(store.project, {
      origem: [3.5, 0, 0], direcao: [0, 1, 0], normal: [1, 0, 0],
      janela: { uMin: -10, uMax: 20, vMin: -10, vMax: 10 }, modo: 'corte', profundidadeMax: 20,
    });
    const corte10 = corte.primitivas.filter((p) => p.face === 'superior' && p.bitolaMm === 10);
    expect(corte10.length).toBeGreaterThan(0);
    expect(new Set(corte10.map((p) => p.barraId)).size).toBe(20);
    expect(corte10.every((p) => p.bitolaMm === 10)).toBe(true);
    const tabela = tabelaFerrosDoProjeto(store.project);
    const pos10 = tabela.grupos.flatMap((g) => g.posicoes).filter((p) => p.bitolaMm === 10);
    expect(pos10.reduce((s, p) => s + p.quantidadeTotal, 0)).toBe(20);
    expect(pos10.filter((p) => Math.abs(p.comprimentoUnitarioM - 1.1) < 1e-9).reduce((s, p) => s + p.quantidadeTotal, 0)).toBe(20);

    // Desfazer único restaura o estado anterior dos três trechos e do modelo.
    store.undo();
    expect(slabDe(store, 'lj10').armadurasApoio).toBeUndefined();
    expect(slabDe(store, 'lj12').armadurasApoio).toBeUndefined();
    for (const t of obterTrechosNegativaApoio(store.project, 'V-S06')) {
      expect(t.valores).toMatchObject({ bitolaMm: 8, espacamentoCm: 15, compA: 0.5, compB: 0.5, dobraM: 0.1 });
    }
    store.redo();
    expect(trechoDoPar(store, 'lj10', 'lj12').valores).toMatchObject({ bitolaMm: 10, compA: 0.7, compB: 0.4 });
    expect(trechoDoPar(store, 'lj9', 'lj12').valores.bitolaMm).toBe(8);
    expect(trechoDoPar(store, 'lj10', 'lj13').valores.bitolaMm).toBe(8);
  });

  it('mudar outro trecho não toca no trecho já ajustado; todo o pavimento aplica valores diferentes por trecho num desfazer', () => {
    const { store } = cenarioV15();
    ativarNegativaApoio();
    expect(aplicar(store, [trechoDoPar(store, 'lj10', 'lj12')], { bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12 })).toBe(true);
    expect(aplicar(store, [trechoDoPar(store, 'lj9', 'lj12')], { bitolaMm: 12, espacamentoCm: 25, compA: 0.9, compB: 0.6, dobraM: 0.08 })).toBe(true);
    expect(trechoDoPar(store, 'lj10', 'lj12').valores).toMatchObject({
      bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12,
    });
    expect(trechoDoPar(store, 'lj10', 'lj13').valores.bitolaMm).toBe(8);

    // "Todo o pavimento" com valores diferentes por trecho, num único desfazer.
    const alvos = alvosNegativaApoio(store.project, { beamId: 'V-S06', escopo: 'pavimento', selecionadas: [], manterAjustadas: false });
    expect(alvos.trechos).toHaveLength(3);
    const updates = alvos.trechos.map((t) => {
      const par = `${t.lados.a?.slabId}/${t.lados.b?.slabId}`;
      const valores: ValoresNegativaApoio =
        par === 'lj9/lj12'
          ? { ...t.valores, bitolaMm: 10, espacamentoCm: 18, compA: 0.65, compB: 0.55, dobraM: 0.11 }
          : par === 'lj10/lj12'
            ? { ...t.valores, bitolaMm: 12.5, espacamentoCm: 22, compA: 0.8, compB: 0.45, dobraM: 0.13 }
            : { ...t.valores, bitolaMm: 16, espacamentoCm: 30, compA: 0.75, compB: 0.5, dobraM: 0.15 };
      return { trecho: t, valores };
    });
    expect(aplicarNegativaApoio(store, updates, 'Aplicar negativa')).toBe(true);
    expect(trechoDoPar(store, 'lj9', 'lj12').valores).toMatchObject({ bitolaMm: 10, espacamentoCm: 18, compA: 0.65, compB: 0.55, dobraM: 0.11 });
    expect(trechoDoPar(store, 'lj10', 'lj12').valores).toMatchObject({ bitolaMm: 12.5, espacamentoCm: 22, compA: 0.8, compB: 0.45, dobraM: 0.13 });
    expect(trechoDoPar(store, 'lj10', 'lj13').valores).toMatchObject({ bitolaMm: 16, espacamentoCm: 30, compA: 0.75, compB: 0.5, dobraM: 0.15 });
    for (const bitola of [10, 12.5, 16]) {
      const total = ['lj9', 'lj10', 'lj12', 'lj13']
        .map((id) => sup(barrasDoElemento(store.project, id), bitola).length)
        .reduce((s, x) => s + x, 0);
      expect(total, `bitola ${bitola}`).toBeGreaterThan(0);
    }
    store.undo();
    expect(trechoDoPar(store, 'lj9', 'lj12').valores).toMatchObject({ bitolaMm: 12, espacamentoCm: 25, compA: 0.9, compB: 0.6, dobraM: 0.08 });
    expect(trechoDoPar(store, 'lj10', 'lj12').valores).toMatchObject({ bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12 });
    expect(trechoDoPar(store, 'lj10', 'lj13').valores.bitolaMm).toBe(8);

    // Remover continua tirando a armadura do apoio da viga (geral e por trecho) nas duas lajes, num desfazer.
    expect(removerNegativaApoio(store, obterTrechosNegativaApoio(store.project, 'V-S06'), 'Remover negativa')).toBe(true);
    expect(slabDe(store, 'lj10').armadurasApoio).toEqual([]);
    expect(slabDe(store, 'lj12').armadurasApoio).toEqual([]);
    expect(sup(barrasDoElemento(store.project, 'lj10'), 10)).toHaveLength(0);
    store.undo();
    expect(trechoDoPar(store, 'lj10', 'lj12').valores.bitolaMm).toBe(10);
  });

  it('laje vizinha apagada: vizinhoId órfão é ignorado sem erro e o restante continua coerente', () => {
    const { store } = cenarioV15();
    ativarNegativaApoio();
    expect(aplicar(store, [trechoDoPar(store, 'lj10', 'lj12')], { bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12 })).toBe(true);
    store.exec({ type: 'deleteElements', ids: ['lj12'] });
    expect(() => obterTrechosNegativaApoio(store.project, 'V-S06')).not.toThrow();
    const restantes = obterTrechosNegativaApoio(store.project, 'V-S06');
    expect(restantes).toHaveLength(1);
    expect([restantes[0]!.lados.a?.slabId, restantes[0]!.lados.b?.slabId]).toEqual(['lj10', 'lj13']);
    expect(restantes[0]!.valores).toMatchObject({ bitolaMm: 8, espacamentoCm: 15, compA: 0.5, compB: 0.5 });
    // O item do par apagado continua no modelo (campo opcional), mas é ignorado na geração; o apoio volta ao ponto de partida.
    expect(slabDe(store, 'lj10').armadurasApoio?.some((x) => x.vizinhoId === 'lj12')).toBe(true);
    expect(() => barrasDoElemento(store.project, 'lj10')).not.toThrow();
    expect(sup(barrasDoElemento(store.project, 'lj10'), 10)).toHaveLength(0);
    expect(sup(barrasDoElemento(store.project, 'lj10'), 8).length).toBeGreaterThan(0);
    store.undo();
    expect(trechoDoPar(store, 'lj10', 'lj12').valores.bitolaMm).toBe(10);
  });

  it('cache por elemento: consulta sem mudança reaproveita e mudar o item do trecho invalida o elemento afetado', () => {
    const { store } = cenarioV15();
    ativarNegativaApoio();
    expect(aplicar(store, [trechoDoPar(store, 'lj10', 'lj12')], { bitolaMm: 10, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12 })).toBe(true);
    // Aquece o cache de todas as lajes.
    for (const id of ['lj9', 'lj10', 'lj12', 'lj13']) gerarArmaduraEstrutural(store.project, slabDe(store, id));
    limparEstatisticasCacheArmadura();
    for (const id of ['lj9', 'lj10', 'lj12', 'lj13']) gerarArmaduraEstrutural(store.project, slabDe(store, id));
    expect(estatisticasCacheArmadura()).toEqual({ calculos: 0, acertos: 4 });
    expect(sup(barrasDoElemento(store.project, 'lj10'), 10)).toHaveLength(20);
    // Só o item do trecho mudou: o resultado de LJ10 acompanha; as lajes não vizinhas ficam iguais.
    const antesLj9 = barrasDoElemento(store.project, 'lj9');
    const antesLj13 = barrasDoElemento(store.project, 'lj13');
    expect(aplicar(store, [trechoDoPar(store, 'lj10', 'lj12')], { bitolaMm: 12.5, espacamentoCm: 20, compA: 0.7, compB: 0.4, dobraM: 0.12 })).toBe(true);
    limparEstatisticasCacheArmadura();
    const depois = gerarArmaduraEstrutural(store.project, slabDe(store, 'lj10'));
    expect(estatisticasCacheArmadura().calculos).toBe(1);
    expect(sup(depois.barras, 12.5)).toHaveLength(20);
    expect(sup(depois.barras, 10)).toHaveLength(0);
    expect(barrasDoElemento(store.project, 'lj9')).toEqual(antesLj9);
    expect(barrasDoElemento(store.project, 'lj13')).toEqual(antesLj13);
    store.undo();
    expect(sup(barrasDoElemento(store.project, 'lj10'), 10)).toHaveLength(20);
  });

  it('seleção e hover em projeto grande com trechos por par: índice único, sem regenerar armadura e dentro do teto de tempo', () => {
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
    editor.load(store.project, 'negativa-trechos-grande.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null, dialog: null, dialogArg: null });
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
    expect(est.consultasViga).toBe(200);
    expect(estatisticasGeracaoArmadura().geracoes).toBe(0);
    expect(ultimo).not.toBeNull();
    expect(ms).toBeLessThan(800);
    // Clique seleciona sem refazer o índice nem recalcular armadura.
    editor.pointer('click', { raw: { x: 9, y: 2 }, shift: false, ctrl: false, alt: false });
    expect(useNegativaApoio.getState().beamId).not.toBeNull();
    expect(estatisticasNegativaApoio().indicesConstruidos).toBe(1);
    expect(estatisticasGeracaoArmadura().geracoes).toBe(0);
  });
});
