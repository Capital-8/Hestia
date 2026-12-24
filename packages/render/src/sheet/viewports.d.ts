import { type ResolvedLevel } from '@hestia/engine';
import { type Id, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { SectionArmadurasOptions } from '../section/armaduras.ts';
import { type ViewportParts } from './types.ts';
import { type Lang } from '../i18n.ts';
/**
 * Planta de um nível na escala da vista, centrada no conteúdo do nível. `planId` (decisão 0060 §6): planta de disciplina
 * do nível, com os gráficos, a ocultação e as anotações dela; ausente ou que não resolve neste nível = planta padrão
 * (a prancha não quebra), com a ocultação do nível (`Level.hidden`). Nível inexistente: sem partes. `ocultosExtras` acrescenta
 * elementos a esconder só neste desenho (o plano de emergência troca os equipamentos por pictogramas).
 */
export interface OpcoesPlantaPrancha {
    /** Esconde lote, linhas de corte e marcadores de elevação (plantas de preventivo e emergência). */
    semLoteEMarcas?: boolean;
    /** Mostra os nomes dos ambientes mesmo quando a disciplina os apaga/meio-tom. */
    exibirNomesAmbientes?: boolean;
    /** Esconde só as linhas de corte. */
    semMarcasSecao?: boolean;
    /** Nível já resolvido (evita resolver de novo). */
    resolved?: ResolvedLevel;
    /** Folha do preventivo: a planta de arquitetura mantém os equipamentos preventivos. */
    manterPreventivo?: boolean;
}
export declare function planPartsOf(p: Project, levelId: Id, vp: SheetViewport, lang?: Lang, planId?: Id, ocultosExtras?: ReadonlySet<Id>, opcoes?: OpcoesPlantaPrancha): ViewportParts;
/** Viewport órfã (vista apagada): o quadro mostra o aviso em vez de lançar ou sumir sem explicação. */
export declare function removedViewParts(vp: SheetViewport, lang?: Lang): ViewportParts;
/** Planta de área na escala da vista, centrada no conteúdo do nível. Planta inexistente: sem partes. */
export declare function areaPlanPartsOf(p: Project, planId: Id, vp: SheetViewport, lang?: Lang): ViewportParts;
/** Tamanho (mm de papel) do quadro de áreas por pavimento: uma linha por pavimento mais o total. */
export declare function areaTableLevelsSizeMm(p: Pick<Project, 'levels'>, view?: Extract<SheetViewSource, {
    kind: 'areaTable';
}>): {
    w: number;
    h: number;
};
/** Quadro geral de áreas (todas as plantas), desenhado em mm de papel na caixa da vista. */
export declare function areaTablePartsOf(p: Project, vp: SheetViewport, lang?: Lang): ViewportParts;
/**
 * Corte ou elevação de uma vista de seção do projeto na escala da vista, centrada na caixa do corte.
 *
 * `armaduras` é opcional e desligado por padrão (pranchas/PDF/DXF seguem sem armaduras até uma opção de prancha ser
 * exposta); quem chamar com `{ modo: 'sobrepor' | 'isolar' }` recebe as barras já em mm de papel (o mesmo pipeline da
 * tela). O cache de `viewportPartsCached` não conhece essa opção — chame `sectionPartsOf` direto ao habilitar.
 */
export declare function sectionPartsOf(p: Project, sectionId: Id, vp: SheetViewport, lang?: Lang, armaduras?: SectionArmadurasOptions): ViewportParts;
