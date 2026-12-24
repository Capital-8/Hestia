import { type GraphicsCategory, type PenDash, type PenKey, type PenTable } from '@hestia/model';
import type { Espessura, StrokeOp } from './types.ts';
/**
 * Espessuras de papel da tabela única de penas já resolvidas para a escala e o zoom de construção: a MESMA conta para a
 * tela, a prancha (PDF) e o DXF (o DXF usa `penMm` do modelo). Projeto sem tabela não passa por aqui.
 */
export type PenEspessuras = Readonly<Record<PenKey, Espessura>>;
export declare function penEspessuras(table: PenTable, zoom: number, scale: number): PenEspessuras;
/** Espessuras de corte, vista e "de dentro" de uma categoria gráfica, pela tabela. */
export declare function penDaCategoria(pen: PenEspessuras, c: GraphicsCategory): {
    cut: Espessura;
    proj: Espessura;
    inner?: Espessura;
};
/** mm de papel de uma linha da tabela no estilo da categoria, ou `fallback` quando o projeto ainda usa a tabela antiga. */
export declare function penOuMm(pt: {
    pen?: PenEspessuras;
} | undefined, key: PenKey, fallback: number): number;
import { espessuraDoPoligono, materiaisDeEstrutura, type Project } from '@hestia/model';
export { espessuraDoPoligono, materiaisDeEstrutura };
/**
 * Anéis das regiões de um material de parede com a linha da divisa que cada um leva na tabela de penas: a de estrutura ou a
 * de revestimento. A região que não cabe no papel (mais fina que as duas linhas) não entra. Sem tabela no projeto (`pt.pen`
 * ausente) ou fora da parede, devolve todos os anéis com `divisa` indefinida (vale a linha de sempre).
 */
export declare function divisasDeCamada(pt: PenaDoTraco | undefined, p: Pick<Project, 'wallTypes'>, materialId: string, polygons: ReadonlyArray<ReadonlyArray<ReadonlyArray<{
    x: number;
    y: number;
}>>>, escala: number): Array<{
    ring: ReadonlyArray<{
        x: number;
        y: number;
    }>;
    divisa: Espessura | undefined;
}>;
/** Cor e traço próprios de uma linha da tabela (só as linhas em que o usuário, ou o padrão, definiu um dos dois). */
export type PenTracos = Readonly<Partial<Record<PenKey, {
    color?: string;
    dash?: PenDash;
}>>>;
export declare function penTracos(table: PenTable): PenTracos;
/**
 * Divide uma polilinha em pedaços cheios segundo o padrão (em metros do mundo). O traço sai da geometria, portanto vale igual
 * na tela, no PDF e no DXF, e permite "traço e ponto", que o tracejado de dois números não representa.
 */
export declare function tracejar(pts: ReadonlyArray<{
    x: number;
    y: number;
}>, closed: boolean, padraoM: readonly number[]): Array<Array<{
    x: number;
    y: number;
}>>;
export interface PenaDoTraco {
    pen?: PenEspessuras;
    penTraco?: PenTracos;
    escala?: number;
}
/**
 * Aplica a linha `key` da tabela a um traço: a espessura de papel, a cor própria e o traço (cheio, tracejado, traço e ponto,
 * traço e dois pontos). Sem tabela no projeto, devolve o traço como veio.
 */
export declare function comPena(s: StrokeOp, key: PenKey, pt: PenaDoTraco | undefined): StrokeOp[];
