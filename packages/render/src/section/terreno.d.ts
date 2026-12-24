import { type MultiPolygon } from '@hestia/geom';
import { type LinhaCorteTN, type SectionResult } from '@hestia/engine';
import { type HatchKind, type Id, type Project } from '@hestia/model';
import type { PlanPaint } from '../plan/style.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
type Pt = {
    x: number;
    y: number;
};
/** Cor do solo sem material nem cor própria (a mesma do 3D). */
export declare const COR_PADRAO_TERRENO = "#b5a27a";
/** [traço, vão] do perfil do terreno existente (papel 1), em px. */
export declare const TRACO_PERFIL_EXISTENTE: [number, number];
/** Altura da faixa de solo abaixo da linha do terreno, em mm de papel. */
export declare const FAIXA_TERRENO_MM = 8;
/** Largura da faixa de solo em volta das peças enterradas cortadas, em mm de papel. */
export declare const FAIXA_PECA_MM = 5;
/**
 * Terreno no corte e na elevação (ficha V3): as linhas vêm do kernel (`terreno_corte`) em `(s, z)` do plano da vista, as mesmas coordenadas do resto
 * do desenho, e o mecanismo é o do guarda-corpo (`section/guardaCorpo.ts`): camada própria fora do `SectionResult`, visibilidade pelo `hidden` e
 * pela categoria, seleção e realce sobre as mesmas linhas desenhadas. Nenhum caminho TS gera o perfil: sem kernel pronto nada é desenhado. O lote
 * não entra, e a região só altera o perfil (superfície proposta); nenhuma das duas é desenhada como elemento.
 * Papel 0 (cortado): contorno de corte da categoria `site` e preenchimento (hachura do material, senão cor sólida); papel 1 (perfil existente):
 * tracejado fino; papel 2 (silhueta): linha fina; papel 3 (silhueta do existente): tracejado fino, como o papel 1.
 * Com o mapa de corte e aterro ligado, o perfil proposto e o existente do mesmo terreno delimitam polígonos de corte (existente acima) e de aterro
 * (proposto acima), nas cores e na transparência do mapa da planta (`corteAterroNaSecaoOps`).
 */
/** Como a vista pinta (vêm do desenho do corte: arame e detalhe grosso sem preenchimento, hachura com o zoom mínimo, meio-tom da categoria). */
export interface OpcoesTerrenoCorte {
    noFill: boolean;
    hatchFor: (kind: HatchKind | undefined, color: string, paint?: PlanPaint) => FillOp['hatch'];
    halftone: (color: string, paint: PlanPaint) => string;
    /** Cor do preenchimento do solo cortado; padrão `halftone` (estilo de prancha devolve o papel). */
    fillColor?: (color: string, paint: PlanPaint) => string;
    /** Cor da hachura do solo cortado; padrão `halftone` (estilo de prancha devolve o cinza neutro). */
    hatchColor?: (color: string, paint: PlanPaint) => string;
    /** Cor do contorno do solo cortado; padrão `halftone` (estilo de prancha devolve a tinta cheia). */
    cutLineColor?: (color: string, paint: PlanPaint) => string;
    /** Região em (s, z) que o solo cortado não ocupa (a caixa da piscina cortada): o preenchimento e o contorno do solo saem recortados por ela. */
    recorte?: MultiPolygon;
    /** Denominador da escala da vista (100 = 1:100); ausente usa `paint.escala` ou 100. */
    escala?: number;
}
export interface OpsTerrenoCorte {
    fills: FillOp[];
    strokes: StrokeOp[];
    /** Contorno azul do modo Reveal, para entrar depois do desenho (como o das outras categorias). */
    reveal: StrokeOp[];
}
/**
 * Linhas do terreno visíveis no plano da vista: vazias sem terreno no projeto, sem plano, sem kernel pronto ou com o terreno oculto. O corte não
 * depende do nível: todo terreno do projeto aparece. Ordenadas do mais longe ao mais perto (silhueta, perfil existente, cortado).
 */
