import type { CorpoResolvido, Malha } from '@hestia/engine';
import { type NivelDetalhe3d } from './logica.ts';
/**
 * Um corpo aparece no 3D? `vistas` ausente = todas; com `vistas`, precisa conter `3d`. Corpo vazio é sempre visível (fantasma,
 * como a peça vazia). `detalhe3d` ausente = aparece em todos os níveis; com ele, só nos níveis listados.
 */
export declare function corpoVisivel3d(c: CorpoResolvido, detalhe: NivelDetalhe3d): boolean;
/** Cor (0xRRGGBB) do corpo: vazio → azul do fantasma; `materiais[corpo.material]` quando for "#rrggbb"; senão a cor padrão. */
export declare function corDoCorpo(c: CorpoResolvido, materiais?: Readonly<Record<string, string>>): number;
/**
 * Leva uma malha local (metros) ao mundo: posições por `matriz` (16 números em ordem de coluna, translação em 12..14) mais `elevacao`
 * (m) em Z; normais pela parte 3×3 (a transformação é ortogonal, então a normal gira igual). Quando `matriz` espelha (det < 0), troca
 * dois índices de cada triângulo para as normais continuarem para fora. `pecaDoTriangulo` é copiado sem mudança. Não altera a entrada.
 */
export declare function malhaDoCorpoNoMundo(local: Malha, matriz: readonly number[], elevacao: number): Malha;
/** Esfera de enquadramento (centro e raio, m) da caixa envolvente das malhas; `null` sem vértices. */
export declare function esferaDaMalhaDosCorpos(malhas: readonly Malha[]): {
    centro: [number, number, number];
    raio: number;
} | null;
