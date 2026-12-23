/**
 * TRAVA DE ACOMPANHAMENTO (dono, 2026-12-23): registro único de ações por ferramenta e por tipo de elemento.
 *
 * Cada ferramenta de desenho (ToolId de `@hestia/tools`) e cada `Element['kind']` do modelo declara aqui a ação
 * correspondente (criar, consultar, alterar, apagar). O chat e o MCP leem a MESMA lista do registro (`registry.list()`),
 * da qual este mapa é a tabela de rastreabilidade. Ferramenta/tipo que de fato ainda não tem ação fica em
 * `EXCECOES_REGISTRO`, com motivo; o teste `registroUnico.test.ts` reprova falta de ação fora da lista e exceção que já
 * ganhou ação. Para registrar uma ferramenta nova, veja `docs/ia/13-registro-de-ferramentas.md`.
 */

import type { Element } from '@hestia/model';
import type { ToolId } from '@hestia/tools';

export type VerboRegistro = 'criar' | 'consultar' | 'alterar' | 'apagar';

export type AcoesRegistro = Readonly<Partial<Record<VerboRegistro, readonly string[]>>>;

export interface ExcecaoRegistro {
  readonly tipo: 'ferramenta' | 'elemento' | 'comando';
  readonly id: string;
  readonly motivo: string;
}

const ped = (criar?: readonly string[], alterar?: readonly string[], extras: { consultar?: readonly string[]; apagar?: readonly string[] } = {}): AcoesRegistro => ({
  ...(criar && criar.length > 0 ? { criar } : {}),
  consultar: extras.consultar ?? ['elementos.listar', 'elemento.ler'],
  ...(alterar && alterar.length > 0 ? { alterar } : {}),
  apagar: extras.apagar ?? ['elemento.apagar'],
});

const MEP = (criar: readonly string[], alterar: readonly string[] = ['componente.editar']): AcoesRegistro => ({
  criar,
  consultar: ['instalacoes.listar', 'elementos.listar', 'elemento.ler'],
  alterar,
  apagar: ['instalacoes.apagar', 'elemento.apagar'],
});

/** Ação correspondente a cada ferramenta do registro de `@hestia/tools`. */
export const ACOES_POR_FERRAMENTA: Record<ToolId, AcoesRegistro> = {
  select: { consultar: ['elementos.listar', 'elemento.ler', 'selecao.ler'] },
  wall: ped(['parede.criar'], ['parede.editar']),
  component: { criar: ['componente.criar', 'componente.inserir'], consultar: ['elementos.listar', 'elemento.ler'], alterar: ['componente.editar'], apagar: ['elemento.apagar'] },
  tubo: MEP(['tubo.criar']),
  duto: MEP(['duto.criar']),
  eletroduto: MEP(['eletroduto.criar']),
  furniture: { criar: ['movel.inserir'], consultar: ['movel.listar', 'elementos.listar'], apagar: ['elemento.apagar'] },
  floor: ped(['piso.criar']),
  slab: ped(['laje.criar']),
  ceiling: ped(['forro.criar']),
  slope: {},
  door: ped(['abertura.criar', 'porta.posicionar']),
  window: ped(['abertura.criar']),
  curtainDoor: ped(['cortina.linha', 'cortina.painel']),
  curtainWindow: ped(['cortina.linha', 'cortina.painel']),
  curtainGridLine: ped(['cortina.linha']),
  move: {},
  copy: {},
  rotate: {},
  mirror: {},
  array: {},
  offset: {},
  parallel: {},
  trim: {},
  align: {},
  joins: {},
  split: {},
  measure: {},
  level: ped(['nivel.criar'], ['nivel.editar'], { consultar: ['nivel.listar', 'niveis.listar'], apagar: [] }),
  section: ped(['secao.criar']),
  rehost: {},
  roof: ped(['cobertura.criar']),
  roofarrow: {},
  roofextrusion: {},
  attachroof: {},
  detachroof: {},
  detachall: {},
  stair: ped(['escada.criar']),
  stairrun: ped(['escada.criar']),
  ramp: ped(['rampa.criar']),
  pool: {},
  poolContour: {},
  railing: ped(['guardacorpo.criar']),
  brise: {},
  planta: {},
  pincel: {},
  trepadeira: {},
  dimension: ped(['cotas.automaticas', 'cotas.secao']),
  angularDimension: {},
  spotElevation: {},
  spotCoordinate: {},
  northArrow: {},
  defineNorth: {},
  revisionCloud: {},
  grid: {},
  text: ped(['texto.criar']),
  room: ped(['ambiente.criar', 'ambiente.completo'], [], { consultar: ['elementos.listar', 'elemento.ler'], apagar: ['elemento.apagar'] }),
  roomsep: {},
  openingFace: {},
  openingShaft: {},
  detailLine: {},
  filledRegion: {},
  tag: ped(['etiqueta.ambiente']),
  perimeter: ped(['piso.criar', 'laje.criar', 'forro.criar', 'cobertura.criar']),
  paste: {},
  column: ped(['pilar.criar']),
  beam: ped(['viga.criar']),
  footing: ped(['sapata.criar']),
  pile: {},
  mass: ped(['massa.criar']),
  plugin: {},
  terrain: ped(['terreno.criar']),
  terrainEdit: {},
  terrainLabel: {},
  terrainSpot: {},
  terrainRegion: ped(['terreno.regiao.criar']),
  lot: ped(['lote.criar']),
  ligar: { criar: ['instalacao.ligar'], consultar: ['instalacoes.listar', 'instalacoes.diagnosticar'] },
  pecaLinha: {},
  bandeja: MEP(['eletrocalha.criar']),
  interruptor: {},
  gradeAmbiente: {},
  rotaFuga: {},
};

