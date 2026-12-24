import { type MultiPolygon, type Vec2 } from '@hestia/geom';
import type { FillOp, LabelOp, PlanDrawList, PlanOps, StrokeOp } from './types.ts';
/**
 * Resolução das medidas que dependem do zoom. A geometria do nível não guarda polígono, marcador nem rótulo resolvido com o
 * zoom: guarda a especificação (faixa em papel, deslocamento em pixels, medidas de rótulo em mm de papel). Estas funções a
 * convertem para o zoom corrente, com as mesmas contas de antes, e é por elas que o modo CPU, a plotagem e a conferência
 * obtêm a lista de desenho de um zoom. A cena da GPU aplica as mesmas funções só nos lotes que dependem do zoom.
 */
/** Largura da faixa de contorno, em metros, no zoom dado (espessura corrente da faixa dividida pelo zoom). */
export declare function larguraDaFaixa(f: Pick<FillOp, 'faixa'>, zoom: number): number;
/** Faixa de contorno de uma região: a região menos o recuo dela pela largura da faixa. */
export declare function faixaDaRegiao(regiao: MultiPolygon, largura: number): MultiPolygon;
/** Pontos deslocados: cada ponto vai a `base + deslocamento / zoom` (metros). */
export declare function deslocarPontos(pts: readonly Vec2[], desl: readonly Vec2[], zoom: number): Vec2[];
/** Polígonos deslocados (mesmo formato de `deslocamentoPx`). */
export declare function deslocarPoligonos(m: MultiPolygon, desl: readonly Vec2[][][], zoom: number): MultiPolygon;
/**
 * Preenchimento no zoom dado. Faixa de contorno vira a faixa da região (nula quando vazia: nada a desenhar); marcador sai
 * deslocado. O que não depende do zoom volta como veio (mesmo objeto).
 */
export declare function resolverPreenchimento(f: FillOp, zoom: number): FillOp | null;
/** O traço aparece neste zoom? Sem `zoomMin`, sempre; com ele, a partir dele (como o shader decide). */
export declare const tracoVisivel: (s: Pick<StrokeOp, "zoomMin">, zoom: number) => boolean;
/** Traço no zoom dado: marcador deslocado em pixels; o resto volta como veio (a espessura de papel o desenho aplica). */
export declare function resolverTraco(s: StrokeOp, zoom: number): StrokeOp;
/** Rótulo no zoom dado: corpo da fonte e deslocamento saem do papel (mm × zoom × escala, piso de 1 px). */
export declare function resolverRotulo(l: LabelOp, zoom: number): LabelOp;
/** Rótulos no zoom dado; a lista é a mesma (referência) quando nenhum rótulo depende do zoom. */
export declare function resolverRotulos(labels: readonly LabelOp[], zoom: number): LabelOp[];
/** Camada no zoom dado: faixas, marcadores e rótulos convertidos. A ordem dos itens é a mesma. */
export declare function resolverZoom(ops: PlanOps, zoom: number): PlanOps;
/** Lista de desenho no zoom dado (a do modo CPU e da plotagem): as camadas já resolvidas, o fundo e a ordem de sempre. */
export declare function resolverLista(dl: PlanDrawList, zoom: number): PlanDrawList;
