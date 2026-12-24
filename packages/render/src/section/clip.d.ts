import * as THREE from 'three';
import type { SectionLine } from '@hestia/engine';
import type { ViewRange } from '@hestia/model';
/**
 * Recorte por plano na GPU (R4, Fase 2.5).
 *
 * Um plano de recorte do three.js mantém o lado em que `dot(normal, p) + constante >= 0`. Aqui os planos nascem da
 * semântica do BIM, sem gerar geometria:
 *
 * - **Desenho do corte/elevação (2D, x = t ao longo da linha, y = cota):** a região de recorte vira quatro planos e o
 *   intervalo de vista vira dois; o desenho inteiro fica na cena e o shader recorta. Trocar a região só reescreve os
 *   valores dos planos (ver `RecorteGpu`).
 * - **Modelo (3D, x/y/z):** a linha do corte vira o plano do observador + o plano de profundidade; a section box vira
 *   seis planos. A geometria do modelo permanece: quem recorta é o material.
 *
 * Quem chama precisa ligar `renderer.localClippingEnabled` (ver `habilitarRecorteLocal`).
 */
/** Retângulo de recorte em (t, z): ao longo da linha e em cota (m). */
export interface RecorteDoDesenho {
    tMin: number;
    tMax: number;
    zMin: number;
    zMax: number;
}
/** Recorte do desenho de uma vista de corte/elevação. */
export interface RecorteDaVista {
    /** Região de recorte em (t, z); ausente = sem recorte lateral. */
    crop?: RecorteDoDesenho;
    /** Intervalo de vista do nível (topo/corte/base/profundidade), em cotas relativas ao nível. */
    viewRange?: Pick<ViewRange, 'top' | 'bottom'>;
    /** Cota do nível dono do intervalo de vista (m). Padrão 0. */
    elevacao?: number;
}
/** Mantém `x >= min`. */
export declare const planoXMin: (min: number) => THREE.Plane;
/** Mantém `x <= max`. */
export declare const planoXMax: (max: number) => THREE.Plane;
/** Mantém `y >= min`. */
export declare const planoYMin: (min: number) => THREE.Plane;
/** Mantém `y <= max`. */
export declare const planoYMax: (max: number) => THREE.Plane;
/** Quatro planos do retângulo de recorte (t, z) do desenho do corte/elevação. */
export declare function planosDoRecorte(r: RecorteDoDesenho): THREE.Plane[];
/** Dois planos do intervalo de vista (base e topo) no desenho, em cotas absolutas. */
export declare function planosDoIntervaloDeVista(range: Pick<ViewRange, 'top' | 'bottom'>, elevacao?: number): THREE.Plane[];
/**
 * Planos do recorte do desenho da vista (crop + intervalo de vista). Sem nada, devolve lista vazia: o chamador não liga
 * o recorte e a imagem é a de sempre.
 */
export declare function planosDaVista(r: RecorteDaVista): THREE.Plane[];
/**
 * Planos do corte/elevação no espaço do modelo: o plano da linha (o que o observador enxerga), o da profundidade da
 * vista e as duas extremidades da linha. A geometria do modelo fica inteira; quem recorta são estes planos.
 *
 * Convenção do motor (`sectionFrame`): `d` é a direção da linha, `n` a normal à esquerda; o que aparece está do lado de
 * `n`, até `depth` metros.
 */
export declare function planosDoCorte(line: SectionLine): THREE.Plane[];
/** Seis planos de uma caixa do modelo (section box): mantém o que está dentro. */
export declare function planosDaCaixa(min: {
    x: number;
    y: number;
    z: number;
}, max: {
    x: number;
    y: number;
    z: number;
}): THREE.Plane[];
/** Planos do intervalo de vista do nível no modelo 3D (base e topo em z absoluto). */
export declare function planosDoIntervaloNoModelo(range: Pick<ViewRange, 'top' | 'bottom'>, elevacao?: number): THREE.Plane[];
/** Liga o recorte por material no renderer (o three só aplica `clippingPlanes` com isto ligado). Devolve o valor anterior. */
export declare function habilitarRecorteLocal(renderer: {
    localClippingEnabled: boolean;
}, ligado?: boolean): boolean;
export interface RecorteAplicado {
    /** Materiais distintos que receberam os planos. */
    materiais: number;
    /** Devolve os planos anteriores de cada material (e desliga o recorte se não havia nenhum). */
    restaurar(): void;
}
/**
 * Aplica os planos a todos os materiais de uma cena/objeto. Materiais compartilhados entram uma vez. A lista é a mesma
 * para todos: para mudar o recorte sem recompilar shader, use `RecorteGpu.atualizar`.
 */
export declare function aplicarPlanosDeRecorte(raiz: THREE.Object3D, planos: readonly THREE.Plane[]): RecorteAplicado;
/**
 * Recorte de uma cena com planos vivos: a lista de planos é a mesma entre quadros, então trocar a região (pan/zoom,
 * crop novo) só reescreve `normal`/`constante` — nenhum material é recompilado, nenhuma geometria é refeita.
 */
export declare class RecorteGpu {
    private planos;
    private aplicado;
    private raiz;
    /** Quantos planos estão ativos (0 = sem recorte). */
    get quantidade(): number;
    /** Materiais que receberam o recorte no último `aplicar`. */
    get materiais(): number;
    /** Cena recortada (null sem recorte). */
    get cena(): THREE.Object3D | null;
    /** Aplica os planos numa cena; para atualizar depois, a lista aplicada é reaproveitada. */
    aplicar(raiz: THREE.Object3D, planos: readonly THREE.Plane[]): void;
    /**
     * Troca os planos sem recompilar os materiais: a lista aplicada é a mesma e só os valores mudam. Serve para o recorte
     * acompanhar a vista/zoom. Devolve `false` se ainda não há recorte aplicado ou se a quantidade de planos mudou (aí é
     * preciso `aplicar` de novo).
     */
    atualizar(planos: readonly THREE.Plane[]): boolean;
    restaurar(): void;
}
/** Ponto do modelo para uma coordenada (t, z) do desenho do corte (para testar e converter o recorte). */
export declare function pontoDoDesenho(line: SectionLine, t: number, z: number): {
    x: number;
    y: number;
    z: number;
};
