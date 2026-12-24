import { type CotaDoTerreno, type CurvaNivelTN, type LinhaPlantaTN, type MapaCorteAterroTN } from '@hestia/engine';
import { type Id, type Project, type Terrain, type TerrainRegion } from '@hestia/model';
import type { FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme, StrokeOp } from './types.ts';
/**
 * Terreno em planta (ficha V2). O terreno só aparece na planta do nível dele (`levelId`). As curvas de nível, a borda e as cotas vêm do kernel
 * (`servicoTerreno()`, via `DadosTerreno`): nenhum caminho TS gera curva, malha ou perfil. O que o TS desenha por conta própria são as FONTES do
 * modelo (contorno das regiões, pontos cotados) e a reserva sem kernel (borda do modelo, ou a envoltória das fontes, tracejada).
 *
 * Seleção: só pela borda ou por uma curva (clique ou caixa); o interior NÃO seleciona (A.8 item 7). A região seleciona pelo contorno.
 */
/** Dados do kernel de que o desenho precisa; `null` = kernel indisponível (então só a reserva é desenhada). */
export interface DadosTerreno {
    /** Curvas da superfície proposta. */
    propostas: CurvaNivelTN[] | null;
    /** Curvas da superfície existente (só lidas se algum terreno tem `mostrarExistente`). */
    existentes: CurvaNivelTN[] | null;
    bordas: LinhaPlantaTN[] | null;
    /** Cota proposta em cada ponto, na ordem recebida. */
    cotas: (pontos: Array<{
        x: number;
        y: number;
    }>) => Array<CotaDoTerreno | null> | null;
    /** Triângulos do mapa de corte e aterro (ficha U2); só lidos com o mapa ligado. Ausente ou `null` = sem mapa. */
    mapa?: MapaCorteAterroTN[] | null;
}
/** [traço, vão] da curva do terreno existente e da reserva sem kernel (px). */
export declare const EXISTENTE_TRACO: [number, number];
export declare const RESERVA_TRACO: [number, number];
/** Fator do peso da curva mestra sobre o da normal ("um peso acima"). */
export declare const FATOR_MESTRA = 1.6;
/** Meio comprimento do braço da cruz do ponto cotado (px). */
export declare const CRUZ_PX = 4;
/** Transparência do preenchimento da região. */
export declare const ALFA_REGIAO = 0.28;
type Pt = {
    x: number;
    y: number;
};
/** Terrenos do nível, na ordem de criação, menos os ocultos. */
export declare function terrenosDoNivel(p: Project, levelId: Id, hidden?: ReadonlySet<Id>): Terrain[];
/** Regiões do nível, na ordem de criação, menos as ocultas. */
export declare function regioesDoNivel(p: Project, levelId: Id, hidden?: ReadonlySet<Id>): TerrainRegion[];
/** Espessura de projeção com o fator da mestra (um peso acima). */
export declare function espessuraMestra(paint: PlanPaint): Pick<StrokeOp, 'widthPx' | 'papel'>;
/** Borda de reserva (sem kernel): a borda do modelo, ou a envoltória convexa das fontes. */
export declare function bordaDeReserva(t: Terrain): Pt[];
/** Contorno das regiões (do modelo) com preenchimento translúcido. */
export declare function regiaoOps(p: Project, r: TerrainRegion, dark: boolean, paint: PlanPaint): FloorOps;
/** Desenho de um terreno: curvas (proposta, existente), borda, pontos cotados e rótulos; reserva tracejada sem kernel. */
export declare function terrenoOps(p: Project, bruto: Terrain, dados: DadosTerreno, theme: PlanTheme, dark: boolean, paint: PlanPaint, scale: number): FloorOps;
/** Realce do terreno (borda ou curvas pelas linhas da camada) e da região (contorno): sem preenchimento, o interior não é alvo. */
export declare function terrenoSelectionOps(p: Project, levelId: Id, selection: readonly Id[], hover: Id | null, theme: PlanTheme, dados: DadosTerreno | null, hidden?: ReadonlySet<Id>): FloorOps;
export {};