export declare function linhasDoTerrenoNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined): LinhaCorteTN[];
/** Contadores do cálculo geométrico da faixa de solo (um por vista/escala; os quadros seguintes reutilizam). */
export declare function estatisticasFaixaTerreno(): {
    builds: number;
    reuses: number;
};
/** Zera os contadores da faixa de solo. */
export declare function zerarEstatisticasFaixaTerreno(): void;
/** Recorte do solo cortado pela caixa das piscinas cortadas (união dos polígonos do corte com origem em piscina). */
export declare function recorteDasPiscinasNoCorte(s: SectionResult): MultiPolygon | undefined;
export interface FaixaSoloDxf {
    terrenoId: Id;
    hatch: HatchKind;
    /** Cor de base do solo (a do material/cor/tipo, ou a padrão). */
    color: string;
    faixa: MultiPolygon;
}
/** Faixa de solo do corte já com aparência, para o DXF (mesma geometria em cache da tela, prancha e PDF). */
export declare function faixasDoSoloNoCorte(p: Project, s: SectionResult, scale: number): FaixaSoloDxf[];
/**
 * Desenho do terreno no corte e na elevação, para ir ANTES dos elementos do edifício (fica atrás). `paint` é o da categoria `site`; com ela
 * desligada nada sai.
 */
export declare function terrenoCorteOps(p: Project, s: SectionResult, theme: PlanTheme, dark: boolean, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, opcoes: OpcoesTerrenoCorte, revelados?: ReadonlySet<Id>): OpsTerrenoCorte;
/**
 * Corte e aterro no corte e na elevação: por terreno, une o perfil proposto P (topo do solo cortado, papel 0) e o existente E (papel 1) por `s`, insere
 * os cruzamentos de sinal de `z_E - z_P` e fecha um polígono por trecho de mesmo sinal. Corte onde E está acima de P, aterro onde P está acima de E,
 * com as cores e a transparência do mapa da planta. Sem papel 1 (terreno sem plataforma nem região nivelada) E = P e nada sai. Saem no máximo dois
 * preenchimentos (corte e aterro) com um polígono por trecho. Quem chama decide se o mapa está ligado e entrega só as linhas visíveis.
 */
export declare function corteAterroNaSecaoOps(linhas: readonly LinhaCorteTN[]): FillOp[];
/** Realce do terreno selecionado ou sob o cursor (decisão 0016): contorno na cor de seleção, e preenchimento 0,25 no solo cortado. Vai por último. */
export declare function terrenoCorteRealce(p: Project, s: SectionResult, theme: PlanTheme, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, highlight: {
    selection: readonly Id[];
    hover: Id | null;
} | undefined): {
    fills: FillOp[];
    strokes: StrokeOp[];
};
/**
 * Terreno sob o ponto (s, z) do corte ou da elevação: o solo cortado vale no interior e na borda; o perfil existente e a silhueta, pela distância à
 * linha (`tolerance`, em unidades do desenho). Oculto ou categoria desligada não é alvo. Quem chama deve preferir o elemento do edifício a este.
 */
export declare function pickTerrenoNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, point: Pt, tolerance: number): Id | null;
/** Terrenos visíveis no desenho do corte ou da elevação (sem repetição). */
export declare function terrenosVisiveisNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint): Id[];
/**
 * Terrenos que a caixa de seleção pega (coordenadas (s, z)): janela (`b.x >= a.x`) = todas as linhas dele dentro; cruzamento = alguma linha toca a caixa.
 * A seleção do guarda-corpo ignora polilinhas abertas; aqui o perfil e a silhueta entram como polígono de área nula (ida e volta), que tem as mesmas
 * arestas e vértices.
 */
export declare function terrenosNaCaixaDoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, a: Pt, b: Pt): Id[];
export {};
