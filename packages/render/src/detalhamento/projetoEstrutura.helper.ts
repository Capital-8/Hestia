/** Projeto de teste dos detalhamentos de pilar, sapata, bloco, estaca e laje: gerado por código, com armaduras típicas. */
import {
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makeLevel,
  makePile,
  makeSlab,
  ProjectStore,
  type ArmaduraDef,
  type ColumnType,
  type Element,
  type Project,
} from '@hestia/model';

const ESTRIBO = (cm: number, bitola = 5, extra: Partial<ArmaduraDef> = {}): ArmaduraDef => ({ papel: 'estribo', bitolaMm: bitola, espacamentoCm: cm, ...extra });

export interface PilarTeste {
  id: string;
  marca: string;
  tipo: Partial<ColumnType> & { id: string };
  regras: ArmaduraDef[];
  altura: number;
  topoNoNivel?: boolean;
}

export const PILARES_TESTE: PilarTeste[] = [
  { id: 'p1', marca: 'P1', tipo: { id: 'ct_t1', name: 'P 20x40', width: 0.2, depth: 0.4, shape: 'rect' }, altura: 3, regras: [{ papel: 'longitudinal', face: 'cantos', bitolaMm: 10, quantidade: 4 }, ESTRIBO(12)] },
  { id: 'p2', marca: 'P2', tipo: { id: 'ct_t2', name: 'P 30x30', width: 0.3, depth: 0.3, shape: 'rect' }, altura: 3, topoNoNivel: true, regras: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 8 }, ESTRIBO(15, 6.3, { zonas: [{ de: 0, ate: 0.6, espacamentoCm: 10 }, { de: 2.4, ate: 3, espacamentoCm: 10 }] })] },
  { id: 'p3', marca: 'P3', tipo: { id: 'ct_t3', name: 'P redondo 40', width: 0.4, depth: 0.4, shape: 'round' }, altura: 3.5, regras: [{ papel: 'longitudinal', face: 'cantos', bitolaMm: 12.5, quantidade: 6 }, ESTRIBO(15, 6.3)] },
];

export interface ProjetoEstrutura {
  project: Project;
  pilares: string[];
  sapatas: string[];
  blocos: string[];
  estacas: string[];
  lajes: string[];
}

