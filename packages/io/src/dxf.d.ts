import { DXF_LINE_WEIGHTS, DXF_LINE_WEIGHT_DEFAULT, type DxfLayerStyle, type GraphicsCategory, type HatchKind, type Id, type Project, type TamanhoPeca } from '@hestia/model';
import { type DxfNoteText, type DxfNotes } from './dxfNotes.ts';
import { type DxfDoc, type DxfUnit } from './dxfDoc.ts';
import { type DxfTerrenoPath } from './dxfPlantaTerreno.ts';
import { type DxfMassPath } from './dxfMassa.ts';
import { type DxfAntiSlipSymbol } from './dxfAntiSlip.ts';
import { type Lang } from './i18n.ts';
export { DXF_LAYER_BEAM, DXF_LAYER_COLUMN, DXF_LAYER_FOOTING } from './dxfStructural.ts';
/** Ponto em metros: x para a direita, y para cima (planta). */
export interface DxfPoint {
    x: number;
    y: number;
}
/** Polígonos no formato do MultiPolygon do geom: cada polígono é [contorno, ...furos]. */
export type DxfPolygons = DxfPoint[][][];
/** Subconjunto de ResolvedCluster (engine): regiões por material e contorno externo. */
export interface DxfCluster {
    regions: Array<{
        materialId: Id;
        polygons: DxfPolygons;
    }>;
    silhouette: DxfPolygons;
}
/**
 * Estado de um elemento na vista da planta (decisão 0013 §2), sem o `hidden`: quem monta a geometria não manda os ocultos.
 * `cut` atravessa o plano de corte (camadas normais). Os demais ficam fora do corte, dentro do intervalo, e saem em camadas
 * de projeção próprias: acima do corte (tracejado), abaixo do corte, ou "além" (abaixo da base, na profundidade).
 */
export type DxfViewState = 'cut' | 'projection-above' | 'projection-below' | 'beyond';
/** Linha de uma marca de corte/elevação, já com a camada (`CORTES` ou `ELEVACOES`). */
export interface DxfSectionMarkLine {
    a: DxfPoint;
    b: DxfPoint;
    layer: string;
}
/** Marcas de corte/elevação em planta para o DXF: hastes, setas e rótulos. */
export interface DxfSectionMarks {
    lines: DxfSectionMarkLine[];
    texts: DxfNoteText[];
}
/** Traço do símbolo de planta de um vão: polilinha aberta ou fechada; `dashed` põe o tracejado no próprio traço. */
export interface DxfSymbolPath {
    pts: DxfPoint[];
    closed: boolean;
    dashed?: boolean;
}
/** Vão em planta: retângulo com `width` ao longo de `u` (vetor unitário) e `thickness` na perpendicular. */
export interface DxfOpening {
    center: DxfPoint;
    u: DxfPoint;
    width: number;
    thickness: number;
    /** Estado na vista. Ausente vale `cut` (vão de corte, na camada `ABERTURAS`). */
    state?: DxfViewState;
    /**
     * Símbolo de planta do vão (folhas, arcos, caixilho e bordas do vão livre; o mesmo da tela, `openingSymbolPaths` do geom). Sai em todos
     * os estados. Sem ele, o vão sai como retângulo fechado (`ABERTURAS` no corte, a camada do estado na projeção).
     */
    symbol?: DxfSymbolPath[];
    /** Espessura de linha própria deste vão (370, centésimos de mm); ausente = a da camada. */
    lineWeight?: number;
}
/** Acabamento da superfície vista no DXF: padrão do material da camada de topo não membrana, em metros, com o giro da textura. */
export interface DxfSurfaceHatch {
    kind: HatchKind;
    tamanho?: TamanhoPeca;
    angulo?: number;
}
/**
 * Geometria resolvida de um nível. Quem chama obtém com `resolveLevel` e `openingGeometry` do @hestia/engine:
 * o pacote io não pode importar o engine (docs/01 §1), então recebe só os dados.
 */
