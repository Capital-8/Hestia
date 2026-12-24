import { type Ring } from '@hestia/geom';
import { type ResolvedStair, type ResolvedStairRiser } from '@hestia/engine';
import { type SolidBatch } from './solids.ts';
/**
 * Seção do espelho com espessura `t` atrás da linha (para o lado do degrau anterior): a polilinha da linha do espelho
 * seguida da mesma polilinha deslocada. Assim o espelho não invade o degrau de cota superior nem o de baixo.
 */
export declare function riserSlab(s: ResolvedStair, r: ResolvedStairRiser, t: number): Ring;
/**
 * Insere em cada aresta dos anéis os vértices de OUTROS anéis que caem sobre ela (T-junction na planta). Dois corpos que
 * dividem só parte de uma aresta (ex.: o patamar e o degrau vizinho, com a faixa do acabamento no meio) passam a ter
 * arestas idênticas nos trechos em comum, e a parede coplanar entre eles é cancelada em vez de virar face interna com
 * aresta desenhada. O contorno do corpo não muda.
 */
export declare function splitRingEdges(rings: Ring[]): Ring[];
/**
 * Sólidos das escadas (3D), por material (decisão 0011 §1). Lance monolítico (decisão 0012): o corpo são as
 * peças de `stairBody` (degraus, patamares e chegada), cada uma com topo plano e fundo plano ou em rampa; os espelhos
 * são a face de trás das peças, então não há placas. As paredes entre peças vizinhas só existem onde a face está
 * exposta, e os vértices soltos sobre as arestas são inseridos (`extrudeBodies`, `splitTJunctions`). Lance montado:
 * degrau de `z − treadThickness` a `z`; espelho de `riserThickness` atrás da linha; patamar de `landingThickness`.
 * Poste (decisão 0014 §8): degraus soltos (sem espelho) no material do tipo, e o poste central (cilindro de 24 faces) no
 * `postMaterialId`; cada material vai ao seu lote, e cada peça fecha as próprias paredes onde expostas.
 * Erro (`issue` de severidade `error`) não apaga a malha: a geometria dos degraus continua e o erro fica no painel e no
 * validador. Sem degraus (topo ≤ base, `stair-top-not-above`, croqui sem espelhos), sai um corpo-placeholder fino do
 * retângulo do croqui, para a escada continuar visível e selecionável. `arrivalTopOf` dá a cota do topo da chegada de
 * cada escada (`stairArrivalTop`, a face inferior da laje que cobre o último espelho ou o próprio `topZ` quando não há
 * cobertura — a cena sempre passa essa cota). `null` ou sem callback é o recuo padrão antigo (topo − 0,15 m), mantido só
 * para chamadas fora da cena (testes e ferramentas que montam a malha isolada).
 */
export declare function buildStairSolids(stairs: ResolvedStair[], arrivalTopOf?: (s: ResolvedStair) => number | null): SolidBatch[];