/** Projeto com pilares, sapatas sob eles, blocos sobre estacas, estacas isoladas e lajes, todos com armadura. */
export function projetoEstrutural(): ProjetoEstrutura {
  const p = createEmptyProject('Detalhamento estrutural de teste');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: '1o Pavimento', elevation: 3 })];
  const el: Record<string, Element> = {};
  let ordem = 1;
  const add = (e: object): void => {
    const x = e as { id: string };
    el[x.id] = { ...(e as Element), order: ordem++ } as Element;
  };
  PILARES_TESTE.forEach((t, i) => {
    p.columnTypes![t.tipo.id] = { ...p.columnTypes!['ct_conc_20x40']!, ...t.tipo, armadura: t.regras } as ColumnType;
    add(makeColumn({ id: t.id, typeId: t.tipo.id, levelId: 'lv_0', at: { x: i * 6, y: 0 }, height: t.altura, marca: t.marca, ...(t.topoNoNivel ? { topLevelId: 'lv_1', topOffset: 0 } : {}) } as never));
  });
  const arranque: ArmaduraDef = { papel: 'arranque', bitolaMm: 10, quantidade: 4, arranqueIgualPilar: true };
  p.footingTypes!['ft_s1'] = {
    ...p.footingTypes!['ft_iso_150x150']!,
    id: 'ft_s1',
    width: 1.5,
    length: 1.2,
    thickness: 0.5,
    armadura: [
      { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, gancho: 90 },
      { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 12, gancho: 90 },
      arranque,
    ],
  } as never;
  p.footingTypes!['ft_s2'] = { ...(p.footingTypes!['ft_s1'] as object), id: 'ft_s2', shape: 'piramidal', width: 1.6, length: 1.6, thickness: 0.7, topWidth: 0.5, topLength: 0.5, baseHeight: 0.25 } as never;
  PILARES_TESTE.forEach((t, i) => add(makeFooting({ id: `s_${t.id}`, typeId: i === 2 ? 'ft_s2' : 'ft_s1', levelId: 'lv_0', at: { x: i * 6, y: 0 }, columnId: t.id, marca: `S${i + 1}`, heightOffset: -0.5 } as never)));
  p.pileTypes = { ...(p.pileTypes ?? {}), pt_e1: { id: 'pt_e1', name: 'Estaca 30', code: 'E', description: '', radiusM: 0.15, materialId: 'mat_concreto', secaoArmadura: 'circular', armadura: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6 }, ESTRIBO(20)] } } as never;
  p.footingTypes!['ft_b2'] = {
    ...p.footingTypes!['ft_bloco_80x80']!,
    id: 'ft_b2',
    width: 1.1,
    length: 0.6,
    thickness: 0.7,
    piles: [
      { pileTypeId: 'pt_e1', x: -0.25, y: 0, penetracaoM: 0.1, trechoAbaixoM: 3 },
      { pileTypeId: 'pt_e1', x: 0.25, y: 0, penetracaoM: 0.1, trechoAbaixoM: 3 },
    ],
    armadura: [
      { papel: 'estribo', bitolaMm: 8, quantidade: 2, gancho: 135 },
      { papel: 'estriboVertical', direcao: 'x', bitolaMm: 8, quantidade: 2, gancho: 135 },
      { papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 2, gancho: 135 },
    ],
  } as never;
  add(makeFooting({ id: 'b1', typeId: 'ft_b2', levelId: 'lv_0', at: { x: 0, y: 8 }, marca: 'B1', heightOffset: -0.5 } as never));
  add(makeFooting({ id: 'b2', typeId: 'ft_b2', levelId: 'lv_0', at: { x: 6, y: 8 }, marca: 'B2', heightOffset: -0.5, rotation: Math.PI / 6 } as never));
  add(makePile({ id: 'e1', typeId: 'pt_e1', levelId: 'lv_0', at: { x: 0, y: 14 }, marca: 'E1', length: 4, topOffset: -0.5 } as never));
  add(makePile({ id: 'e2', typeId: 'pt_e1', levelId: 'lv_0', at: { x: 3, y: 14 }, marca: 'E2', length: 6, topOffset: -0.5 } as never));
  Object.values(p.slabTypes).forEach((t) => ((t as { estrutural?: boolean }).estrutural = true));
  p.slabTypes['ls_mac12'] = { ...p.slabTypes['ls_mac12']!, armadura: [
    { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15, gancho: 90 },
    { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 20, gancho: 90 },
    { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 15 },
    { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 6.3, espacamentoCm: 20 },
  ] } as never;
  add(makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 20 }, { x: 4, y: 20 }, { x: 4, y: 24 }, { x: 0, y: 24 }], marca: 'L1' } as never));
  p.elements = el;
  const project = new ProjectStore(p).project;
  // Apoio da laje L1: uma viga sobre a borda x = 4 e uma laje vizinha do outro lado, para o detalhe de continuidade.
  add(makeBeam({ id: 'vl1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 4, y: 20 }, b: { x: 4, y: 24 }, marca: 'V1', estrutural: true } as never));
  add(makeSlab({ id: 'l2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 4, y: 20 }, { x: 8, y: 20 }, { x: 8, y: 24 }, { x: 4, y: 24 }], marca: 'L2' } as never));
  return { project, pilares: PILARES_TESTE.map((t) => t.id), sapatas: PILARES_TESTE.map((t) => `s_${t.id}`), blocos: ['b1', 'b2'], estacas: ['e1', 'e2'], lajes: ['l1'] };
}
