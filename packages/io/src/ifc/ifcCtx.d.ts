import { type Id, type Project } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type StepWriter } from './ifcStep.ts';
/** Pavimento IFC: id da entidade IFCBUILDINGSTOREY, sua colocação, cota do nível e os elementos contidos nele. */
export interface IfcStorey {
    id: number;
    place: number;
    elev: number;
    contained: number[];
    /** `IfcSpace` do pavimento: agregados a ele (`IfcRelAggregates`), não contidos (regra SPS002). */
    spaces?: number[];
}
/** Estado da montagem: arquivo, contexto de geometria, pavimentos, materiais e paredes já escritas (id por `wallId`). */
export interface IfcCtx {
    p: Project;
    w: StepWriter;
    ctx: number;
    /** Idioma dos nomes padrão gravados no arquivo; ausente = `'pt'`. */
    lang?: Lang;
    storeys: Map<Id, IfcStorey>;
    /** Id STEP do `IFCBUILDING`: alvo da contenção do `IFCGRID` (SPS007). */
    buildingId?: number;
    materials: Map<Id, number>;
    walls: Map<Id, number>;
    /** `IFCMATERIALLAYERSET` por tipo de parede (um conjunto de camadas serve a todas as paredes do tipo). */
    layerSets: Map<Id, number>;
    /** Tipo de abertura já escrito (`IFCDOORTYPE`/`IFCWINDOWTYPE` por tipo do projeto). */
    openingTypes: Map<Id, number>;
    /** Instâncias de cada tipo de abertura, para o `IFCRELDEFINESBYTYPE` no fim dos vãos. */
    openingTypeMembers: Map<Id, number[]>;
    /** Paredes cuja face externa dá para fora da edificação (calculadas antes de escrever paredes e vãos). */
    external: Set<Id>;
    /** `IFCSURFACESTYLE` de cada material (preenchido por `addStyles`), reutilizado nos `IFCSTYLEDITEM` das peças. */
    styles?: Map<Id, number>;
    /** Materiais que só dão cor a peças (sem `IFCMATERIAL`): ver `addStyles`. */
    styleOnly?: Set<Id>;
    /** Itens de geometria que recebem estilo por peça (esquadrias), emitidos depois de `addStyles`. */
    itemStyles?: Array<{
        item: number;
        materialId: Id;
    }>;
    /**
     * Id STEP do produto de cada elemento do projeto, por id do elemento (preenchido por quem cria o produto). É a fonte
     * preferida do `addHestiaPsets`; sem ele, o pset acha o produto pelo GlobalId determinístico (`wall:<id>`, `door:<id>`…).
     */
    products?: Map<Id, number>;
    /** Id STEP do `IFCPROJECT`, alvo do `Hestia_Project`. Sem ele, o pset acha o projeto pelo GlobalId. */
    project?: number;
    /** Cota resolvida dos pilares (anexos do motor): sobrepõe `columnElevationSpan`. Ausente = cota do modelo. */
    columnSpans?: Record<Id, {
        z0: number;
        z1: number;
    }>;
    /** Avisos de exportação (ex.: cortina sem geometria do kernel). Ausente = os avisos não são coletados. */
    avisos?: string[];
}
/** Pavimento do nível, ou `undefined` quando o nível não existe no projeto (o elemento não sai). */
export declare const storeyOf: (c: IfcCtx, levelId: Id) => IfcStorey | undefined;
/** Idioma da exportação (contextos antigos sem `lang` continuam em PT). */
export declare const langOf: (c: IfcCtx) => Lang;
/** IFCMATERIAL do material do projeto, criado uma vez. Material ausente vira "Material não definido". */
export declare function materialOf(c: IfcCtx, materialId: Id): number;
/** Atributo de texto opcional: vazio vira `$`. */
export declare const optStr: (s: string | undefined) => string;
/** GlobalId (texto STEP) de uma entidade, derivado da chave dela no projeto (`tipo:id`). */
export declare const gid: (key: string) => string;
