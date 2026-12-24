import type { Body } from './geometry.ts';
import type { IfcFile } from './ifc.ts';
import type { LevelRef } from './levels.ts';
import type { Aviso, Ctx } from './mapping.ts';
import type { StepEntity } from './step.ts';
/**
 * Fallback de tudo que não virou elemento nativo: o produto vira um objeto genérico com a malha triangular.
 * Fica fora de `mapping.ts` para o arquivo não crescer além do limite de linhas do projeto.
 */
/** Entidades que nunca viram objeto: vazios, anotações e a estrutura espacial. */
export declare function isSpatialOrVoid(type: string): boolean;
/** Corpo do produto, lido uma vez (a inferência de níveis e o mapeamento reaproveitam). */
export declare function bodyFor(ctx: Ctx, e: StepEntity): Body;
/** Nível mais próximo abaixo de uma cota `z` (1 cm de folga). */
export declare function levelAt(ctx: Ctx, z: number): LevelRef;
/** Converte o produto em objeto genérico: é o fallback de tudo que não virou elemento nativo. */
export declare function toGeneric(ctx: Ctx, e: StepEntity, body: Body): boolean;
/** Produtos que sobraram entram como genérico; os sem triângulo ficam para o relatório. */
export declare function addGenericObjects(file: IfcFile, ctx: Ctx, aviso?: Aviso): void;
/** Produtos que não entraram nem como genérico (sem triângulo) entram no relatório por classe. */
export declare function countUnhandledProducts(f: IfcFile, report: {
    skipped: Record<string, number>;
}, handled: Set<number>): void;
