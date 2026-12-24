import { type StepWriter } from './ifcStep.ts';
import { type OpeningShape } from '@hestia/model';
/** Folga por face (m) entre o vazio e as faces da parede. Mesmo valor do cortador de `ifcExport.ts` (`thickness + 0.02`). */
export declare const MARGEM_FACE = 0.01;
export interface OpeningProfileOptions {
    /** Espessura da parede (m), finita e > 0. */
    thickness: number;
    /** Folga por face (m), >= 0. Padrão: 1 cm, para não deixar faces coplanares no CSG. */
    margin?: number;
    /** Erro máximo da corda de arco (m). Padrão: `CHORD_TOL` (1 mm). */
    tol?: number;
}
export interface OpeningProfileIds {
    /** IFCARBITRARYCLOSEDPROFILEDEF do vão. */
    profile: number;
    /** IFCEXTRUDEDAREASOLID do vazio. */
    solid: number;
    /** IFCPRODUCTDEFINITIONSHAPE do corpo do vazio. */
    shape: number;
    /** IFCOPENINGELEMENT. */
    opening: number;
}
/**
 * Escreve em `w` o perfil do vão, o vazio extrudado e o IfcOpeningElement, e devolve os ids criados.
 *
 * Contrato de colocação (a cargo de quem chama):
 * - `placement`: IFCLOCALPLACEMENT do elemento, com eixo X ao longo da parede, Z para cima e origem na base do vão
 *   (peitoril). O eixo Y é normal à parede; a espessura fica centrada em y = 0.
 * - `ctx`: IFCGEOMETRICREPRESENTATIONCONTEXT do modelo.
 *
 * Sem estado global: só escreve em `w`. Mesma entrada, mesmas linhas. Forma inválida lança erro antes de escrever
 * qualquer linha, então `w` não fica com entidades parciais.
 */
export declare function addOpeningProfile(w: StepWriter, ctx: number, placement: number, key: string, name: string, shape: OpeningShape, opts: OpeningProfileOptions): OpeningProfileIds;
