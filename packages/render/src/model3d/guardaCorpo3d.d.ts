import type { MalhaGuardaCorpo } from '@hestia/engine';
import type { Id } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
/**
 * Sólidos 3D dos guarda-corpos (decisão 0055): a malha vem pronta do kernel (`guarda_malha`, sólidos fechados e orientados para fora) e aqui só vira
 * `SolidBatch` da categoria `railing`, um lote por material, com a faixa de índices de cada guarda-corpo (picking, realce, ocultar e isolar).
 * Normais por face (a malha do Rust compartilha vértices; o sombreado de ferragem pede arestas vivas).
 */
export declare function buildGuardaCorpoSolids(malhas: readonly MalhaGuardaCorpo[], visivel?: (guardaId: Id) => boolean): SolidBatch[];
