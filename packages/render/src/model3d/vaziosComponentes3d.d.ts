import type { Id, Project } from '@hestia/model';
import { type ResolvedWall } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
export interface VazioComponenteParede {
    componenteId: Id;
    corpoId: string;
    /** Parede hóspede do vínculo, quando existe (evita comparar o vão com outras paredes). */
    hospedeiroId?: Id;
    /** Retângulo em planta no mundo (m), cantos em ordem anti-horária. */
    plano: readonly Vec2[];
    /** Faixa vertical no mundo (m, cota absoluta). */
    z0: number;
    z1: number;
}
/** Vãos de componentes hospedados que abrem a parede no nível dado (m, mundo). Cache pelo projeto/elementos. */
export declare function vaziosDeComponentesNoNivel(p: Project, levelId: Id): VazioComponenteParede[];
/** Vãos do nível que pertencem à parede (pelo vínculo do hóspede ou, na falta dele, por sobreposição em planta). */
export declare function vaziosDaParede(rw: ResolvedWall, vazios: readonly VazioComponenteParede[]): VazioComponenteParede[];
