import { type Polygon, type Vec2 } from '@hestia/geom';
import { type ResolvedRoof } from '@hestia/engine';
/** Trecho de aresta em planta. */
export type Trecho = [Vec2, Vec2];
/**
 * Trechos da aresta p→q da água `k` (sentido anti-horário, normal para fora à direita) que NÃO encostam em outra água de
 * mesma superfície: só neles vai a parede vertical. A aresta é partida onde as águas vizinhas têm vértice (junção em T:
 * uma água de um lado, duas do outro), e cada pedaço é decidido pelo seu meio: do outro lado há água com a mesma cota nos
 * dois extremos do pedaço e no meio. Degrau de cota continua com parede. Vazio = a aresta toda é emenda.
 */
export declare function trechosSemEmenda(r: ResolvedRoof, k: number): (p: Vec2, q: Vec2) => Trecho[];
/**
 * Emenda entre águas do mesmo telhado: a aresta p→q (sentido anti-horário, normal para fora à direita) da água `k` que
 * encosta em outra água com a mesma cota é interna ao telhado. Sua parede vertical some das faces e, com as arestas da vista
 * ligadas, vira um raio entre facetas (arco amostrado em muitos lados). Degrau de cota continua com parede. Devolve o
 * predicado sobre a aresta inteira (só é emenda se nenhum trecho dela ficar descoberto).
 */
export declare function emendaDaAgua(r: ResolvedRoof, k: number): (p: Vec2, q: Vec2) => boolean;
/**
 * Polígono da água `k` com os vértices das águas vizinhas que caem sobre as suas arestas (junção em T): as duas águas passam
 * a repartir os mesmos vértices na aresta comum, sem fresta na malha. A forma não muda (o vértice entra sobre a aresta).
 */
export declare function poligonoSoldado(r: ResolvedRoof, k: number, poly: Polygon): Polygon;