export interface DxfLevelGeometry {
    clusters: DxfCluster[];
    openings: DxfOpening[];
    /**
     * Paredes fora do corte e dentro do intervalo: o contorno inteiro, sem furos, na camada de projeção do estado
     * (`PAREDE_PROJECAO_ACIMA`, `PAREDE_PROJECAO_ABAIXO` ou `PAREDE_ALEM`). Não entram nos clusters.
     */
    wallOutlines?: Array<{
        state: Exclude<DxfViewState, 'cut'>;
        polygons: DxfPolygons;
    }>;
    /** Projeção (contorno) dos telhados fora do intervalo, tracejada na camada `TELHADO_PROJECAO`. */
    roofProjections?: DxfPolygons;
    /** Pisos do nível: contorno e furos em planta; `typeCode` é o código do tipo (vira a camada `PISO_<código>`). */
    floors?: Array<{
        outline: DxfPoint[];
        holes: DxfPoint[][];
        typeCode: string;
        hatch?: DxfSurfaceHatch;
    }>;
    /** Lajes do nível: contorno e furos em planta; `typeCode` vira a camada `LAJE_<código>`. A inclinação não aparece na planta. */
    slabs?: Array<{
        outline: DxfPoint[];
        holes: DxfPoint[][];
        typeCode: string;
        hatch?: DxfSurfaceHatch;
    }>;
    /** Forros da planta de forro (decisão 0021): contorno e furos, na camada `FORRO`. Vazio na planta baixa. */
    ceilings?: Array<{
        outline: DxfPoint[];
        holes: DxfPoint[][];
    }>;
    /**
     * Telhados do nível: contorno do beiral (POLYLINE fechada na camada `TELHADO_<código>`), segmentos de cumeeira,
     * espigão e rincão em planta (LINE na camada `TELHADO_CUMEEIRA`, todos juntos) e de empena (LINE na camada
     * `TELHADO_EMPENA`). Quem monta a geometria é o engine.
     */
    roofs?: Array<{
        outline: DxfPoint[];
        ridges: Array<[DxfPoint, DxfPoint]>;
        gables?: Array<[DxfPoint, DxfPoint]>;
        breaks?: Array<[DxfPoint, DxfPoint]>;
        typeCode: string;
    }>;
    /**
     * Escadas do nível: contornos dos degraus e patamares até a cota de corte (POLYLINE fechada na camada `ESCADA`),
     * os que estão acima dela e até o topo do intervalo (`outlinesAbove`, camada `ESCADA_ACIMA`, tracejada), linhas de espelho
     * (LINE em `ESCADA_ESPELHO`), seta de subida (LINE em `ESCADA_SETA`: um trecho por segmento da caminhada e as duas pontas
     * no fim; a caminhada é a explícita do lance, quando há, senão os pontos médios dos espelhos) e o símbolo de corte
     * (POLYLINE aberta em `ESCADA_CORTE`), quando o plano de corte cruza a escada. Caracol: `posts`, o círculo do poste
     * (POLYLINE fechada em `ESCADA_POSTE`; acima do corte, em `ESCADA_ACIMA`). Quem monta a geometria é o engine.
     */
    stairs?: Array<{
        outlines: DxfPoint[][];
        outlinesAbove?: DxfPoint[][];
        risers: Array<[DxfPoint, DxfPoint]>;
        arrow: Array<[DxfPoint, DxfPoint]>;
        cut?: DxfPoint[];
        /** Poste central de cada caracol do lance: anel de 24 a 48 lados e se fica acima da cota de corte. */
        posts?: Array<{
            pts: DxfPoint[];
            above: boolean;
        }>;
    }>;
    /**
     * Rampas do nível: contornos de lances e patamares até a cota de corte (POLYLINE fechada em `RAMPA`), os que estão
     * acima dela e até o topo do intervalo (`outlinesAbove`, camada `RAMPA_ACIMA`, tracejada), seta de subida por lance
     * (LINE em `RAMPA_SETA`), linha de corte transversal quando o plano cruza o lance (LINE em `RAMPA_CORTE`) e o texto
     * da inclinação (`texts`, camada `RAMPA_TEXTO`). Quem monta a geometria é o web.
     */
    ramps?: Array<{
        outlines: DxfPoint[][];
        outlinesAbove?: DxfPoint[][];
        arrow: Array<[DxfPoint, DxfPoint]>;
        cut: Array<[DxfPoint, DxfPoint]>;
        texts: DxfNoteText[];
    }>;
    /**
     * Largura de linha de cada camada, em centésimos de mm (arredondada ao valor DXF válido por `dxfLineWeight`). Quem monta
     * a geometria preenche com `lineWeightsOf` (apps/web), a partir de `dxfLayersOf` e `dxfLineRoleOf`. O escritor R2000 grava
     * o valor no código 370 da tabela LAYER (o R12 antigo não tinha esse código: o AutoCAD recusava o desenho com ele).
     */
    lineWeights?: Partial<Record<string, number>>;
    /**
     * Estilo por camada (cor ACI, tipo de linha e espessura) vindo da tabela editável do projeto. Ausente = o padrão de
     * `dxfLayerStyleOf`, o que mantém os chamadores antigos e os testes.
     */
    layerStyles?: Record<string, DxfLayerStyle>;
    /** Unidade de saída do arquivo (mm, cm, m, ft ou in); ausente = metros. A geometria continua em metros. */
    units?: DxfUnit;
    /** Cotas e textos de anotação do nível (decisão 0019): ver `notesDxfOf`. Ausente = nenhum. */
    notes?: DxfNotes;
    /** Marcas de corte/elevação em planta (linhas, setas e rótulos), ver `sectionMarksDxfOf`. Ausente = nenhuma. */
    sectionMarks?: DxfSectionMarks;
    /** Ambientes do nível: contorno e furos em planta (POLYLINE fechada na camada `AMBIENTES`). Ausente = nenhum. */
    rooms?: Array<{
        outline: DxfPoint[];
        holes: DxfPoint[][];
    }>;
    /** Textos dos ambientes (nome, número e área) na camada `AMBIENTES_TEXTO`. Ausente = nenhum. */
    roomTexts?: DxfNoteText[];
    /** Símbolos de piso antiderrapante (círculo com "PAI", classe e chamada numerada) na camada `PISO_ANTIDERRAPANTE`. */
    antiSlip?: DxfAntiSlipSymbol[];
    /** Camadas extras que o arquivo declara na tabela LAYER (ex.: camadas de área acrescentadas fora do exportador). */
    extraLayers?: string[];
    /**
     * Cortinas do nível (decisão 0056, §11): linhas de `cortina_planta` no detalhe médio, cada uma na camada da peça (`CORTINA-MONTANTE`,
     * `CORTINA-VIDRO`, `CORTINA-SOLIDO`). `dashed` no estilo oculto. Ausente = nenhuma cortina resolvida pelo kernel (ou categoria oculta): nenhuma
     * camada `CORTINA-*` sai. Presente, mesmo vazio, = as quatro camadas entram na tabela LAYER (a `CORTINA-ESQUADRIA` fica vazia até a fase 5).
     */
    curtains?: DxfCurtainPath[];
    /**
     * Terreno e lote do nível (ficha X1): curvas de nível (com a elevação da cota exibida no código 38), borda, regiões, lote e área edificável, cada
     * um na sua camada (`TERRENO_*`, `LOTE`, `LOTE_EDIFICAVEL`). Quem monta é o web (curvas e borda vêm do kernel). Ausente = nenhuma dessas camadas.
     */
    terreno?: DxfTerrenoPath[];
    /**
     * Massas conceituais na planta (ficha X1): linhas de `massa_planta` na camada `MASSA`. Ausente = nenhuma massa resolvida pelo kernel (ou categoria
     * oculta, ou sem massa no nível): a camada não sai. Presente e vazio = a camada entra na tabela LAYER sem entidades.
     */
    masses?: DxfMassPath[];
    /**
     * Pilares, vigas e sapatas que a vista esconde (categoria ou Hide in View). Ausente = todos os estruturais do nível saem,
     * como antes da etapa 4.5b. Quem monta é o web, com o mesmo `hidden` da planta.
     */
    structuralHidden?: Id[];
}
/** Polilinha de cortina em planta: a camada da peça e os pontos (em metros); `closed` fecha o contorno e `dashed` põe o tracejado. */
export interface DxfCurtainPath {
    layer: string;
    pts: DxfPoint[];
    closed: boolean;
    dashed?: boolean;
}
/** Camadas da parede cortina no DXF (decisão 0056, §11). A `CORTINA-ESQUADRIA` é a da esquadria na célula (fase 5) e fica vazia até lá. */
export declare const DXF_LAYER_CURTAIN_MULLION = "CORTINA-MONTANTE";
export declare const DXF_LAYER_CURTAIN_GLASS = "CORTINA-VIDRO";
export declare const DXF_LAYER_CURTAIN_SOLID = "CORTINA-SOLIDO";
export declare const DXF_LAYER_CURTAIN_OPENING = "CORTINA-ESQUADRIA";
export declare const DXF_LAYER_CONTOUR = "PAREDE_CONTORNO";
/** Camada dos forros da planta de forro (decisão 0021). */
export declare const DXF_LAYER_CEILING = "FORRO";
/** Vãos que cortam o plano de corte (furam a parede): retângulo na camada `ABERTURAS` quando não há símbolo. */
export declare const DXF_LAYER_OPENINGS = "ABERTURAS";
/** Símbolo de planta do vão de corte (folhas, arcos, bordas do vão livre), em camada própria com o peso de corte da categoria. */
export declare const DXF_LAYER_OPENING_SYMBOL = "ABERTURA_SIMBOLO";
/** Vãos acima do corte (peitoril acima do plano): símbolo tracejado, a parede fica inteira. */
export declare const DXF_LAYER_OPENING_ABOVE = "ABERTURA_ACIMA";
/** Vãos abaixo do corte e acima da base: símbolo leve, a parede fica inteira. */
export declare const DXF_LAYER_OPENING_BELOW = "ABERTURA_ABAIXO";
/** Vãos "além" (abaixo da base, dentro da profundidade): símbolo leve. */
export declare const DXF_LAYER_OPENING_BEYOND = "ABERTURA_ALEM";
/** Paredes inteiras acima do corte (projeção): contorno tracejado. */
export declare const DXF_LAYER_WALL_ABOVE = "PAREDE_PROJECAO_ACIMA";
/** Paredes abaixo do corte (projeção): contorno leve. */
export declare const DXF_LAYER_WALL_BELOW = "PAREDE_PROJECAO_ABAIXO";
/** Paredes "além" (fora do intervalo na base): contorno leve. */
export declare const DXF_LAYER_WALL_BEYOND = "PAREDE_ALEM";
/** Projeção da cobertura de telhados fora do intervalo: contorno tracejado. */
export declare const DXF_LAYER_ROOF_PROJECTION = "TELHADO_PROJECAO";
/** Camada das linhas de cumeeira, espigão e rincão (LINE). */
export declare const DXF_LAYER_ROOF_RIDGE = "TELHADO_CUMEEIRA";
/** Camada das linhas de empena (aresta sem inclinação, LINE), separada da cumeeira. */
export declare const DXF_LAYER_ROOF_GABLE = "TELHADO_EMPENA";
/** Camada da linha de desnível da mansarda (divisa entre a faixa íngreme e a suave, LINE), separada da cumeeira. */
export declare const DXF_LAYER_ROOF_BREAK = "TELHADO_DESNIVEL";
/** Escadas: contorno dos degraus e patamares até a cota de corte (POLYLINE), linhas de espelho e seta de subida (LINE). */
export declare const DXF_LAYER_STAIR = "ESCADA";
/** Degraus e patamares acima da cota de corte e até o topo: contorno tracejado (POLYLINE). */
export declare const DXF_LAYER_STAIR_ABOVE = "ESCADA_ACIMA";
export declare const DXF_LAYER_STAIR_RISER = "ESCADA_ESPELHO";
export declare const DXF_LAYER_STAIR_ARROW = "ESCADA_SETA";
/** Símbolo de corte da escada: polilinha aberta em zigue-zague, só quando o plano de corte cruza a escada. */
export declare const DXF_LAYER_STAIR_CUT = "ESCADA_CORTE";
/** Poste central do caracol: círculo fechado (POLYLINE) de 24 a 48 lados, abaixo ou na cota de corte. */
export declare const DXF_LAYER_ROOM = "AMBIENTES";
/** Textos de ambiente (nome, número e área), no centro de cada ambiente. */
export declare const DXF_LAYER_ROOM_TEXT = "AMBIENTES_TEXTO";
export declare const DXF_LAYER_STAIR_POST = "ESCADA_POSTE";
/** Rampas: contorno de lances e patamares até a cota de corte (POLYLINE), seta, linha de corte e texto da inclinação. */
export declare const DXF_LAYER_RAMP = "RAMPA";
/** Lances e patamares acima da cota de corte e até o topo: contorno tracejado (POLYLINE). */
export declare const DXF_LAYER_RAMP_ABOVE = "RAMPA_ACIMA";
export declare const DXF_LAYER_RAMP_ARROW = "RAMPA_SETA";
export declare const DXF_LAYER_RAMP_CUT = "RAMPA_CORTE";
export declare const DXF_LAYER_RAMP_TEXT = "RAMPA_TEXTO";
/** Marcas de corte e elevação em planta (linha, setas e rótulo), separadas por tipo. */
export declare const DXF_LAYER_CORTES = "CORTES";
export declare const DXF_LAYER_ELEVACOES = "ELEVACOES";
/** Símbolos de vegetação em planta (copa com o diâmetro real e marca do tronco), na categoria `vegetacao`. */
export declare const DXF_LAYER_VEGETACAO = "HESTIA_VEGETACAO";
/** Camada DXF de um material: `PAREDE_` + nome em maiúsculas, sem acentos nem símbolos. */
export declare function dxfLayerOfMaterial(name: string, lang?: Lang): string;
/** Camada DXF de um tipo de piso: `PISO_` + código sem acentos nem símbolos (PS-01 vira PISO_PS_01). */
export declare function dxfLayerOfFloor(typeCode: string, lang?: Lang): string;
/** Camada DXF de um tipo de laje: `LAJE_` + código sem acentos nem símbolos (LJ-12 vira LAJE_LJ_12). */
export declare function dxfLayerOfSlab(typeCode: string, lang?: Lang): string;
/** Camada DXF do contorno de um tipo de telhado: `TELHADO_` + código (TL-01 vira TELHADO_TL_01). */
export declare function dxfLayerOfRoof(typeCode: string, lang?: Lang): string;
/** Larguras de linha válidas do DXF (código 370, em centésimos de mm), da tabela do modelo. */
export { DXF_LINE_WEIGHTS, DXF_LINE_WEIGHT_DEFAULT };
/** Arredonda uma largura em centésimos de mm ao valor DXF válido mais próximo (empate: o maior; fora de 0 a 211, o limite). */
export declare function dxfLineWeight(centi: number): number;
/**
 * Cor ACI padrão de cada categoria na tabela de camadas do DXF: as camadas de uma mesma categoria compartilham a cor (os
 * materiais seguem em camadas próprias). `annotation` fica em 7 (branco/preto) e o importado em 8 (cinza).
 */
