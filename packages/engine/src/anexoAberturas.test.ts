/**
 * Regressão do "Anexar topo/base" nas aberturas (exigência do dono): porta e janela, de tipos variados (inclusive em
 * canto, perto do topo e em arco), em parede reta, curva, inclinada, anexada a telhado de 2 e de 4 águas, com a base
 * anexada e atravessando duas águas. O anexo muda o topo (ou a base) da PAREDE; a abertura tem de continuar exatamente
 * como no comportamento da base (parede sem o anexo): posição, vão, recorte, batente/folha, peitoril e geometria.
 *
 * O valor esperado é sempre LITERAL ou o resultado da mesma parede sem o anexo — nunca calculado pelo código testado.
 */
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeRoof,
  makeSlab,
  makeWall,
  openingType,
  ProjectStore,
  type Opening,
  type Project,
  type Roof,
  type Slab,
  type Wall,
} from '@hestia/model';
import { buildOpeningModel, frameOfWall, openingGeometry, resolveLevel } from './index.ts';

type W = Omit<Wall, 'order'>;
type R = Omit<Roof, 'order'>;
type S = Omit<Slab, 'order'>;

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

interface Abertura {
  id: string;
  typeId: string;
  offset: number;
  /** Tipo da abertura, deduzido do catálogo (o comando grava o mesmo). */
}

/** Projeto com as paredes, telhados, lajes e aberturas na ordem dos comandos (como na aplicação). */
function build(walls: W[], roofs: R[] = [], slabs: S[] = [], aberturas: Abertura[] = []): Project {
  const s = new ProjectStore(createEmptyProject());
  for (const r of roofs) s.exec({ type: 'addRoof', roof: r });
  for (const x of slabs) s.exec({ type: 'addSlab', slab: x });
  for (const w of walls) s.exec({ type: 'addWall', wall: w });
  for (const a of aberturas) {
    s.exec({
      type: 'addOpening',
      opening: {
        id: a.id,
        kind: openingType(s.project, { typeId: a.typeId } as Opening).kind,
        typeId: a.typeId,
        hostId: 'w1',
        offset: a.offset,
        flipHand: false,
        flipFacing: false,
        sillOverride: null,
        mark: '',
      },
    });
  }
  return s.project;
}

/**
 * Tudo da abertura que o anexo da parede NÃO pode mudar, no referencial da parede (planta e altura relativa à base):
 * posição e eixo, vão nominal e bruto, peitoril, espessura, faixa `s`, curva/inclinação do vão, e o modelo de batente,
 * folha, vidro, ferragens, alizar e peitoril. O recorte das camadas (`cut`) também entra: o furo é o mesmo.
 */
function snapAbertura(p: Project, id: string): string {
  const o = p.elements[id] as Opening;
  const f = frameOfWall(p, o.hostId)!;
  const g = openingGeometry(p, o, f);
  const model = buildOpeningModel(p, o, g, f);
  const rw = resolveLevel(p, 'lv_0').walls[o.hostId]!;
  return JSON.stringify({
    geometria: g,
    modelo: model,
    recorte: rw.layers.map((l) => l.cut),
  });
}

const zDaParede = (p: Project): { z0: number; height: number } => {
  const rw = resolveLevel(p, 'lv_0').walls.w1!;
  return { z0: rw.baseZ, height: rw.height };
};

/**
 * Cena com a parede e os anexos; `patch` é o anexo que o teste liga. Devolve o projeto da BASE (sem o anexo, com o
 * mesmo telhado/laje) e o do ANEXO. Compara o snap das aberturas e confere que o anexo de fato mudou a parede.
 */
function compara(nome: string, base: Omit<W, 'order'>, patch: Partial<W>, roofs: R[] = [], slabs: S[] = [], aberturas: Abertura[] = []): void {
  const sem = build([base], roofs, slabs, aberturas);
  const com = build([{ ...base, ...patch }], roofs, slabs, aberturas);
  it(`${nome}: o anexo muda a parede`, () => {
    expect(zDaParede(com)).not.toEqual(zDaParede(sem));
  });
  for (const a of aberturas) {
    it(`${nome}: ${a.typeId} em ${a.offset} m fica igual ao comportamento da base`, () => {
      expect(snapAbertura(com, a.id)).toBe(snapAbertura(sem, a.id));
    });
  }
}

// Parede reta de 4 m: a porta no canto esquerdo, a janela perto do topo e uma porta em arco no meio.
const RETA = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 });

/** Telhado de 8 x 10 m (beiral em 3 m, 30 %) que cobre a parede de (0,0)–(4,0); `shape` muda a forma. */
const telhado = (shape: 'gable' | 'hip', dir: { x: number; y: number }): R =>
  makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 7, 9), shape, slopePercent: 30, dir, heightOffset: 3 });

