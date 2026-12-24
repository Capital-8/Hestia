/**
 * Reconhecimento da extensão Hestia no import (`Hestia_Element` / `Hestia_Project`).
 *
 * Quando o arquivo traz os psets privados, o elemento volta do `HestiaJSON` já com id, tipo, nível, offsets, flags e
 * juntas — o importador não passa pela heurística de geometria (a geometria do IFC continua no arquivo para os outros
 * programas). O esqueleto do projeto (níveis, tipos, materiais, padrões, ajustes) volta do `Hestia_Project`.
 *
 * Sem os psets, nada aqui muda o resultado: `readHestia` devolve vazio e a importação segue o caminho atual.
 */
import { type Id, type IfcProperty, type Level, type PlanView, type Project } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type HestiaElementRecord } from '../ifc/ifcHestia.ts';
import type { IfcFile } from './ifc.ts';
import type { LevelRef } from './levels.ts';
import type { StepEntity } from './step.ts';
/** Mapas de tipo que viajam no `TypesJSON`. */
type ProjectTypes = Partial<Pick<Project, 'wallTypes' | 'floorTypes' | 'slabTypes' | 'ceilingTypes' | 'roofTypes' | 'stairTypes' | 'openingTypes' | 'gridTypes' | 'mullionTypes' | 'curtainPanelTypes'>>;
/** Esqueleto do projeto que o `Hestia_Project` carrega. */
export interface HestiaProjectData {
    schemaVersion?: number;
    nextOrder?: number;
    settings?: Project['settings'];
    types?: ProjectTypes;
    materials?: Project['materials'];
    levels?: Level[];
    defaults?: Project['defaults'];
    /** Plantas de disciplina (`PlanViewsJSON`): só as que apontam para um nível do arquivo (ver `projectDataOf`). */
    planViews?: PlanView[];
    /** Vistas, pranchas e gráficos do projeto: não têm entidade IFC, voltam do pset. */
    views?: Project['views'];
    sheets?: Project['sheets'];
    grids?: Project['grids'];
    graphics?: Project['graphics'];
    view3d?: Project['view3d'];
    sectionGraphics?: Project['sectionGraphics'];
    /** `Project.render` portátil (D-R-IFC): sem `output.dir`; ausente = não inventa. */
    render?: Project['render'];
    /** Especificações e notas gerais do preventivo (0.3.0): voltam do pset sem entidade IFC. */
    preventivoEspecificacoes?: Project['preventivoEspecificacoes'];
    preventivoNotasGerais?: Project['preventivoNotasGerais'];
    /** Conjuntos de símbolos 2D do usuário (editor completo). */
    conjuntosSimbolos?: Project['conjuntosSimbolos'];
    /** Famílias de componentes, circuitos e nomes dos quadros (montagem interna do quadro). */
    componentFamilies?: Project['componentFamilies'];
    circuitosEletricos?: Project['circuitosEletricos'];
    quadrosEletricos?: Project['quadrosEletricos'];
}
/** Elemento com pset privado: id STEP do produto e registro nativo. */
export interface HestiaElementItem {
    entity: number;
    record: HestiaElementRecord;
}
/** O que o arquivo trouxe da extensão Hestia (vazio quando não há psets). */
export interface HestiaFileData {
    project: HestiaProjectData | null;
    elements: HestiaElementItem[];
}
/** O mínimo do contexto da importação que a reconstrução precisa. */
export interface HestiaTarget {
    f: IfcFile;
    p: Project;
    typeOf: Map<number, StepEntity>;
    walls: Map<number, Id>;
    handled: Set<number>;
    warn(msg: string): void;
    count(kind: string): void;
    /** Idioma das mensagens do resumo; ausente = `'pt'`. */
    lang?: Lang;
}
/** Lê os psets privados do arquivo uma vez (nenhum custo quando o arquivo não é do Hestia). */
export declare function readHestia(f: IfcFile): HestiaFileData;
/** Aplica o esqueleto do projeto (tipos, materiais, padrões, ajustes) antes de reconstruir os elementos. */
export declare function applyHestiaProject(p: Project, data: HestiaProjectData | null): void;
/**
 * Níveis do `LevelsJSON` no lugar dos níveis deduzidos do IFC, mantendo o vínculo pavimento → nível pela cota mais
 * próxima (o caminho heurístico continua usando `LevelRef` para os elementos que não têm pset).
 */
export declare function applyHestiaLevels(p: Project, levels: Level[] | undefined, refs: LevelRef[]): LevelRef[];
/** `ifcProperties` sem os conjuntos privados do Hestia (eles voltam pelo registro, não como propriedade do usuário). */
export declare const withoutHestiaProperties: (props: readonly IfcProperty[]) => IfcProperty[];
export declare function aggregateIndex(f: IfcFile): Map<number, number[]>;
/**
 * Reconstrói os elementos com pset privado no projeto, marca as entidades como tratadas (o resto do arquivo não as
 * reprocessa) e devolve a maior `order` restaurada, para os objetos heurísticos entrarem depois.
 */
export declare function applyHestiaElements(t: HestiaTarget, items: readonly HestiaElementItem[]): number;
export {};
