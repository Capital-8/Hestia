/**
 * Esquadria no IFC em parede em arco e/ou inclinada (0.3.0): o vazio e as peças saem como sólidos facetados com a MESMA lei do
 * 3D, no sistema local do vão (t ao longo da tangente no centro, s na normal, z a partir do peitoril):
 *  1. inclinação: o referencial do motor (`refDaEsquadriaInclinada`: plano inclinado gira −θ e desloca; plano vertical ancora
 *     o caixilho em prumo); o furo usa `pontoDoFuroInclinado` (perpendicular às faces ou cisalhado);
 *  2. arco: a peça é varrida ao longo do arco (`curvarPontoNoVao`), com cordas de flecha ≤ 0,3 mm.
 */
import { type CurvaDoVao } from '@hestia/engine';
import type { StepWriter } from './ifcStep.ts';
export interface CaixaLocal {
    t0: number;
    t1: number;
    s0: number;
    s1: number;
    z0: number;
    z1: number;
}
/** Inclinação da parede e plano da esquadria (o do vão: `inclinado` só quando o furo inclinado cabe no arco). */
export interface InclinacaoDoVao {
    tilt: number;
    plano: 'inclinado' | 'vertical';
    /** Peitoril do vão em relação à base da parede (m). */
    sill: number;
}
/** Ponto local do vão, já com a inclinação e o arco, em coordenadas do placement (z a partir da cota da origem). */
export type MapaDoVao = (t: number, s: number, z: number) => [number, number, number];
/** Referencial do caixilho (peças): referencial do motor, depois o arco. */
export declare function mapaDasPecas(curva: CurvaDoVao | undefined, inc: InclinacaoDoVao | undefined, espessura: number, caixas: readonly CaixaLocal[]): MapaDoVao;
/** Referencial do furo (vazio): perpendicular às faces ou cisalhado pelo mapa da parede, depois o arco. */
export declare function mapaDoFuro(curva: CurvaDoVao | undefined, inc: InclinacaoDoVao | undefined): MapaDoVao;
/**
 * Caixa do vão levada pelo mapa: IFCFACETEDBREP fechado. Com arco a caixa é subdividida ao longo de t. `origemZ`: cota (a partir
 * do peitoril) da origem do placement do sólido; 0 quando ele nasce no peitoril.
 */
export declare function caixaBrep(w: StepWriter, mapa: MapaDoVao, b: CaixaLocal, curva: CurvaDoVao | undefined, origemZ?: number): number;
/** Seção de uma peça ou vazio com contorno livre (vão com forma): `pts` no plano `plane` e a faixa `e0..e1` do eixo da extrusão. */
export interface PerfilLocal {
    plane: 'ts' | 'sz' | 'tz';
    pts: ReadonlyArray<readonly [number, number]>;
    e0: number;
    e1: number;
}
/**
 * Sólido de contorno livre levado pelo mapa (inclinação e arco): IFCFACETEDBREP fechado. As arestas do contorno e a extrusão
 * ao longo de t são subdivididas até a corda de flecha ≤ 0,3 mm (o mesmo critério do 3D); as tampas são triangulações do
 * contorno subdividido. A orientação sai para fora (o sinal do volume corrige a paridade do plano).
 */
export declare function perfilBrep(w: StepWriter, mapa: MapaDoVao, perfil: PerfilLocal, curva: CurvaDoVao | undefined, origemZ?: number): number;
