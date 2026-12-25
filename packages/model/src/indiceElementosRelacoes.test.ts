import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, createEmptyProject, makeColumn, makeFooting, makeGuardaCorpo, makePlanta, makeSlab, makeStair, makeTerrain, makeTerrainRegion, makeTrepadeira, makeWall, ProjectStore, type Command, type Component, type Project, type WallType } from './index.ts';

/*
 * Para cada relação do índice de elementos: a relação nasce ou muda num lote e o comando seguinte do mesmo lote depende
 * dela. O lote tem de dar o mesmo projeto que os comandos um a um (índice montado a frio), e desfazer/refazer têm de voltar.
 */

const LV = 'lv_0';
const vazio = (): Project => createEmptyProject();
const tipoParede = Object.keys(vazio().wallTypes)[0]!;
const porta = Object.values(vazio().openingTypes).find((t) => t.kind === 'door')!.id;

const parede = (id: string, x0: number, y0: number, x1: number, y1: number, extra: Record<string, unknown> = {}): Command => ({ type: 'addWall', wall: { ...makeWall({ id, typeId: tipoParede, levelId: LV, a: { x: x0, y: y0 }, b: { x: x1, y: y1 } }), ...extra } }) as Command;
const vao = (id: string, hostId: string): Command => ({ type: 'addOpening', opening: { id, kind: 'door', hostId, typeId: porta, offset: 2, flipFacing: false, flipHand: false, order: 0 } }) as unknown as Command;
const apagar = (...ids: string[]): Command => ({ type: 'deleteElements', ids });
const mover = (...ids: string[]): Command => ({ type: 'transform', ids, transform: { kind: 'translate', d: { x: 1, y: 2 } } });
const espelhar = (...ids: string[]): Command => ({ type: 'transform', ids, transform: { kind: 'mirror', a: { x: 0, y: -1 }, b: { x: 1, y: -1 } } });

const familiaTomada = familiaDaBiblioteca('fam_tomada')!;
const peca = (id: string, hospedeiro?: Component['hospedeiro']): Command => ({
  type: 'addComponent',
  component: { id, kind: 'component', familyId: 'fam_tomada', typeId: familiaTomada.tipos[0]!.id, levelId: LV, x: 2, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', ...(hospedeiro ? { hospedeiro } : {}) } as unknown as Component,
}) as Command;

const cortina = (): Command => {
  const moldura = 'mul_ret_50x100';
  const tipo: WallType = {
    ...vazio().wallTypes[tipoParede]!, id: 'wt_ct', name: 'Cortina', family: 'curtain', layers: [], strips: [], wrapInserts: 'none', wrapEnds: 'none',
    curtain: {
      depth: 0.1,
      u: { mode: 'fixedNumber', count: 2 },
      v: { mode: 'fixedNumber', count: 1 },
      mullions: { interiorVertical: moldura, interiorHorizontal: moldura, borderStart: moldura, borderEnd: moldura, borderBottom: moldura, borderTop: moldura, corner: null, joinPriority: 'vertical' },
      defaultPanelTypeId: 'pnl_vidro_10',
    },
  };
  return { type: 'upsertWallType', wallType: tipo };
};

const escada = (): Command => ({ type: 'addStair', stair: makeStair({ id: 'st', typeId: Object.keys(vazio().stairTypes)[0]!, levelId: LV, topLevelId: null, baseOffset: 0, topOffset: 0, height: 2.8 }) });
const guarda = (): Command => ({ type: 'addGuardaCorpo', guardaCorpo: makeGuardaCorpo({ id: 'gh', levelId: LV, typeId: 'gct_balaustres', hospedeiro: { tipo: 'escada', escadaId: 'st', lados: { esquerdo: { lance: true, patamar: true }, direito: { lance: false, patamar: false } }, posicaoBase: 'degrau' } }) });
const pilar = (): Command => ({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: LV, at: { x: 0, y: 0 }, height: 3 }) });
const sapata = (columnId: string | null): Command => ({ type: 'addFooting', footing: { ...makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: LV, at: { x: 0, y: 0 } }), columnId } }) as Command;
const laje = (): Command => ({ type: 'addSlab', slab: makeSlab({ id: 'sl', typeId: 'ls_mac12', levelId: LV, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] }) });

