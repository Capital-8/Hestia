import { type Id, type Lang, type Project, type ProjectStore, type Sheet, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { viewTitleReserveMm } from './sheetTitle.ts';
export declare const titleReserveMm: typeof viewTitleReserveMm;
interface Size {
    w: number;
    h: number;
}
/**
 * Tamanho do conteúdo da vista em mm de papel, já com a folga: planta e planta de área usam `extensaoDaObra` (sem o
 * terreno/regiões/lotes); corte e elevação usam `sectionBox(computeSection(...))`; o quadro de áreas e o 3D têm tamanho
 * fixo. Nível sem obra ou vista órfã caem no tamanho padrão do tipo.
 */
export declare function contentSizeMm(p: Project, view: SheetViewSource, scale: number): Size;
export interface AvisoCaixaVista {
    viewportId: Id;
    necessaria: Size;
    atual: Size;
}
/** Vistas da prancha cujo conteúdo pede caixa maior que a caixa gravada (aviso da tela; não altera o projeto). */
export declare function avisosDeCaixaDasVistas(p: Project, sheet: Pick<Sheet, 'viewports'>): AvisoCaixaVista[];
/** Lugar central da área de desenho para uma vista sozinha (mm de papel), encaixado na folha com o título dentro dela. */
export declare function centredSpotFor(sheet: Pick<Sheet, 'size' | 'orientation' | 'margin'> & Pick<Sheet, 'viewLabel'>, size: Size): {
    x: number;
    y: number;
};
/**
 * Maior escala que cabe na caixa (mm de papel): o menor denominador, testado de 1:20 a 1:500. Se nenhuma couber,
 * devolve a maior escala disponível (1:500) — quem chama decide recusar. Nunca devolve valor fora de `available`.
 */
export declare function autoScaleForView(p: Project, view: SheetViewSource, box: Size, available?: readonly number[]): number;
/** Vista a inserir: com `scale`, usa a escala dada; sem ela, a automática. */
export interface InsertRequest {
    view: SheetViewSource;
    scale?: number;
}
type Rect = {
    x: number;
    y: number;
    w: number;
    h: number;
};
/**
 * Primeiro lugar livre para uma caixa nova na prancha, com 10 mm de afastamento das vistas existentes (e das já
 * planejadas) e sem tocar o carimbo; null se não houver. É o que a inserção em lote e a prévia da janela usam.
 */
export declare function freeSpotFor(sheet: Sheet, planned: readonly SheetViewport[], size: Size, stampBox?: Rect): {
    x: number;
    y: number;
} | null;
/**
 * Primeiro lugar livre contando de cima para baixo e da esquerda para a direita, com margem, reservando a altura do
 * título abaixo de cada vista e sem cobrir o selo nem outra vista. Usado nas folhas automáticas de instalações e preventivo.
 */
export declare function freeSpotTopLeftFor(sheet: Sheet, planned: readonly SheetViewport[], size: Size, stamp?: Rect): {
    x: number;
    y: number;
} | null;
interface InsertPlano {
    planned: SheetViewport[];
    movida?: {
        id: Id;
        at: {
            x: number;
            y: number;
        };
        from: {
            x: number;
            y: number;
        };
    };
}
/**
 * Planeja a inserção em lote sem gravar: cada vista no primeiro lugar livre; legenda que não couber é refluída em
 * colunas (no tamanho de `contentSizeMm`) e, se ainda não couber, dividida em elétrica / incêndio+sinalização, lado a
 * lado ou uma abaixo da outra. Só recusa quando nem dividida cabe; nesse caso a mensagem diz os tamanhos.
 */
export declare function planViewsInsertion(p: Project, sheet: Sheet, reqs: readonly InsertRequest[], lang: Lang): InsertPlano;
/**
 * Insere várias vistas na prancha num único passo de desfazer, cada uma no primeiro lugar livre com 10 mm de
 * afastamento (da esquerda para a direita, de baixo para cima). Sem escala, escolhe a maior que cabe. Legenda que não
 * caiba é refluída em colunas e, se preciso, dividida em duas vistas. Se alguma não couber, lança erro no idioma ativo
 * antes de gravar qualquer coisa.
 */
/** Expande um detalhe de armadura sem `part` nas partes do tipo, com as escalas de convenção. */
export declare function expandirRequisicoesArmadura(p: Project, view: SheetViewSource, scale?: number): InsertRequest[];
export declare function addViewsAction(store: ProjectStore, sheetId: Id, reqs: InsertRequest[]): Id[];
/**
 * Cria uma prancha por nível, na ordem física dos níveis, com a planta do nível na área de desenho: a caixa da vista
 * começa no canto inferior esquerdo da área de desenho com 10 mm de folga (o desenho fica centrado dentro dela). Nome
 * `Planta — <nível>`, número automático e carimbo preenchido por `newSheet`. Tudo num único passo de desfazer.
 */
export declare function sheetsPerLevelAction(store: ProjectStore, scale?: number): Id[];
/**
 * Cria o conjunto assistido de pranchas do preventivo, num único passo de desfazer: uma prancha por pavimento (planta de
 * incêndio do nível, quando existe, mais o quadro de áreas por pavimento daquele nível), uma prancha de legenda
 * (legenda do projeto inteiro mais o quadro de áreas de todos os pavimentos) e uma prancha de detalhes (detalhes das
 * famílias de incêndio usadas; sem eles, um texto editável de orientação). Todas usam o modelo de folha e o carimbo do
 * preventivo; os campos de responsáveis técnicos e registro nascem vazios. As pranchas entram já completas num comando em
 * lote: o desenho de cada vista continua no cache por vista, então criar ou mover uma não recalcula as demais.
 */
export declare function preventivoSheetSetAction(store: ProjectStore, opts?: {
    scale?: number;
}): Id[];
export interface RegerarFolhasOpcoes {
    /** Só regenera pranchas com este prefixo de número (ex.: 'A-1' ou 'A-101'). */
    prefixo?: string;
    lang?: Lang;
}
/**
 * Refaz as pranchas de instalações/preventivo a partir do modelo, descartando posições e caixas gravadas: recalcula o
 * tamanho do conteúdo (inclusive a altura nova do unifilar e das tabelas), reserva o título e reencaixa do alto à
 * esquerda sem cruzar outra vista nem o selo. Sem pranchas de instalação no modelo, deriva as folhas do próprio modelo.
 */
export declare function regerarFolhasDeInstalacoes(p: Project, opts?: RegerarFolhasOpcoes): Project;
/** Escala natural de uma vista (a que ela tem no projeto), usada ao arrastá-la do navegador para a prancha. */
export declare function naturalScaleOf(p: Project, view: SheetViewSource): number;
/** Plano de uma vista arrastada: onde a caixa fica, em que escala e se a escala teve de descer para caber. */
export interface DragPlacement {
    at: {
        x: number;
        y: number;
    };
    size: Size;
    scale: number;
    /** A escala natural não coube na folha e foi trocada pela maior que cabe. */
    adjusted: boolean;
}
/**
 * Coloca a vista arrastada com o centro no ponto onde o ponteiro foi solto, na escala natural da vista (como o Revit).
 * Se essa escala não couber na área de desenho, desce para a maior que cabe; se nem assim couber, devolve null.
 */
export declare function dragPlacement(p: Project, sheet: Sheet, view: SheetViewSource, centre: {
    x: number;
    y: number;
}): DragPlacement | null;
/** Grava a vista arrastada na posição já ajustada (encaixe/clamp feitos por quem chama): um passo de desfazer. */
export declare function addViewportAtAction(store: ProjectStore, sheetId: Id, view: SheetViewSource, placement: DragPlacement): Id;
/** Instância da família no projeto para o detalhe: prefere a do tipo pedido; sem instância, null. */
export declare function instanciaParaDetalhe(p: Project, familiaId: Id, tipoId: Id | null): Id | null;
/**
 * Insere o detalhe de uma instância de família na prancha (D6b), na escala do detalhe. Sem `sheetId` válido usa a
 * primeira prancha e, se não houver nenhuma, cria uma. Devolve o id do viewport; lança Error se não couber.
 */
export declare function inserirDetalheDeFamilia(store: ProjectStore, componentId: Id, detailId: string, sheetId?: Id | null): Id;
/**
 * Insere a tabela do dimensionamento hidráulico na prancha (frente c-dimens), em escala 1:1 de papel (a tabela não tem escala
 * de desenho). Sem `sheetId` válido usa a primeira prancha e, se não houver nenhuma, cria uma. A tabela se atualiza sozinha quando
 * o projeto muda, porque o desenho é calculado na hora de montar a prancha.
 */
export declare function inserirTabelaDimensionamentoHidraulico(store: ProjectStore, sheetId?: Id | null): Id;
export {};
