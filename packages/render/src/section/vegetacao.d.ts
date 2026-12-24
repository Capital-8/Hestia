import type { Vec2 } from '@hestia/geom';
import { type SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { type SimboloPlanta2d } from '../vegetacao/catalogo.ts';
/**
 * Silhueta da planta no corte e na elevação: geometria simplificada em coordenadas `(t, z)` do plano da vista, com a
 * altura real (do pé ao topo) e o diâmetro real da copa. A mesma geometria vai para a tela/prancha (docs do render) e
 * para o DXF do corte (o app lê esta função), como o terreno e os componentes.
 */
export interface SilhuetaPlantaCorte {
    id: string;
    /** Dono para Hide in View: o id da planta ou o id do espalhamento que a gerou. */
    donoId: Id;
    origem: 'planta' | 'espalhamento';
    especieId: string;
    cor: string;
    altura: number;
    copa: number;
    base: number;
    /** Posição ao longo da linha de corte (m). */
    t: number;
    /** Distância ao plano de corte (m): a ordem de pintura é do mais longe ao mais perto. */
    depth: number;
    /** Anéis fechados em `(t, z)`: copa e tronco simplificados. */
    aneis: Vec2[][];
    /** Traços abertos em `(t, z)`. */
    tracos: Vec2[][];
}
/**
 * Geometria da silhueta por tipo de símbolo da espécie. A caixa é exata: `y` de `base` a `base + altura` e `x` de
 * `t - copa / 2` a `t + copa / 2`, sem inflar o diâmetro nem a altura.
 */
export declare function silhuetaPlantaGeom(simbolo: SimboloPlanta2d, t: number, base: number, altura: number, copa: number): {
    aneis: Vec2[][];
    tracos: Vec2[][];
};
/** Plantas visíveis na vista de corte/elevação, já projetadas em `(t, z)` e com a silhueta de cada espécie. */
export declare function silhuetasPlantaNoCorte(p: Project, s: SectionResult, hidden?: ReadonlySet<Id>): SilhuetaPlantaCorte[];
