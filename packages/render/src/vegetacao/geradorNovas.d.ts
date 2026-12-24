import type { EspecieVegetacao } from './catalogoTipos.ts';
import { type GeometriaMalhaVegetacao } from './geradorBase.ts';
import { type Lod } from './geradorNovasBase.ts';
export declare function ehEspecieNova(id: string): boolean;
export declare function buildNovaLod(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: Lod, floracao: number): GeometriaMalhaVegetacao;
