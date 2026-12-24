import { type FonteRef, type JanelaMundo } from '@hestia/tools';
import { type Id } from '@hestia/model';
import type { PlanInput } from './build.ts';
import type { PlanOps } from './types.ts';
import { type Viewport } from '../viewport.ts';
/**
 * Sobreposição do modo "Editar terreno" na planta (ficha T2, A.6): uma alça em cada ponto, vértice de curva e vértice de linha de quebra do terreno
 * em edição, o item escolhido em destaque. São as FONTES do modelo (nada de malha nem curva derivada). Com mais de 500 vértices na janela não desenha
 * alça nenhuma e mostra a mensagem ("aproxime para editar pontos").
 *
 * O estado chega em `input.terrenoEdicao` (a U1 o preenche a partir de `useUi.terrenoEdicao` e da ferramenta `terrainEdit`: `selecionado` e a
 * `mensagem` que `tool.alcas()` devolve, já no idioma da interface). A mesma janela que a ferramenta recebe em `definirJanela` vem de `janelaDaVista`.
 */
export interface TerrenoEdicaoVista {
    terrenoId: Id;
    /** Item escolhido (vértice, rótulo ou ponto cotado): ganha o destaque. */
    selecionado?: FonteRef | null;
    /** Texto de "aproxime para editar pontos" no idioma da interface; sai no centro da vista quando há alças demais. */
    mensagem?: string | null;
}
/** A entrada da planta com o modo de edição: a `PlanInput` comum mais o campo opcional (sem ele, o modo está desligado). */
export type PlanInputComEdicao = PlanInput & {
    terrenoEdicao?: TerrenoEdicaoVista | null;
};
/** Janela do mundo (m) que a vista mostra: o limite de 500 alças vale nela. */
export declare function janelaDaVista(v: Viewport): JanelaMundo;
/** Alças e destaques do modo de edição (vazio quando o modo está desligado, o terreno não existe ou é de outro nível). */
export declare function terrenoEdicaoOps(input: PlanInputComEdicao): PlanOps;