describe('parede reta: abertura no canto, perto do topo e em arco (valores literais)', () => {
  const p = build([RETA], [], [], [
    { id: 'p1', typeId: 'ot_p80', offset: 0.45 },
    { id: 'j1', typeId: 'ot_j120', offset: 2.5 },
    { id: 'pa', typeId: 'ot_parcop_90x210', offset: 2 },
  ]);
  const g = (id: string) => openingGeometry(p, p.elements[id] as Opening, frameOfWall(p, 'w1')!);

  it('porta no canto: centro em 0,45 m, vão de 0,80 x 2,10, batente no pé', () => {
    const x = g('p1');
    expect(x.center.x).toBeCloseTo(0.45, 9);
    expect(x.center.y).toBeCloseTo(0, 9);
    expect(x.width).toBeCloseTo(0.8, 9);
    expect(x.height).toBeCloseTo(2.1, 9);
    expect(x.sill).toBeCloseTo(0, 9);
    expect(x.center.x - x.width / 2).toBeCloseTo(0.05, 9);
    expect(x.center.x + x.width / 2).toBeCloseTo(0.85, 9);
    expect(x.leaves).toBe(1);
  });

  it('janela perto do topo: peitoril 1,10 m e vão de 1,20 x 1,20', () => {
    const x = g('j1');
    expect(x.center.x).toBeCloseTo(2.5, 9);
    expect(x.width).toBeCloseTo(1.2, 9);
    expect(x.height).toBeCloseTo(1.2, 9);
    expect(x.sill).toBeCloseTo(1.1, 9);
    expect(x.center.x - x.width / 2).toBeCloseTo(1.9, 9);
    expect(x.center.x + x.width / 2).toBeCloseTo(3.1, 9);
  });

  it('porta em arco: forma redonda de 0,90 x 2,10 no vão e folha montada', () => {
    const x = g('pa');
    expect(x.forma?.kind).toBe('round');
    expect(x.forma?.width).toBeCloseTo(0.9, 9);
    expect(x.forma?.height).toBeCloseTo(2.1, 9);
    const model = buildOpeningModel(p, p.elements.pa as Opening, x, frameOfWall(p, 'w1')!);
    expect(model.kind).toBe('door');
    expect(model.parts.some((q) => q.role === 'leaf')).toBe(true);
  });
});

describe('parede curva: as aberturas não mudam com o anexo ao telhado', () => {
  // Raio 5 m (corda 6 m, flecha 1 m): a janela em 2,6 m e a porta em 3 m.
  const curva = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, sag: 1, height: 3 });
  const aberturas: Abertura[] = [
    { id: 'p1', typeId: 'ot_p80', offset: 3 },
    { id: 'j1', typeId: 'ot_j120', offset: 2.6 },
  ];
  // Telhado de duas águas com o eixo do arco inteiro coberto (parede curva segue o telhado só coberta).
  compara('curva, 2 águas', curva, { attachTopToRoof: true }, [telhado('gable', { x: 0, y: 1 })], [], aberturas);

  it('a porta da parede curva tem o mesmo eixo do arco no vão', () => {
    const p = build([curva], [], [], aberturas);
    const g = openingGeometry(p, p.elements.p1 as Opening, frameOfWall(p, 'w1')!);
    expect(g.center.x).toBeCloseTo(2.782563, 6);
    expect(g.center.y).toBeCloseTo(0.99527, 5);
    expect(g.curve).toBeDefined();
    expect(g.offset).toBeCloseTo(3, 9);
    expect(g.roughWidth).toBeCloseTo(0.8, 9);
  });
});

describe('parede inclinada: a abertura não muda com o anexo ao telhado', () => {
  const inclinada = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 4, tilt: 10 });
  compara('inclinada, 2 águas', inclinada, { attachTopToRoof: true }, [telhado('gable', { x: 0, y: 1 })], [], [
    { id: 'p1', typeId: 'ot_p80', offset: 1 },
    { id: 'j1', typeId: 'ot_j120', offset: 4 },
  ]);
});

describe('parede anexada ao telhado de 2 e de 4 águas: aberturas iguais à base', () => {
  const aberturas: Abertura[] = [
    { id: 'p1', typeId: 'ot_p80', offset: 1 },
    { id: 'j1', typeId: 'ot_j120', offset: 4.8 },
    { id: 'pa', typeId: 'ot_parcop_90x210', offset: 2.2 },
  ];
  const base = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3 });
  compara('2 águas com oitão (cumeeira em x = 3)', base, { attachTopToRoof: true }, [telhado('gable', { x: 0, y: 1 })], [], aberturas);
  compara('4 águas', base, { attachTopToRoof: true }, [telhado('hip', { x: 0, y: 1 })], [], aberturas);
});

describe('parede atravessando duas águas: aberturas iguais à base', () => {
  // Cumeeira em y = 4 (dir x): a parede de (3,-1) a (3,9) sobe uma água e desce a outra.
  const atravessa = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 3, y: 0 }, b: { x: 3, y: 8 }, height: 6 });
  compara('2 águas atravessadas', atravessa, { attachTopToRoof: true }, [telhado('gable', { x: 1, y: 0 })], [], [
    { id: 'p1', typeId: 'ot_p80', offset: 2 },
    { id: 'j1', typeId: 'ot_j120', offset: 6 },
  ]);
});

describe('parede com a base anexada ao piso/laje: aberturas iguais à base', () => {
  const laje = makeSlab({ id: 'sl1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(-1, -1, 7, 1), heightOffset: 0.1 });
  const parede = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3 });
  const aberturas: Abertura[] = [
    { id: 'p1', typeId: 'ot_p80', offset: 1 },
    { id: 'j1', typeId: 'ot_j120', offset: 4 },
  ];
  compara('base na laje', parede, { attachBottomToFloor: true }, [], [laje], aberturas);

  it('a base anexada sobe a parede (0,10 m) sem tocar na abertura', () => {
    const p = build([{ ...parede, attachBottomToFloor: true }], [], [laje], aberturas);
    expect(zDaParede(p).z0).toBeCloseTo(0.1, 9);
    expect(openingGeometry(p, p.elements.p1 as Opening, frameOfWall(p, 'w1')!).sill).toBeCloseTo(0, 9);
  });
});
