import type { Vec2 } from '@hestia/geom';
import { type Project } from '@hestia/model';
import { Pincel } from './pincel.ts';
import type { ContextoLaje } from './laje.ts';
/** Furos da laje no quadro local (lista de anéis). */
export declare function furosDaLaje(c: ContextoLaje): Vec2[][];
/** Ponto dentro do pano real da laje: contorno menos furos (nunca a caixa envolvente). */
export declare function pontoDentroDaLaje(c: ContextoLaje, q: Vec2): boolean;
/** Centro de área do pano real (contorno menos furos), garantido dentro dele. */
export declare function centroDaLaje(c: ContextoLaje): Vec2;
/** Escadas do modelo que abrem o furo `furoLocal` desta laje (casam pegada no mesmo nível de topo ou de partida). */
export declare function escadasNoVao(project: Project, c: ContextoLaje, furoLocal: readonly Vec2[]): string[];
/** Texto do vão: nome do furo e, quando há escada no modelo, a marca dela. */
export declare function rotuloDoVao(project: Project, c: ContextoLaje, furoLocal: readonly Vec2[], lang: ContextoLaje['base']['lang']): string;
/** Desenha os furos do pano (vazios) e identifica o vão no centro de cada um. */
export declare function desenharFurosDaLaje(project: Project, c: ContextoLaje, p: Pincel, map?: (q: Vec2) => Vec2, opts?: {
    preencher?: boolean;
}): void;
