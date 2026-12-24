import { type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { type BaseElemento } from './baseElemento.ts';
import type { DetalheElemento, OpcoesDetalhe } from './tipos.ts';
export { abreviacaoDirecaoDaLaje, giroDoDesenho, grausDaDirecaoNoDesenho, rotuloDirecaoDaLaje } from './lajeCorte.ts';
export interface ContextoLaje {
    project: Project;
    slab: Slab;
    /**
     * Giro do quadro do desenho (graus, de -45 a 45): a direção da armadura levada ao eixo mais próximo, para as barras saírem
     * retas na folha sem virar a laje. Zero sem direção definida ou com ela num dos eixos do projeto.
     */
    giro: number;
    /** Ponto do projeto no quadro local (mesma origem do contorno). */
    local: (q: Vec2) => Vec2;
    /** Ponto do quadro local de volta ao projeto (mesma origem do contorno). */
    mundo: (q: Vec2) => Vec2;
    base: BaseElemento;
    contorno: Vec2[];
    /** Cota absoluta da face inferior da estrutura da laje (z local zero). */
    zBase: number;
    espessura: number;
    larguraU: number;
    larguraV: number;
    escalaPlanta: number;
    escalaCorte: number;
    /** Planta geral com vizinhas (1:100 por padrão; acompanha a planta quando ela foi configurada). */
    escalaPlantaGeral: number;
    /** Corte de continuidade (1:20 por padrão; acompanha o corte quando ele foi configurado). */
    escalaContinuidade: number;
}
export declare function montarContextoLaje(project: Project, id: string, opcoes: OpcoesDetalhe): ContextoLaje | null;
/**
 * Folha de detalhamento de uma laje com armadura: uma planta 1:50 por face (positiva e negativa) e direção (X e Y), com a
 * laje em círculo e a seta da direção, o corte 1:10 com a malha em linhas e pontos, as formas das barras dobradas e o
 * resumo de aço. Só mostra o que o app gera; escada não tem armadura gerada e não entra aqui.
 */
export declare function detalharLaje(project: Project, lajeId: string, opcoes?: OpcoesDetalhe): DetalheElemento;
