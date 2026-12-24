import { type Apresentacao, type GraphicsCategory, type Project, type Tone } from '@hestia/model';
import type { PlanStyle, PlanVisual } from '../plan/style.ts';
/** Gráficos do corte/elevação resolvidos para o desenho (as larguras já em px de tela no zoom corrente). */
export interface SectionStyle extends PlanStyle {
    /** A vista tem `sectionGraphics` salvo: os pesos valem; sem ele, o desenho mantém os traços fixos de antes. */
    saved: boolean;
}
/**
 * Gráficos do corte/elevação: escala, detalhe, estilo visual e substituições por categoria. Como a vista cruza níveis,
 * as configurações ficam em `Project.sectionGraphics` (decisão 0015); sem o campo salvo, o detalhe é o do projeto
 * (`settings.detail`) e o desenho mantém os traços fixos anteriores à decisão.
 *
 * `toneCategories` é o tom da disciplina de trabalho por categoria (decisão 0060, adendo 3, decisão 4): `hidden` desliga
 * a categoria no desenho e `halftone` a atenua; `normal` (ou ausente) não altera nada. `apresentacoes` (plano de UX de
 * 2026-11-23) traz o tom, o clareamento e a opacidade da categoria; ele vence o tom legado. Sem os mapas, o resultado é o
 * de antes.
 */
export declare function sectionStyleOf(p: Project, zoom: number, toneCategories?: Partial<Record<GraphicsCategory, Tone>>, apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>, visualOverride?: PlanVisual): SectionStyle;
