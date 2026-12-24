import { type Command, type Id, type Project, type ProjectStore, type Sheet, type SheetViewSource } from '@hestia/model';
import { type SheetDrawList } from '@hestia/render';
import { type Lang } from './i18n.ts';
export declare const SCALE_OPTIONS: readonly [5, 10, 20, 25, 50, 75, 100, 200, 500];
/**
 * Número seguinte da prancha com o prefixo dado: A-101, A-102, … (ou E-101 nas folhas estruturais) a partir do que
 * já existe com o mesmo prefixo. Outro prefixo no projeto não desloca a sequência.
 */
export declare function nextSheetNumber(p: Pick<Project, 'sheets'>, prefix?: string, start?: number): string;
/** Prancha nova, A3 deitada, com o carimbo preenchido com o nome do projeto e a data de hoje. */
export declare function newSheet(p: Pick<Project, 'sheets' | 'name' | 'sheetViewLabel'>, today?: Date, prefix?: string): Sheet;
/** Limita a posição de `at` para a caixa da vista ficar inteira dentro da área de desenho. */
export declare function clampedAt(s: Pick<Sheet, 'size' | 'orientation' | 'margin'>, size: {
    w: number;
    h: number;
}, at: {
    x: number;
    y: number;
}): {
    x: number;
    y: number;
};
/** Tamanho padrão de uma vista do tipo dado, reduzido para caber na área de desenho. */
export declare function defaultViewSize(s: Pick<Sheet, 'size' | 'orientation' | 'margin'>, source: SheetViewSource): {
    w: number;
    h: number;
};
type Rect = {
    x: number;
    y: number;
    w: number;
    h: number;
};
/**
 * Lugar para uma vista nova: a primeira posição da grade (passo de 10 mm, de baixo para cima) em que a caixa cabe na
 * área de desenho sem tocar as vistas existentes nem o carimbo (canto inferior direito, por cima da folha). Sem lugar
 * livre, o canto inferior esquerdo.
 */
export declare function freeSpot(s: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'viewports' | 'revisions'> & Partial<Pick<Sheet, 'paperMm'>>, size: {
    w: number;
    h: number;
}, stamp?: Rect): {
    x: number;
    y: number;
};
/** Comando que duplica a prancha com ids novos (vistas inclusas) e número seguinte. Prancha inexistente: null. */
export declare function duplicateSheetCommand(p: Pick<Project, 'sheets'>, id: Id): Command | null;
export declare const addSheetAction: (store: ProjectStore) => Id;
/** Tamanho de uma planta de área na prancha: o conteúdo do nível na escala, com 30 mm de folga. */
export declare function areaPlanSheetSize(p: Project, planId: Id, scale: number): {
    w: number;
    h: number;
};
/**
 * Adiciona uma vista (planta, planta de área, corte ou 3D) na escala dada, no primeiro lugar livre. Para planta de
 * área, o tamanho sai do conteúdo do nível e a escala desce se não couber na folha. Erro no idioma ativo se recusar.
 */
export declare function addViewAction(store: ProjectStore, sheetId: Id, view: SheetViewSource, scale: number, centre?: boolean): Id;
/** Move uma vista; a posição é limitada à área de desenho antes de gravar. Devolve a recusa, ou null se gravou. */
export declare function moveViewportAction(store: ProjectStore, sheetId: Id, vpId: Id, at: {
    x: number;
    y: number;
}): string | null;
/** Caixa do conteúdo de uma vista em metros (largura × altura), ou null quando não há modelo a enquadrar. */
export declare function viewContentBoxM(p: Project, view: SheetViewSource): {
    w: number;
    h: number;
} | null;
/** Tamanho de moldura (mm de papel) que enquadra o conteúdo na escala dada, com folga `padMm` de cada lado. */
export declare function fitSizeMm(p: Project, view: SheetViewSource, scale: number, padMm?: number, comMarcadores?: boolean): {
    w: number;
    h: number;
} | null;
/**
 * Redimensiona a vista (Revit: arrastar a *Crop Region*): a caixa é encaixada na área de desenho e o desenho continua
 * na mesma escala. Na primeira vez, grava a âncora no centro atual do conteúdo para a caixa crescer/encolher sem
 * mover o desenho. Um passo de desfazer por gesto. Devolve a recusa, ou null.
 */
