import { type Column, type ColumnType, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { type BarraLocal, type BaseElemento, type GrupoBarras } from './baseElemento.ts';
import type { OpcoesDetalhe } from './tipos.ts';
import { type BarraProjetada, type ZonaEstribo } from './vigaDados.ts';
export interface ContextoPilar {
    coluna: Column;
    tipo: ColumnType;
    base: BaseElemento;
    /** Altura do pilar (m) e anel da seção em coordenadas locais (u, v). */
    altura: number;
    /** Cotas absolutas (m) da base e do topo do pilar. */
    z0: number;
    z1: number;
    anel: Vec2[];
    larguraU: number;
    larguraV: number;
    /** Marca do título: a do pilar e, se houver, as dos pilares iguais (P3=P4). */
    tituloMarca: string;
    nomeBase: string;
    nomeTopo: string | null;
    escalaSecao: number;
    escalaVista: number;
}
/** Barra local reposicionada como "projetada" para reaproveitar o agrupamento de estribos por zona (s = altura). */
export declare const comoProjetada: (b: BarraLocal) => BarraProjetada;
export interface EstriboPilar {
    grupo: GrupoBarras;
    zonas: ZonaEstribo[];
}
export declare function estribosDoPilar(c: ContextoPilar): EstriboPilar[];
export declare function montarContextoPilar(project: Project, id: string, opcoes?: OpcoesDetalhe): ContextoPilar | null;