export declare const DXF_CATEGORY_COLORS: Record<GraphicsCategory, number>;
/** Estilo padrão de uma camada da planta: cor da categoria, tipo de linha do papel dela e a espessura pedida. */
export declare function dxfLayerStyleOf(layer: string, lineWeight?: number): DxfLayerStyle;
/**
 * Papel de uma camada na largura de linha (decisão 0015 §2 item 7): a categoria gráfica e se o peso é o de corte ou o de
 * projeção. `annotation` são as marcas de escada (seta e símbolo de corte), que saem com 0 (estreita).
 */
export type DxfLineRole = {
    category: GraphicsCategory;
    view: 'cut' | 'projection';
} | 'annotation';
/** Papel de uma camada pelo nome. `undefined` = sem categoria (sai com -3). `PAREDE_<material>` é corte de parede. */
export declare function dxfLineRoleOf(layer: string): DxfLineRole | undefined;
/** Nomes das camadas que `exportDxf` põe na tabela LAYER para esta geometria (a base de `lineWeights`). */
export declare function dxfLayersOf(project: Project, geo: DxfLevelGeometry, lang?: Lang, levelId?: Id): string[];
/**
 * Documento R2000 (AC1015) da planta de um nível: unidades em metros ($INSUNITS 6), uma camada por material
 * (`PAREDE_<material>`), `PAREDE_CONTORNO` para o contorno externo e `ABERTURAS` para os vãos de corte. Elementos fora do
 * corte entram nas camadas de projeção (`PAREDE_PROJECAO_*`, `ABERTURA_*`, `ESCADA_ACIMA`, `TELHADO_PROJECAO`), com tipo de
 * linha tracejado quando estão acima do corte; os vãos de projeção saem com o símbolo de planta (`DxfOpening.symbol`). Cada
 * anel é uma POLYLINE fechada (flag 1). Cada camada leva a cor e o tipo de linha do papel dela e a largura de linha de
 * `geo.lineWeights` em centésimos de mm (código 370). Textos fora do ASCII saem como \U+XXXX (`dxfEscapeText`).
 */
export declare function dxfDocOf(project: Project, levelId: Id, geo: DxfLevelGeometry, lang?: Lang): DxfDoc;
/**
 * Planta de um nível em DXF R2000 (AC1015), o `writeDxf2000` do documento de `dxfDocOf`. O R12 antigo não guardava a
 * espessura de linha por camada; o AC1015 guarda (370) e abre do AutoCAD 2000 ao 2025.
 */
export declare function exportDxf(project: Project, levelId: Id, geo: DxfLevelGeometry, lang?: Lang): string;
