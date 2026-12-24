import type { Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { type StepEntity, type StepFile, type StepValue } from './step.ts';
/** Ponto 3D simples: o pacote `io` não pode importar `geom`, então a matemática do importador mora aqui. */
export interface Pt3 {
    x: number;
    y: number;
    z: number;
}
export interface Pt2 {
    x: number;
    y: number;
}
export declare const pt3: (x: number, y: number, z: number) => Pt3;
export declare const sub3: (a: Pt3, b: Pt3) => Pt3;
export declare const add3: (a: Pt3, b: Pt3) => Pt3;
export declare const mul3: (a: Pt3, k: number) => Pt3;
export declare const dot3: (a: Pt3, b: Pt3) => number;
export declare const cross3: (a: Pt3, b: Pt3) => Pt3;
export declare const len3: (a: Pt3) => number;
export declare function unit3(a: Pt3, fallback?: Pt3): Pt3;
/** Transformação rígida: origem e três eixos unitários. */
export interface Mat {
    o: Pt3;
    x: Pt3;
    y: Pt3;
    z: Pt3;
}
export declare const IDENTITY: Mat;
export declare function applyMat(m: Mat, p: Pt3): Pt3;
/** `a` depois de `b` (o resultado aplica primeiro `b`, depois `a`). */
export declare function composeMat(a: Mat, b: Mat): Mat;
/** Unidades do arquivo, já convertidas para metro/grau (o modelo do Hestia). */
export interface Units {
    length: number;
    area: number;
    volume: number;
    /** Radianos por unidade de ângulo do arquivo. */
    angle: number;
}
/** Fachada do arquivo: resolve referências e dá tipagem curta aos parâmetros. */
export declare class IfcFile {
    readonly source: string;
    readonly step: StepFile;
    readonly units: Units;
    constructor(source: string, onParseProgress?: (done: number, total: number) => void, lang?: Lang);
    get schema(): string;
    get broken(): number;
    entity(id: number | null | undefined): StepEntity | undefined;
    deref(v: StepValue | undefined): StepEntity | undefined;
    arg(e: StepEntity | undefined, i: number): StepValue | undefined;
    ref(e: StepEntity | undefined, i: number): number | null;
    ent(e: StepEntity | undefined, i: number): StepEntity | undefined;
    text(e: StepEntity | undefined, i: number): string;
    enum(e: StepEntity | undefined, i: number): string;
    num(e: StepEntity | undefined, i: number): number | null;
    list(e: StepEntity | undefined, i: number): StepEntity[];
    byType(name: string): StepEntity[];
    /** Entidades cujo tipo começa pelo prefixo (ex.: `IFCWALL` pega as três variantes), na ordem do arquivo. */
    byPrefix(prefix: string): StepEntity[];
    point(v: StepValue | undefined): Pt3 | null;
    direction(v: StepValue | undefined, fallback: Pt3): Pt3;
    /** Matriz de um `IfcAxis2Placement3D`/`2D` (já em metros). */
    axisPlacement(v: StepValue | undefined): Mat;
    /** Matriz de mundo de um `IfcObjectPlacement` (LocalPlacement encadeado). */
    placement(v: StepValue | undefined): Mat;
    /** Placement de um produto (atributo 5). */
    productPlacement(product: StepEntity): Mat;
}
/** Nome do projeto, com o fallback do arquivo. */
export declare function projectName(f: IfcFile, base: Project): string;
