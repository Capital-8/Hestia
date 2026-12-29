import { materialDoTerrenoParaCena, type Id, type Project } from '@hestia/model';
import type { CamadaEscrita, ConjuntoDeCamadas } from './ifcCamadas.ts';
import { ifcGuid } from './ifcGuid.ts';
import { t, type Lang } from '../i18n.ts';
import { OMIT, stepString, type StepWriter } from './ifcStep.ts';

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
  /** Conjunto de camadas por tipo de parede (um serve a todas as paredes do tipo). */
  layerSets: Map<Id, ConjuntoDeCamadas>;
  /** Camadas de cada produto, para escrever as espessuras (ver `ifcCamadas.ts`). */
  camadas?: Map<number, readonly CamadaEscrita[]>;
  /** Tipo de abertura já escrito (`IFCDOORTYPE`/`IFCWINDOWTYPE` por tipo do projeto). */
  openingTypes: Map<Id, number>;
  /** Instâncias de cada tipo de abertura, para o `IFCRELDEFINESBYTYPE` no fim dos vãos. */
  openingTypeMembers: Map<Id, number[]>;
  /** Paredes cuja face externa dá para fora da edificação (calculadas antes de escrever paredes e vãos). */
  external: Set<Id>;
  /** `IFCSURFACESTYLE` de cada material já usado (criado no primeiro uso), reutilizado nos `IFCSTYLEDITEM` das peças. */
  styles?: Map<Id, number>;
  /** `IFCSURFACESTYLE` já pronto de um `IFCMATERIAL` que não é do projeto (móvel exportado): id STEP → id STEP. */
  estiloDoMaterial?: Map<number, number>;
  /** Itens de geometria que recebem estilo por peça (esquadrias), emitidos no fim. */
  itemStyles?: Array<{ item: number; materialId: Id }>;
  /**
   * Id STEP do produto de cada elemento do projeto, por id do elemento (preenchido por quem cria o produto). É a fonte
   * preferida do `addHestiaPsets`; sem ele, o pset acha o produto pelo GlobalId determinístico (`wall:<id>`, `door:<id>`…).
   */
  products?: Map<Id, number>;
  /** Elementos com vários produtos (espalhamento: um por planta gerada): o registro nativo vai ligado a todos. */
  productGroups?: Map<Id, number[]>;
  /** Id STEP do `IFCLOCALPLACEMENT` de cada produto por id do elemento (para partes agregadas, ex.: armadura). */
  placements?: Map<Id, number>;
  /** Id STEP do `IFCPROJECT`, alvo do `Hestia_Project`. Sem ele, o pset acha o projeto pelo GlobalId. */
  project?: number;
  /** Cota resolvida dos pilares (anexos do motor): sobrepõe `columnElevationSpan`. Ausente = cota do modelo. */
  columnSpans?: Record<Id, { z0: number; z1: number }>;
  /** Avisos de exportação (ex.: cortina sem geometria do kernel). Ausente = os avisos não são coletados. */
  avisos?: string[];
}

/** Pavimento do nível, ou `undefined` quando o nível não existe no projeto (o elemento não sai). */
export const storeyOf = (c: IfcCtx, levelId: Id): IfcStorey | undefined => c.storeys.get(levelId);

/** Idioma da exportação (contextos antigos sem `lang` continuam em PT). */
export const langOf = (c: IfcCtx): Lang => c.lang ?? 'pt';

/** IFCMATERIAL do material do projeto, criado uma vez. Material ausente vira "Material não definido". */
export function materialOf(c: IfcCtx, materialId: Id): number {
  const known = c.materials.get(materialId);
  if (known !== undefined) return known;
  const name = materialDoTerrenoParaCena(c.p, materialId)?.name ?? t(langOf(c), 'io_ifc_material_undefined');
  const id = c.w.add('IFCMATERIAL', [stepString(name), OMIT, OMIT]);
  c.materials.set(materialId, id);
  return id;
}

/** Atributo de texto opcional: vazio vira `$`. */
export const optStr = (s: string | undefined): string => (s ? stepString(s) : OMIT);

/** GlobalId (texto STEP) de uma entidade, derivado da chave dela no projeto (`tipo:id`). */
export const gid = (key: string): string => stepString(ifcGuid(key));