/** Ação correspondente a cada `Element['kind']` do modelo. */
export const ACOES_POR_TIPO_ELEMENTO: Record<Element['kind'], AcoesRegistro> = {
  wall: ped(['parede.criar'], ['parede.editar']),
  door: ped(['abertura.criar']),
  window: ped(['abertura.criar']),
  floor: ped(['piso.criar']),
  slab: ped(['laje.criar']),
  roof: ped(['cobertura.criar']),
  ceiling: ped(['forro.criar']),
  stair: ped(['escada.criar']),
  ramp: ped(['rampa.criar']),
  railing: ped(['guardacorpo.criar']),
  brise: ped(),
  pool: ped(),
  mass: ped(['massa.criar']),
  terrain: ped(['terreno.criar']),
  terrainRegion: ped(['terreno.regiao.criar']),
  lot: ped(['lote.criar']),
  room: ped(['ambiente.criar', 'ambiente.completo']),
  furniture: { criar: ['movel.inserir'], consultar: ['movel.listar', 'elementos.listar', 'elemento.ler'], apagar: ['elemento.apagar'] },
  component: {
    criar: ['componente.criar', 'componente.inserir', 'aparelho.criar', 'caixa.criar', 'ponto.criar', 'quadro.criar'],
    consultar: ['instalacoes.listar', 'elementos.listar', 'elemento.ler'],
    alterar: ['componente.editar'],
    apagar: ['instalacoes.apagar', 'elemento.apagar'],
  },
  cad: ped(),
  generic: ped(),
  planta: ped(),
  espalhamento: ped(),
  trepadeira: ped(),
  column: ped(['pilar.criar']),
  beam: ped(['viga.criar']),
  footing: ped(['sapata.criar']),
  pile: ped(),
};

/** Comandos de atalho que não são ferramenta (a faixa): os que têm ação declarada e os que ficam em exceção. */
export const ACOES_POR_COMANDO_FAIXA: Readonly<Record<string, AcoesRegistro>> = {
  unidades: { consultar: ['projeto.unidades'], alterar: ['projeto.unidades'] },
};

