import * as THREE from 'three';
import type { Viewport } from '../viewport.ts';
import type { FillOp, PlanDrawList, StrokeOp } from './types.ts';
export { PlanFrame, planFrameUpdateOf, sameView } from './planFrame.ts';
/**
 * Camadas da cena da planta, na ordem de desenho: preenchimentos da geometria, da seleção, do hover, da camada viva e da
 * sobreposição provisória; a grade; e os traços das mesmas camadas. Cada uma tem o seu grupo e as suas malhas: refazer a
 * seleção, o hover ou o cursor não toca as outras.
 */
export type PlanSlot = 'fillsBase' | 'fillsSel' | 'fillsHover' | 'fillsLive' | 'fillsOver' | 'grid' | 'strokesGuarda' | 'strokesBase' | 'strokesSel' | 'strokesHover' | 'strokesLive' | 'strokesOver';
export declare const PLAN_SLOTS: readonly PlanSlot[];
/** Cena ortográfica 2D: consome as camadas de desenho neutras e as transforma em malhas na GPU. */
export declare class PlanScene {
    readonly scene: THREE.Scene;
    readonly camera: THREE.OrthographicCamera;
    /** Zoom da vista, compartilhado por todos os materiais: trocá-lo não refaz a geometria. */
    private readonly uZoom;
    private camadas;
    private mats;
    constructor();
    /**
     * Todo material é transparente (mesmo opaco): o three.js desenha os opacos antes dos transparentes, e isso poria a hachura
     * por cima das paredes, que vêm depois na lista. Com tudo transparente, a ordem é a da lista (`renderOrder`),
     * como no CPU (decisão 0015 §2.4).
     */
    private materialDo;
    private materialPreenchimento;
    /** Material de traço: a espessura e o tracejado saem do shader, com o zoom compartilhado (`uZoom`). */
    private materialTraco;
    private materialTracoMarcador;
    private materialBanda;
    private materialPreenchimentoMarcador;
    private materialHachura;
    setViewport(v: Viewport): void;
    setBackground(color: string): void;
    /**
     * Refaz uma camada: preenchimentos (com a hachura procedural), traços, faixas e marcadores. A espessura dos traços, a
     * hachura e os marcadores usam o zoom corrente no shader, então `v` só atualiza o uniform. Listas vazias limpam a camada.
     * Só a camada indicada é tocada; as malhas e os buffers que já existem são reaproveitados.
     */
    setSlot(slot: PlanSlot, fills: FillOp[], strokes: StrokeOp[], v: Viewport): void;
    /** Lista de desenho inteira (fundo, preenchimentos e traços) numa só troca: as camadas de sobreposição e grade ficam vazias. */
    setDrawList(dl: PlanDrawList, v: Viewport): void;
    dispose(): void;
}
