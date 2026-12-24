import { type ArmaduraDetailPart, type ElementoEstrutural, type Project } from '@hestia/model';
import { type DesenhoDetalhe } from './armaduraDetailComum.ts';
export declare function desenhoDoElemento(p: Project, el: ElementoEstrutural, part: ArmaduraDetailPart, scale: number): DesenhoDetalhe | null;