/** Ferramentas, tipos e comandos que de fato ainda NÃO têm ação; motivo explícito por item. */
export const EXCECOES_REGISTRO: readonly ExcecaoRegistro[] = [
  // Ferramentas de modificação: operam sobre a seleção e dependem do gesto na vista; ainda não têm ação de lote.
  { tipo: 'ferramenta', id: 'move', motivo: 'ferramenta interativa de modificação sobre a seleção; ainda sem ação de mover.' },
  { tipo: 'ferramenta', id: 'copy', motivo: 'ferramenta interativa de cópia sobre a seleção; a área de transferência ainda não tem ação.' },
  { tipo: 'ferramenta', id: 'rotate', motivo: 'ferramenta interativa de rotação; ainda sem ação de girar.' },
  { tipo: 'ferramenta', id: 'mirror', motivo: 'ferramenta interativa de espelho; ainda sem ação de espelhar.' },
  { tipo: 'ferramenta', id: 'array', motivo: 'ferramenta interativa de matriz; ainda sem ação de matriz.' },
  { tipo: 'ferramenta', id: 'offset', motivo: 'ferramenta interativa de deslocamento; ainda sem ação de offset.' },
  { tipo: 'ferramenta', id: 'parallel', motivo: 'ferramenta interativa de paralelas; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'trim', motivo: 'ferramenta interativa de aparar/estender; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'align', motivo: 'ferramenta interativa de alinhar; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'joins', motivo: 'ferramenta interativa de unir; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'split', motivo: 'ferramenta interativa de dividir; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'rehost', motivo: 'ferramenta interativa de reancorar abertura; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'slope', motivo: 'ferramenta de inclinação de laje/piso; a ação de laje/piso não altera a inclinação ainda.' },
  { tipo: 'ferramenta', id: 'roofarrow', motivo: 'define a água do telhado por setas; ainda sem ação de água de telhado.' },
  { tipo: 'ferramenta', id: 'roofextrusion', motivo: 'extrusão de telhado; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'attachroof', motivo: 'anexa parede ao telhado; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'detachroof', motivo: 'desanexa parede do telhado; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'detachall', motivo: 'desanexa todas as paredes; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'measure', motivo: 'medição interativa; não altera o projeto, sem ação de modelo.' },
  { tipo: 'ferramenta', id: 'pool', motivo: 'piscina é interativa e ainda sem ação de criação/edição registrada.' },
  { tipo: 'ferramenta', id: 'poolContour', motivo: 'contorno de piscina ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'brise', motivo: 'brise é interativo e ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'planta', motivo: 'vegetação é interativa e ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'pincel', motivo: 'pincel de vegetação é interativo e ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'trepadeira', motivo: 'trepadeira é interativa e ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'angularDimension', motivo: 'cota angular ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'spotElevation', motivo: 'cota de elevação pontual ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'spotCoordinate', motivo: 'cota de coordenada pontual ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'northArrow', motivo: 'seta de norte ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'defineNorth', motivo: 'definir norte é interativo; a ação de localização cobre o valor, não o gesto.' },
  { tipo: 'ferramenta', id: 'revisionCloud', motivo: 'nuvem de revisão ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'grid', motivo: 'grade de eixos ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'roomsep', motivo: 'separador de ambiente ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'openingFace', motivo: 'abertura em face de laje/piso ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'openingShaft', motivo: 'poço entre níveis ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'detailLine', motivo: 'linha de detalhe ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'filledRegion', motivo: 'região preenchida ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'paste', motivo: 'colar é comando de área de transferência, ainda sem ação.' },
  { tipo: 'ferramenta', id: 'pile', motivo: 'estaca ainda sem ação de criação registrada.' },
  { tipo: 'ferramenta', id: 'plugin', motivo: 'ferramenta de suplemento é dinâmica (cada suplemento declara a ação que trouxer).' },
  { tipo: 'ferramenta', id: 'terrainEdit', motivo: 'edição de terreno é interativa e ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'terrainLabel', motivo: 'rótulo de curva do terreno ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'terrainSpot', motivo: 'cota pontual do terreno ainda sem ação registrada.' },
  { tipo: 'ferramenta', id: 'pecaLinha', motivo: 'peça em linha é interativa; ainda sem ação de inserir peça em trecho.' },
  { tipo: 'ferramenta', id: 'interruptor', motivo: 'liga interruptor a luminárias por gesto; ação de comando elétrico ainda não registrada.' },
  { tipo: 'ferramenta', id: 'gradeAmbiente', motivo: 'grade de chuveiros é interativa; ainda sem ação correspondente.' },
  { tipo: 'ferramenta', id: 'rotaFuga', motivo: 'rota de fuga é interativa; ainda sem ação correspondente.' },
  // Comandos da faixa que não são ferramentas nem alteram o modelo por ação.
  { tipo: 'comando', id: 'atalhos', motivo: 'abre a tela de atalhos (interface).' },
  { tipo: 'comando', id: 'createSimilar', motivo: 'criar semelhante depende do gesto/seleção na vista; ação ainda não registrada.' },
  { tipo: 'comando', id: 'temporaryHide', motivo: 'ocultação temporária é estado de vista da interface.' },
  { tipo: 'comando', id: 'temporaryCategory', motivo: 'ocultação temporária de categoria é estado de vista.' },
  { tipo: 'comando', id: 'temporaryIsolate', motivo: 'isolar temporário é estado de vista.' },
  { tipo: 'comando', id: 'isolateCategory', motivo: 'isolar categoria é estado de vista.' },
  { tipo: 'comando', id: 'resetTemporary', motivo: 'restaurar temporários é estado de vista.' },
  { tipo: 'comando', id: 'hideInView', motivo: 'ocultar na vista é estado de vista.' },
  { tipo: 'comando', id: 'hideCategoryInView', motivo: 'ocultar categoria na vista é estado de vista.' },
  { tipo: 'comando', id: 'revealHidden', motivo: 'revelar ocultos é estado de vista.' },
  { tipo: 'comando', id: 'unhideInView', motivo: 'reexibir na vista é estado de vista.' },
  { tipo: 'comando', id: 'unhideCategoryInView', motivo: 'reexibir categoria é estado de vista.' },
];

/** Todas as ações citadas no registro (ferramentas + tipos + comandos da faixa). */
export function acoesCitadas(): string[] {
  const out = new Set<string>();
  const visitar = (mapa: Readonly<Record<string, AcoesRegistro>>): void => {
    for (const entrada of Object.values(mapa)) {
      for (const lista of Object.values(entrada)) for (const id of lista ?? []) out.add(id);
    }
  };
  visitar(ACOES_POR_FERRAMENTA);
  visitar(ACOES_POR_TIPO_ELEMENTO);
  visitar(ACOES_POR_COMANDO_FAIXA);
  return [...out].sort();
}

export function temAcao(entrada: AcoesRegistro | undefined): boolean {
  if (!entrada) return false;
  return Object.values(entrada).some((lista) => Array.isArray(lista) && lista.length > 0);
}
