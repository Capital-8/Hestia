import type { Vec2 } from '@hestia/geom';
import { type Project, type SectionView } from '@hestia/model';
import { EPS_PROJECAO_ARMADURA, type CaixaVista, type ModoVista, type PlanoDeVista, type PontoVista } from './tipos.ts';
/** Quadro ortonormal normalizado de uma vista: `u × n = v`, `v × u = n`. */
export interface QuadroDeVista {
    origem: readonly [number, number, number];
    u: readonly [number, number, number];
    v: readonly [number, number, number];
    n: readonly [number, number, number];
    janela: CaixaVista;
    modo: ModoVista;
    profundidadeMax: number;
}
export interface PontoProjetado {
    u: number;
    v: number;
    profundidade: number;
}
/** Valida um descritor de plano; devolve mensagens legíveis (vazio = válido). Nunca lança. */
export declare function validarPlanoDeVista(plano: unknown): string[];
/** Normaliza o quadro da vista (u, v, n ortonormais). Devolve null se o descritor for inválido. */
export declare function quadroDaVista(plano: PlanoDeVista): QuadroDeVista | null;
/** Projeta um ponto de mundo em (u, v, profundidade) da vista. `null` se o plano for inválido. */
export declare function projetarPontoNoPlano(plano: PlanoDeVista, ponto: readonly [number, number, number]): PontoProjetado | null;
/** Projeção com quadro já normalizado (uso interno). */
export declare function projetarComQuadro(q: QuadroDeVista, ponto: readonly [number, number, number]): PontoProjetado;
/** Ponto 2D dentro da caixa (com tolerância numérica). */
export declare function pontoNaCaixa(p: PontoVista, caixa: CaixaVista, tol?: number): boolean;
/** Recorta um segmento 2D pela caixa (Liang–Barsky). Devolve null se não sobrar trecho de comprimento > 0. */
export declare function recortarSegmentoNaCaixa(a: PontoVista, b: PontoVista, caixa: CaixaVista): [PontoVista, PontoVista] | null;
/** Opções para montar o plano a partir de uma linha de corte/elevação ou de uma `SectionView`. */
export interface OpcoesPlanoDaVista {
    /** Janela de recorte em (u, v) metros. Obrigatória: a vista decide o enquadramento/recorte. */
    janela: CaixaVista;
    /** Força o modo; ausente = `'corte'`, ou derivado de `view.kind` em `planosDaSecaoView`. */
    modo?: ModoVista;
    profundidadeMax?: number;
    /** Cota do mundo que vira v = 0. Padrão 0 (v = cota absoluta). */
    origemZ?: number;
}
/**
 * Plano de vista para uma linha reta de corte/elevação em planta (`a → b`), na convenção do motor de seção:
 * observador olha para a esquerda de `a→b` (`n = (-d.y, d.x)`), `u = distância ao longo da linha`, `v = cota - origemZ`.
 * A profundidade limite padrão é `depth` (a profundidade visível da vista), se informada.
 */
export declare function planoDaLinhaDeCorte(a: Vec2, b: Vec2, depth: number | undefined, opts: OpcoesPlanoDaVista): PlanoDeVista;
/** Converte uma `SectionView` em plano de vista (vista reta). Retorna null se a vista for segmentada (`vertices`). */
export declare function planoDaSecaoView(project: Pick<Project, 'elements'>, view: SectionView, opts: OpcoesPlanoDaVista): PlanoDeVista | null;
/**
 * Planos dos trechos retos de uma `SectionView` (uma vista segmentada gera um plano por trecho, com o `u` global da
 * vista acumulado: a origem é deslocada de −offset·d). O chamador projeta cada trecho e junta as primitivas.
 */
export declare function planosDaSecaoView(project: Pick<Project, 'elements'>, view: SectionView, opts: OpcoesPlanoDaVista): PlanoDeVista[];
export { EPS_PROJECAO_ARMADURA };
