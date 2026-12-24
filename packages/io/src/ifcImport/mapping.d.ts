import { type Id, type Project } from '@hestia/model';
import { type Body } from './geometry.ts';
import { IfcFile } from './ifc.ts';
import { type LevelRef } from './levels.ts';
import type { StepEntity } from './step.ts';
import { type Lang } from '../i18n.ts';
/** O que a importação trouxe. Sempre preenchido, mesmo quando o arquivo é ruim. */
export interface ImportReport {
    schema: string;
    /** Entidades STEP que o tokenizador não conseguiu ler. */
    broken: number;
    levels: number;
    imported: Record<string, number>;
    /** Objetos de uma classe IFC que a v1 não representa (contagem por classe). */
    skipped: Record<string, number>;
    /** Formas aproximadas (hull de malha, por exemplo) por categoria. */
    approximate: Record<string, number>;
    /** Geometria que o leitor não representou (corte booleano, extrusão inclinada...), por motivo. */
    geometry: Record<string, number>;
    /** Objetos importados como elemento genérico, por classe IFC. */
    generic: Record<string, number>;
    warnings: string[];
}
export interface ImportResult {
    project: Project;
    report: ImportReport;
}
export interface Ctx {
    f: IfcFile;
    p: Project;
    report: ImportReport;
    levels: LevelRef[];
    lang: Lang;
    typeOf: Map<number, StepEntity>;
    hostOf: Map<number, number>;
    fillerOf: Map<number, number>;
    /** Vão (`IfcOpeningElement`) por preenchimento (porta/janela): o inverso de `fillerOf`, pronto para consulta. */
    openingOf: Map<number, number>;
    walls: Map<number, Id>;
    types: Map<string, Id>;
    approximate: Record<string, number>;
    /** Assinaturas de piso/laje/forro já importados (evita duplicata sobreposta do mesmo arquivo). */
    slabs: Set<string>;
    /** Entidades IFC que já viraram elemento nativo (ou genérico): o resto com geometria vira genérico. */
    handled: Set<number>;
    /** Corpo já lido por produto (evita reprocessar a geometria na inferência de níveis e no mapeamento). */
    bodies: Map<number, Body>;
    order: number;
    warn(msg: string): void;
    skip(ifcClass: string): void;
    count(kind: string): void;
}
/** Fase da importação, para a barra de progresso da interface. */
export type IfcImportStage = 'parse' | 'relations' | 'levels' | 'walls' | 'openings' | 'slabs' | 'generic' | 'finish';
/** Progresso da importação: `done` de `total` itens da fase (bytes no parsing, elementos nas demais). */
export interface IfcImportProgress {
    stage: IfcImportStage;
    done: number;
    total: number;
}
export type IfcProgressFn = (progresso: IfcImportProgress) => void;
/** Aviso interno com a fase separada (o `IfcProgressFn` recebe um objeto só). */
export type Aviso = (stage: IfcImportStage, done: number, total: number) => void;
/** Importa o texto IFC em um projeto novo (os tipos padrão do Hestia ficam como base). */
export declare function importIfc(text: string, base?: Project, onProgress?: IfcProgressFn, lang?: Lang): ImportResult;
