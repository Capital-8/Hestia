import type { Id, Layer, Project, WallType } from './types.ts';
import type { CurtainSpec } from './wallCurtainTypes.ts';

export const totalThickness = (t: { layers: readonly Layer[] }): number => t.layers.reduce((s, l) => s + l.thickness, 0);

/** Tipo de parede cortina válido: `family === 'curtain'` com o sistema preenchido (decisão 0056, §4.1). */
export const isCurtainType = (t: WallType | undefined): t is WallType & { family: 'curtain'; curtain: CurtainSpec } =>
  t?.family === 'curtain' && t.curtain !== undefined;

/**
 * Fonte ÚNICA da espessura de uma parede (decisão 0056, §4.1). Cortina: profundidade do sistema, nunca a soma da
 * camada-sombra. Básica: soma das camadas. Pisos, lajes e forros seguem com `totalThickness`.
 */
export function wallThicknessOf(t: WallType): number {
  return isCurtainType(t) ? t.curtain.depth : totalThickness(t);
}

/**
 * Faixa do núcleo: do primeiro ao último layer de estrutura (inclusive). Sem estrutura, o elemento inteiro.
 * Decisão 0002: derivado das funções em vez de marcador editável (o Revit tem marcador explícito).
 *
 * A mesma convenção vale para parede, piso e laje: na parede, a ordem é da face externa para a interna;
 * no piso e na laje, de cima para baixo.
 */
export function coreRange(t: { layers: readonly Layer[] }): { first: number; last: number } {
  let first = -1;
  let last = -1;
  t.layers.forEach((l, i) => {
    if (l.function === 'structure') {
      if (first < 0) first = i;
      last = i;
    }
  });
  if (first < 0) return { first: 0, last: Math.max(0, t.layers.length - 1) };
  return { first, last };
}

/**
 * A parte de concreto de um piso ou laje (camadas de cima para baixo): `recuo` é o que fica acima da estrutura
 * (acabamento, argamassa) e `espessura` vai do primeiro ao último layer de estrutura. Sem estrutura, o tipo inteiro.
 * É a espessura da armadura, dos cortes dela e do volume de concreto.
 */
export function faixaEstrutural(t: { layers: readonly Layer[] }): { recuo: number; espessura: number } {
  const { first, last } = coreRange(t);
  const antes = (i: number): number => t.layers.slice(0, i).reduce((s, l) => s + l.thickness, 0);
  const recuo = antes(first);
  const espessura = antes(last + 1) - recuo;
  return espessura > 0 ? { recuo, espessura } : { recuo: 0, espessura: antes(t.layers.length) };
}

export interface LayerSpan {
  index: number;
  layer: Layer;
  /** Distância da face externa até o início da camada (m). */
  from: number;
  /** Distância da face externa até o fim da camada (m). */
  to: number;
}

/** Posição de cada camada medida a partir da face externa. */
export function layerSpans(t: { layers: readonly Layer[] }): LayerSpan[] {
  let d = 0;
  return t.layers.map((layer, index) => {
    const from = d;
    d += layer.thickness;
    return { index, layer, from, to: d };
  });
}

export function coreSpan(t: { layers: readonly Layer[] }): { from: number; to: number } {
  const spans = layerSpans(t);
  const { first, last } = coreRange(t);
  return { from: spans[first]?.from ?? 0, to: spans[last]?.to ?? totalThickness(t) };
}

/** Textura/acabamento de uma camada de parede básica (parede cortina não usa camadas). */
export function wallLayerTexturaOf(
  p: Pick<Project, 'elements' | 'wallTypes'>,
  wallId: Id,
  layerIndex: number,
): Layer['textura'] | undefined {
  if (layerIndex < 0) return undefined;
  const w = p.elements[wallId];
  if (!w || w.kind !== 'wall') return undefined;
  const wt = p.wallTypes[w.typeId];
  if (!wt || isCurtainType(wt)) return undefined;
  return wt.layers[layerIndex]?.textura;
}

/**
 * Materiais que fazem a ESTRUTURA da parede (camadas de função estrutural nos tipos de parede). Os outros materiais das
 * paredes são revestimento. Um material em ambos os papéis conta como estrutura.
 */
export function materiaisDeEstrutura(p: Pick<Project, 'wallTypes'>): ReadonlySet<Id> {
  const out = new Set<Id>();
  for (const wt of Object.values(p.wallTypes ?? {})) {
    // Cortina: camada-sombra, sem estrutura de alvenaria.
    if (isCurtainType(wt)) continue;
    for (const l of wt.layers) if (l.function === 'structure') out.add(l.materialId);
  }
  return out;
}
