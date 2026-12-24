import { type Apresentacao, type DetailLevel, type GraphicsCategory, type Id, type PartialStructure, type Project, type VisualStyle } from '@hestia/model';
import { type PenEspessuras, type PenTracos } from './penas.ts';
import type { Espessura, FillOp, LabelOp, StrokeOp } from './types.ts';
/** Estilo visual que a planta desenha (decisão 0015 §2.3): arame, linha oculta (o padrão) ou sombreado. */
export type PlanVisual = Extract<VisualStyle, 'wireframe' | 'hiddenLine' | 'shaded'>;
/**
 * Como uma categoria aparece na planta nesta vista: visibilidade, cor (substitui a do material), meio-tom, transparência
 * e as larguras de linha em px de tela (corte e projeção), já convertidas por `paperMmToPx`.
 */
export interface PlanPaint {
    visible: boolean;
    visual: PlanVisual;
    /** Estilo de prancha técnica ligado nesta vista (`ViewGraphics.estiloPrancha`): só vale em linha oculta. */
    prancha: boolean;
    /** Denominador da escala da vista (100 = 1:100): a hachura de prancha mede passo e linha no papel com ele. */
    escala?: number;
    /** Cor de base das superfícies desta categoria nesta vista; null = a do material. */
    color: string | null;
    halftone: boolean;
    /** 0..1 — mistura da cor com o papel (0 = cor original; 1 = papel). */
    clareamento: number;
    /** 0..1 — opacidade do preenchimento/hachura e das linhas (1 = opaco). */
    opacidade: number;
    /** Fator das alphas dos preenchimentos: 1 − transparência. */
    alpha: number;
    /** Largura do que é cortado (contornos principais), em px no zoom da vista. */
    cutPx: number;
    /** Largura do que está acima/abaixo do corte, além, e das linhas finas do elemento, em px no zoom da vista. */
    projPx: number;
    /** Espessura de corte em mm de papel (a GPU aplica o zoom): para os traços da categoria. */
    cut: Espessura;
    /** Espessura de projeção em mm de papel (a GPU aplica o zoom): para os traços da categoria. */
    proj: Espessura;
    /**
     * Tabela única de penas já na escala da vista (só em projeto com `graphics.penTable`; ausente = tabela antiga). Todas as linhas
     * da tabela por chave: estrutura e revestimento da parede, hachura, eixo, marca de corte etc.
     */
    pen?: PenEspessuras;
    /** Cor e traço próprios das linhas da tabela (junto de `pen`). */
    penTraco?: PenTracos;
    /** Linhas de dentro da categoria (tabela única): divisas internas, degraus, linhas de camada. */
    inner?: Espessura;
}
/** Gráficos da planta de um nível já resolvidos para o desenho (com o zoom corrente). */
export interface PlanStyle {
    scale: number;
    detail: DetailLevel;
    visual: PlanVisual;
    partial: PartialStructure;
    paint: Record<GraphicsCategory, PlanPaint>;
}
/**
 * Gráficos da planta do nível para o desenho: escala, detalhe, estilo visual e substituições por categoria, com as
 * larguras em px de tela no `zoom` corrente. Sem gráficos salvos na planta, o detalhe é o do projeto (`settings.detail`),
 * como antes da decisão 0015; com eles, vale `detailOf` (pela escala). `planId` (decisão 0060): planta de disciplina do
 * nível; ausente, desconhecida ou de outro nível = planta padrão (`Level.graphics`), o comportamento de sempre.
 *
 * `apresentacoes` (plano de UX de 2026-11-23) é a apresentação da disciplina de trabalho por categoria (tom, clareamento e
 * opacidade). Sem o mapa, o resultado é o de hoje.
 */
export declare function planStyleOf(p: Project, levelId: Id, zoom: number, scaleOverride?: number, planId?: Id, apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>): PlanStyle;
/**
 * Espessura de corte da categoria como `Espessura` (papel + largura do zoom de construção): é o que o traço leva para a
 * GPU aplicar o zoom. Estilo montado à mão, sem `cut` (testes), cai na largura em px.
 */
export declare const espessuraDeCorte: (pt: Pick<PlanPaint, "cutPx" | "cut">) => Espessura;
/** Espessura de projeção da categoria como `Espessura` (ver `espessuraDeCorte`). */
export declare const espessuraDeProjecao: (pt: Pick<PlanPaint, "projPx" | "proj">) => Espessura;
/** Estilo de uma categoria sem substituição nenhuma (padrão do Hestia) no `zoom` dado. */
export declare function defaultPaint(c: GraphicsCategory, zoom: number): PlanPaint;
/**
 * Cor de uma superfície da categoria: a do material (ou a substituída na vista) misturada com o papel por `t`. No
 * sombreado (`shaded`) vai sem mistura, na cor do material. Em linha oculta com o estilo de prancha, é sempre o papel.
 */
export declare function surfaceColor(materialColor: string, paper: string, t: number, pt: PlanPaint): string;
interface Ops {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/**
 * Aplica o estilo de uma categoria às operações dela: no arame, só as faixas de contorno; transparência nas alphas das
 * superfícies (não nos contornos); clareamento (mistura com o papel) nas cores de preenchimento, hachura e traço; e a
 * opacidade da apresentação nas alphas (as linhas nunca abaixo de 0,3, para não sumirem).
 */
export declare function paintOps(ops: Ops, pt: PlanPaint, paper: string): Ops;
export {};
