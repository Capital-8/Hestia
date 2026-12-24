import type { Ring, Vec2 } from '@hestia/geom';
import { type HatchFamilyResolved, type HatchKind, type TamanhoPeca } from '@hestia/model';
/** Tipo do traço gerado: reta ou trecho (`line`), ponto do padrão (`point`, `a` = `b`) e traço grosso (`thick`). */
export type HatchStroke = 'line' | 'point' | 'thick';
/**
 * Gerador ÚNICO dos traços de hachura (planta em CPU, folha, miniaturas e cortes esquemáticos): a família `f` com o passo
 * base `p`, recortada aos anéis pela regra par-ímpar (furos ficam vazios). Mesma conta do fragment shader.
 */
export declare function familyStrokes(rings: ReadonlyArray<Ring>, f: HatchFamilyResolved, p: number, emit: (a: Vec2, b: Vec2, kind: HatchStroke) => void): void;
/** Padrão denso (muitas famílias ou com pontos): abaixo do passo mínimo legível vale o tom médio. */
export declare function hatchIsDense(kind: HatchKind, tamanho?: TamanhoPeca): boolean;