export declare function resizeViewportAction(store: ProjectStore, sheetId: Id, vpId: Id, rect: {
    x: number;
    y: number;
    w: number;
    h: number;
}): string | null;
/**
 * Muda a escala da vista. Com `fitFrame` (padrão), a moldura cresce/encolhe junto para enquadrar o conteúdo — o
 * comportamento esperado ao trocar 1:100 por 1:50 (ArchiCAD). Sem ele, a moldura fica e o desenho é recortado (Revit).
 */
export declare function setViewportScaleAction(store: ProjectStore, sheetId: Id, vpId: Id, scale: number, fitFrame?: boolean, aplicarTodos?: boolean): string | null;
/**
 * Troca o ponto de vista 3D da vista selecionada: `pointId` escolhe um ponto salvo do catálogo; `null` volta ao
 * enquadramento padrão (decisão 0040). Só vale para vista 3D. Devolve a recusa, ou null quando gravou.
 */
export declare function setViewportView3DPointAction(store: ProjectStore, sheetId: Id, vpId: Id, pointId: Id | null): string | null;
/** Ajusta a moldura ao conteúdo na escala atual, mantendo o centro (Revit: *Size Crop* > Fit). */
export declare function fitViewportAction(store: ProjectStore, sheetId: Id, vpId: Id, padMm?: number): string | null;
/**
 * Move o conteúdo dentro da moldura (pan da vista): desloca a âncora em mm de papel, sem tocar na caixa e sem o limite
 * artificial do `offset` antigo (o desenho pode sair de vista e voltar).
 */
export declare function moveViewportContentAction(store: ProjectStore, sheetId: Id, vpId: Id, offset: {
    x: number;
    y: number;
}): string | null;
/** Trava/destrava a vista (Revit: *Pin*): travada, ela não se move, não se redimensiona e não troca de escala. */
export declare function toggleViewportLockAction(store: ProjectStore, sheetId: Id, vpId: Id): string | null;
/** Mensagem de recusa para as propriedades da folha (tamanho, margem), ou null se a prancha está válida. */
export declare function sheetProblem(s: Sheet): string | null;
/** Desenho de todas as pranchas, na ordem da lista (o que o PDF imprime). */
export declare function sheetDrawLists(p: Project, lang?: Lang): SheetDrawList[];
/** PDF com uma página por prancha. Sem pranchas: null (nada a exportar). */
export declare function sheetsPdfOf(p: Project, lang?: Lang): Uint8Array | null;
/**
 * Sem pranchas, o PDF exporta a planta do nível atual numa prancha nova (escala 1:100), para não virar beco sem saída.
 * São dois comandos com desfazer (criar prancha, colocar a vista). Devolve o id da prancha criada.
 */
export declare function pranchaDaPlantaAtual(store: ProjectStore, levelId: Id, planId?: Id): Id;
/**
 * Muda folha (tamanho, orientação ou margem) reencaixando as vistas na nova área de desenho, em vez de recusar quando
 * alguma ficaria fora. É um único passo de desfazer: primeiro as vistas encolhem/movem, depois a folha muda (o comando
 * `updateSheet` valida a folha nova com as vistas já dentro). Devolve a recusa, ou null quando gravou.
 */
export declare function changeSheetAction(store: ProjectStore, sheetId: Id, patch: Partial<Pick<Sheet, 'size' | 'orientation' | 'margin' | 'margins' | 'paperMm' | 'stamp'>>): string | null;
export {};
