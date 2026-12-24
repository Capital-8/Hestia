import { type Column, type Footing, type FootingType, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { type BaseElemento, type GrupoBarras } from './baseElemento.ts';
import type { OpcoesDetalhe } from './tipos.ts';
export interface EstacaDoBloco {
    u: number;
    v: number;
    raio: number;
    /** Parte da estaca acima da face de baixo do bloco e trecho abaixo dela (m). */
    penetracaoM: number;
    abaixoM: number;
}
export interface ContextoSapata {
    footing: Footing;
    tipo: FootingType;
    base: BaseElemento;
    /** Contorno em planta, no quadro local da sapata (u, v). */
    contorno: Vec2[];
    larguraU: number;
    larguraV: number;
    espessura: number;
    /** Perfil do corte (u, z) da base ao topo (retangular ou tronco de pirâmide). */
    perfil: Vec2[];
    /** Cota absoluta (m) do topo e da base da sapata. */
    zTopo: number;
    zBase: number;
    /** Largura e comprimento do topo do tronco (só na sapata piramidal). */
    topo: {
        u: number;
        v: number;
    } | null;
    estacas: EstacaDoBloco[];
    coluna: Column | null;
    /** Pegada do pilar no quadro local da sapata. */
    colunaPoly: Vec2[] | null;
    /** Arestas das vigas que chegam ao bloco/sapata, no quadro local, recortadas perto do contorno. */
    vigas: [Vec2, Vec2][];
    escalaPlanta: number;
    escalaCorte: number;
    nomeNivel: string;
}
/** Grupos de barras que correm numa direção do quadro local (a de maior extensão da primeira barra). */
export declare function direcaoDoGrupo(g: GrupoBarras): 'u' | 'v';
/**
 * Malhas por direção e face: uma posição que reúne barras iguais nas duas direções (ou nas duas faces) vira um grupo por
 * direção/face, para a planta e o corte mostrarem a malha nos dois sentidos, cada um com a SUA quantidade
 * (`barras.length`); a soma dos grupos é a quantidade da posição na tabela.
 */
export declare function malhasPorDirecao(grupos: readonly GrupoBarras[]): GrupoBarras[];
export declare function montarContextoSapata(project: Project, id: string, opcoes?: OpcoesDetalhe): ContextoSapata | null;
