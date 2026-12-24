import { type Id } from '@hestia/model';
import type { Body } from './geometry.ts';
import type { Ctx } from './mapping.ts';
export declare function hostByGeometry(ctx: Ctx, body: Body): Id | null;
