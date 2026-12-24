import { junctionLevel, type ResolvedFloor, type ResolvedRamp, type ResolvedRoof, type ResolvedRoom, type ResolvedSlab, type ResolvedStair } from '@hestia/engine';
import { type Id, type Opening, type Project, type Wall } from '@hestia/model';
/** Valor de `calcula` para o projeto e a chave; a primeira chamada calcula e as seguintes reaproveitam. */
export declare function memoDoProjeto<T>(p: Project, chave: string, calcula: () => T): T;
export declare const pisosDoNivel: (p: Project, levelId: Id) => ResolvedFloor[];
export declare const lajesDoNivel: (p: Project, levelId: Id) => ResolvedSlab[];
export declare const telhadosDoNivel: (p: Project, levelId: Id) => ResolvedRoof[];
export declare const ambientesDoNivel: (p: Project, levelId: Id) => ResolvedRoom[];
export declare const escadasDoNivel: (p: Project, levelId: Id) => ResolvedStair[];
export declare const rampasDoNivel: (p: Project, levelId: Id) => ResolvedRamp[];
export declare const juncaoDoNivel: (p: Project, levelId: Id) => ReturnType<typeof junctionLevel>;
export declare const paredesDoNivel: (p: Project, levelId: Id) => Wall[];
/** Aberturas que hospedam a parede `wallId`: o mesmo que `openingsOfWall(p, wallId)`, sem varrer o projeto a cada parede. */
export declare function aberturasDaParede(p: Project, wallId: Id): Opening[];
