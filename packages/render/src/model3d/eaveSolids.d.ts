import { type ResolvedRoof } from '@hestia/engine';
import type { Id, Material, Project } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
/** Espessura da testeira (m). */
export declare const FASCIA_THICKNESS = 0.025;
export interface EaveSolids {
    batches: SolidBatch[];
    /** Materiais que não estão em `p.materials` (testeira escurecida): o chamador os consulta por id quando não os acha no projeto. */
    materials: Record<Id, Material>;
}
/**
 * Acabamentos do beiral em 3D (C5), por telhado, ao longo das arestas de beiral (as que descem para fora). Cada aresta
 * gera a sua faixa; as faixas de duas arestas vizinhas se encontram numa esquadria exata (ver `halfAt`), sem fresta nem
 * sobreposição:
 * - testeira (`eave.fascia`): faixa de 2,5 cm junto ao contorno, da face inferior da água para baixo por `fasciaHeight`
 *   (na vertical), no material da camada estrutural escurecido;
 * - calha (`eave.gutter`): U de 10 × 8 cm para fora do contorno, com a borda superior na face inferior da água (segue a
 *   cota do beiral), em alumínio. Nunca passa do plano de uma empena;
 * - forro (`eave.soffit`): placa horizontal de 1 cm sob o beiral, na cota do beiral menos a espessura, com largura
 *   = balanço médio menos a espessura do telhado (gesso).
 * Calha e forro não dependem da testeira. Sem nenhum acabamento, nada é gerado.
 */
export declare function buildEaveSolids(p: Project, roofs: ResolvedRoof[]): EaveSolids;
