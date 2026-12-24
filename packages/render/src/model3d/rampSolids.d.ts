import { type ResolvedRamp } from '@hestia/engine';
import { type SolidBatch } from './solids.ts';
/**
 * Sólidos das rampas (3D): um lote por material do tipo, com a categoria própria `ramp` (ocultar a escada não oculta a
 * rampa; adendo 2 do ADR 0060). Cada peça de `rampBody` (lance com topo inclinado e fundo paralelo; patamar plano) é um
 * prisma entre os dois planos; as paredes saem das arestas do anel anti-horário. Rampa com erro não gera malha.
 */
export declare function buildRampSolids(ramps: ResolvedRamp[]): SolidBatch[];