const CENARIOS: Array<[nome: string, preparo: Command[], lote: Command[]]> = [
  ['vão criado na parede', [parede('w1', 0, 0, 4, 0)], [vao('d1', 'w1'), apagar('w1')]],
  ['vão que troca de parede', [parede('w1', 0, 0, 4, 0), parede('w2', 0, 3, 4, 3), vao('d1', 'w1')], [{ type: 'setOpeningHost', id: 'd1', hostId: 'w2', offset: 2 }, apagar('w2')]],
  ['nível de parede', [parede('w1', 0, 0, 4, 0, { joinEnd: { kind: 'miter', flip: false } }), parede('w2', 4, 0, 4, 3)], [{ type: 'updateElements', ids: ['w2'], patch: { levelId: 'lv_1' } }, { type: 'setWallEnds', id: 'w1', b: { x: 4, y: 0.01 } } as Command]],
  ['altura da parceira de junção', [parede('w1', 0, 0, 4, 0, { joinEnd: { kind: 'miter', flip: false } }), parede('w2', 4, 0, 4, 3)], [{ type: 'updateElements', ids: ['w2'], patch: { levelId: 'lv_1', baseOffset: 20 } }, { type: 'setWallEnds', id: 'w1', b: { x: 4, y: 0.01 } } as Command]],
  ['peça hospedada (nasce)', [parede('w1', 0, 0, 4, 0), { type: 'upsertFamily', family: structuredClone(familiaTomada) }], [peca('t1', { tipo: 'parede', id: 'w1', offset: 2, altura: 0.3, lado: 'esquerda' } as unknown as Component['hospedeiro']), mover('w1')]],
  ['peça hospedada (patch)', [parede('w1', 0, 0, 4, 0), { type: 'upsertFamily', family: structuredClone(familiaTomada) }, peca('t1')], [{ type: 'updateComponent', id: 't1', patch: { hospedeiro: { tipo: 'parede', id: 'w1', offset: 2, altura: 0.3, lado: 'esquerda' } } } as unknown as Command, apagar('w1')]],
  ['cortina embutida', [cortina(), parede('h', 0, 0, 6, 0), parede('ct', 0, 0, 4, 0, { typeId: 'wt_ct', curtain: {} })], [{ type: 'setCurtainHost', wallId: 'ct', host: { wallId: 'h', offset: 3, width: 2, sill: 0.9, height: 1.5 } }, mover('h')]],
  ['guarda-corpo hospedado', [escada()], [guarda(), espelhar('st')]],
  ['sapata de pilar (nasce)', [pilar()], [sapata('c1'), mover('c1')]],
  ['sapata de pilar (patch)', [pilar(), sapata(null)], [{ type: 'updateElements', ids: ['f1'], patch: { columnId: 'c1' } }, mover('c1')]],
  ['região de terreno', [{ type: 'addTerrain', terrain: makeTerrain({ id: 'tn', levelId: LV, borda: [0, 0, 20, 0, 20, 20, 0, 20] }) }], [{ type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'rg', levelId: LV, terrenoId: 'tn', contorno: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 3 }], papel: 'plataforma', cota: 1 }) } as unknown as Command, apagar('tn')]],
  ['trepadeira na parede', [parede('w1', 0, 0, 4, 0)], [{ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 'tr', levelId: LV, hostId: 'w1', especieId: 'hera' }) } as unknown as Command, apagar('w1')]],
  ['planta apoiada', [laje()], [{ type: 'addPlanta', planta: makePlanta({ id: 'pl', levelId: LV, especieId: 'ipe', at: { x: 1, y: 1 }, hospedeiro: 'laje', hospedeiroId: 'sl' }) } as unknown as Command, apagar('sl')]],
];

/** Os ids dos elementos criados pelos próprios comandos são fixos; só a ordem das chaves pode variar. */
const elementos = (s: ProjectStore): unknown => structuredClone(s.project.elements);

describe.each(CENARIOS)('relação dentro de um lote: %s', (_nome, preparo, lote) => {
  const montar = (): ProjectStore => {
    const s = new ProjectStore(vazio());
    for (const c of preparo) s.exec(c);
    return s;
  };

  it('lote dá o mesmo que um a um; desfazer e refazer voltam', () => {
    const frio = montar();
    for (const c of lote) frio.exec(c);
    const s = montar();
    const antes = elementos(s);
    s.exec({ type: 'batch', commands: lote });
    expect(elementos(s)).toEqual(elementos(frio));
    const depois = elementos(s);
    s.undo();
    expect(elementos(s)).toEqual(antes);
    s.redo();
    expect(elementos(s)).toEqual(depois);
  });
});
