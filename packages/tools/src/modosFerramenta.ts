import type { ToolId } from './registry.ts';

/*
 * CONTRATO DE MODOS por ferramenta (0.2.9): em quais vistas cada ferramenta funciona. Substitui a combinação implícita
 * `pick3d && preview3d` e a lista `SECTION_TOOLS` do controlador. Uma ferramenta nova no registro TEM de entrar aqui
 * (o tipo `Record<ToolId, ...>` falha a compilação se faltar).
 *
 *  planta : funciona na planta.
 *  tresD  : 'sim'        recebe movimento/clique/prévia no 3D (declara `pick3d`);
 *           'abrePlanta' a faixa abre o esboço em planta (o perímetro leva a vista para lá);
 *           'comoSelecao' o 3D ainda não a implementa e o clique continua selecionando (ferramentas de modificação e anotação;
 *                         não muda de comportamento até a onda de ferramentas);
 *           'nao'        ferramenta de desenho que AINDA não existe no 3D: o clique mostra aviso claro (nunca seleciona em silêncio).
 *  corte  : funciona no corte e na elevação.
 */
export type SuporteTresD = 'sim' | 'abrePlanta' | 'comoSelecao' | 'nao';

export interface ModosDaFerramenta {
  planta: boolean;
  tresD: SuporteTresD;
  corte: boolean;
}

export type VistaDaFerramenta = 'planta' | 'tresD' | 'corte';

const P = (tresD: SuporteTresD, corte = false): ModosDaFerramenta => ({ planta: true, tresD, corte });

export const MODOS_DAS_FERRAMENTAS: Record<ToolId, ModosDaFerramenta> = {
  select: P('sim', true),
  // Desenho de modelo que o 3D ainda não faz: o aviso substitui o "cai na seleção".
  // Escada, rampa e guarda-corpo desenham na vista 3D (onda 2): lance a lance, com patamar e hospedagem.
  stair: P('sim'), stairrun: P('sim'),
  // Parede desenha na vista 3D (onda 2): plano de trabalho, snaps e prévia iguais ao clique.
  wall: P('sim'),
  // Pilar, viga e sapata inseridos direto na vista 3D (onda 2), pela base comum. A viga também desenha no corte/elevação.
  column: P('sim'), beam: P('sim', true), footing: P('sim'), pile: P('sim'),
  // Porta e janela inseridas direto na vista 3D (onda 2), hospedadas na parede apontada; no corte/elevação, na parede vista de frente ou cortada.
  door: P('sim', true), window: P('sim', true),
  ramp: P('sim'), railing: P('sim'), brise: P('sim'), planta: P('sim'), pincel: P('sim'), trepadeira: P('sim'), room: P('sim'), roomsep: P('sim'), slope: P('comoSelecao'), mass: P('comoSelecao'),
  // Abertura na laje/piso/forro/telhado (onda 2): esboço na face e poço entre níveis.
  openingFace: P('sim'), openingShaft: P('sim'),
  // Perímetro: na planta abre o esboço; no 3D, piso, laje, forro e telhado desenham direto no plano do nível (onda 2).
  floor: P('sim'), slab: P('sim'), ceiling: P('sim'), roof: P('sim'), roofarrow: P('abrePlanta'), roofextrusion: P('abrePlanta'), perimeter: P('abrePlanta'),
  // Já funcionam no 3D (declaram pick3d + hover3d/preview3d ou só pick3d).
  component: P('sim', true), tubo: P('sim', true), duto: P('sim'), eletroduto: P('sim', true), bandeja: P('sim', true), ligar: P('sim', true), pecaLinha: P('sim', true),
  furniture: P('sim'), curtainDoor: P('sim'), curtainWindow: P('sim'), curtainGridLine: P('sim'), attachroof: P('sim'), detachroof: P('sim'), detachall: P('sim'),
  // Edição e anotação: seguem como estavam (no corte, só as da lista histórica).
  // Mover e Copiar trabalham na 3D pelos pontos de ancoragem.
  move: P('sim', true), copy: P('sim', true), align: P('comoSelecao', true), measure: P('comoSelecao', true), level: P('comoSelecao', true),
  dimension: P('comoSelecao', true), angularDimension: P('comoSelecao', true), spotElevation: P('comoSelecao', true), spotCoordinate: P('comoSelecao', true),
  text: P('comoSelecao', true), detailLine: P('comoSelecao', true), filledRegion: P('comoSelecao', true), revisionCloud: P('comoSelecao', true),
  northArrow: P('comoSelecao', true), tag: P('comoSelecao', true),
  rotate: P('comoSelecao'), mirror: P('comoSelecao'), array: P('comoSelecao'), offset: P('comoSelecao'), parallel: P('comoSelecao'), trim: P('comoSelecao'),
  joins: P('comoSelecao'), split: P('comoSelecao'), section: P('comoSelecao'), rehost: P('comoSelecao'), defineNorth: P('comoSelecao'),
  grid: P('comoSelecao'), paste: P('comoSelecao'), plugin: P('comoSelecao'), terrain: P('comoSelecao'), terrainEdit: P('comoSelecao'),
  terrainLabel: P('comoSelecao'), terrainSpot: P('comoSelecao'), terrainRegion: P('comoSelecao'), lot: P('comoSelecao'), interruptor: P('comoSelecao'),
  gradeAmbiente: P('comoSelecao'), rotaFuga: P('comoSelecao'),
  pool: P('abrePlanta'), poolContour: P('abrePlanta'),
};

/** A ferramenta funciona (de fato) na vista? 'comoSelecao' e 'abrePlanta' contam como "não é um erro": seguem o comportamento próprio. */
export function ferramentaFuncionaNaVista(id: ToolId, vista: VistaDaFerramenta): boolean {
  const m = MODOS_DAS_FERRAMENTAS[id];
  if (!m) return true;
  if (vista === 'planta') return m.planta;
  if (vista === 'corte') return m.corte;
  return m.tresD !== 'nao';
}

/** No 3D, a ferramenta é de desenho e ainda não existe aqui: o clique deve avisar em vez de selecionar. */
export function precisaAvisoNoTresD(id: ToolId): boolean {
  return MODOS_DAS_FERRAMENTAS[id]?.tresD === 'nao';
}

/** No corte/elevação, a ferramenta não é suportada: o controlador mostra o aviso claro em vez de trocar de vista. */
export function precisaAvisoCorte(id: ToolId): boolean {
  const m = MODOS_DAS_FERRAMENTAS[id];
  return !!m && !m.corte;
}

/** Ferramentas aceitas no corte e na elevação. */
export function ferramentasDeCorte(): ReadonlySet<ToolId> {
  return new Set((Object.keys(MODOS_DAS_FERRAMENTAS) as ToolId[]).filter((id) => MODOS_DAS_FERRAMENTAS[id].corte));
}
