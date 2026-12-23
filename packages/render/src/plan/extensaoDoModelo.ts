import { planFootprint } from './stairs.ts';
import { bordaDeReserva } from './terreno.ts';
import { pontosDaMassaEmPlanta } from './massa.ts';
import { pegadaDoComponente, resolveRampOne, resolveStairOne } from '@hestia/engine';
import {
  beamPolygon,
  brisePontosExtensao,
  columnPolygon,
  findBeamType,
  findColumnType,
  findFootingType,
  findPileType,
  footingPolygon,
  pilePolygon,
  furnitureBounds,
  isOpening,
  isRamp,
  poolOutline,
  poolTypeOf,
  isStair,
  isWall,
  type Element,
  type Id,
  type Project,
} from '@hestia/model';
import type { MultiPolygon, Vec2 } from '@hestia/geom';

/**
 * EXTENSÃO DO MODELO (contrato de ferramentas, regra 3): a caixa em planta (metros) que envolve TUDO o que aparece nas
 * vistas de elevação e de corte, de qualquer tipo de elemento. É a fonte única dos limites da elevação de edifício, do
 * "enquadrar tudo" da planta e das pranchas: ninguém mais calcula caixa só com paredes.
 *
 * `COLETORES` é um `Record<Element['kind'], ...>`: um kind novo em `Element` sem linha aqui não compila. Cada linha diz se
 * o kind entra na extensão (`entra: true`, com a função que devolve os pontos dele em planta) ou, com o motivo escrito,
 * por que não entra (hoje: o que o desenho de elevação ainda não mostra).
 */
export interface CaixaPlano {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

type Pontos = Vec2[];

interface Coletor<E extends Element> {
  /** Entra na extensão? Falso exige `motivo`. */
  entra: boolean;
  motivo?: string;
  /** Pontos do elemento em planta (metros); o contexto resolve o que precisa do projeto. */
  pontos: (e: E, p: Project) => Pontos;
}

/** O elemento de um kind (a esquadria tem dois kinds num só tipo, então `Extract` pelo discriminante não serve). */
type Do<K extends Element['kind']> = Element extends infer E ? (E extends Element ? (K extends E['kind'] ? E : never) : never) : never;
type Coletores = { [K in Element['kind']]: Coletor<Do<K>> };

const nenhum = (): Pontos => [];

const pontosDeMulti = (m: MultiPolygon): Pontos => m.flatMap((poly) => poly.flat());

/** Pontos da parede: extremos e o meio do arco (a flecha `sag` fica à esquerda de a→b). */
function pontosDaParede(w: Do<'wall'>): Pontos {
  if (!w.sag) return [w.a, w.b];
  const dx = w.b.x - w.a.x;
  const dy = w.b.y - w.a.y;
  const len = Math.hypot(dx, dy) || 1;
  return [w.a, w.b, { x: (w.a.x + w.b.x) / 2 - (dy / len) * w.sag, y: (w.a.y + w.b.y) / 2 + (dx / len) * w.sag }];
}

/** Pegada da escada em planta (degraus mais chegada), a mesma da seleção; vazia se a escada não resolve. */
function pontosDaEscada(p: Project, id: Id): Pontos {
  const s = p.elements[id];
  if (!isStair(s)) return [];
  const r = resolveStairOne(p, s);
  return r ? pontosDeMulti(planFootprint(r)) : [];
}

function pontosDaRampa(p: Project, id: Id): Pontos {
  const r0 = p.elements[id];
  if (!isRamp(r0)) return [];
  const r = resolveRampOne(p, r0);
  return r ? pontosDeMulti(r.footprint) : [];
}

const COLETORES: Coletores = {
  wall: { entra: true, pontos: pontosDaParede },
  // A esquadria mora na parede (o vão nasce sobre o eixo dela): entra com o centro do vão, que a parede já cobre.
  door: { entra: true, pontos: (e, p) => pontosDaAbertura(e, p) },
  window: { entra: true, pontos: (e, p) => pontosDaAbertura(e, p) },
  floor: { entra: true, pontos: (e) => e.boundary },
  slab: { entra: true, pontos: (e) => e.boundary },
  ceiling: { entra: true, pontos: (e) => e.boundary },
  roof: { entra: true, pontos: (e) => e.boundary },
  stair: { entra: true, pontos: (e, p) => pontosDaEscada(p, e.id) },
  ramp: { entra: true, pontos: (e, p) => pontosDaRampa(p, e.id) },
  pool: { entra: true, pontos: (e, p) => poolOutline(e, poolTypeOf(p.poolTypes, e.typeId)) },
  railing: {
    entra: true,
    pontos: (e, p) => {
      const h = e.hospedeiro;
      // Manual: o caminho traçado. Em escada e rampa, o caminho vem do hospedeiro (a pegada dele já cobre o guarda-corpo).
      if (h.tipo === 'manual') return h.caminho;
      return h.tipo === 'escada' ? pontosDaEscada(p, h.escadaId) : pontosDaRampa(p, h.rampaId);
    },
  },
  // Terreno e região (ficha V2): entram pela planta (a borda do modelo, ou a envoltória das fontes; o contorno da região).
  terrain: { entra: true, pontos: (e) => bordaDeReserva(e) },
  terrainRegion: { entra: true, pontos: (e) => e.contorno },
  lot: { entra: false, motivo: 'lote não aparece em corte nem em elevação', pontos: nenhum },
  // A massa entra com os contornos de todas as seções e cópias (a caixa do envelope, sem o kernel): é o que a planta e o corte mostram.
  mass: { entra: true, pontos: (e) => pontosDaMassaEmPlanta(e) },
  room: { entra: false, motivo: 'O ambiente é só uma área de planta (derivada das paredes); não tem desenho em corte nem em elevação.', pontos: nenhum },
  generic: {
    entra: false,
    motivo: 'TODO: o objeto importado (viga, pilar, mobiliário) é uma malha 3D; o corte e a elevação ainda não projetam a malha, então não há o que enquadrar.',
    pontos: nenhum,
  },
  cad: { entra: false, motivo: 'O desenho CAD importado é só de planta (traços 2D); não aparece em corte nem em elevação.', pontos: nenhum },
  column: { entra: true, pontos: (e, p) => columnPolygon(e, findColumnType(p, e.typeId)) },
  beam: { entra: true, pontos: (e, p) => beamPolygon(e, findBeamType(p, e.typeId)) },
  brise: { entra: true, pontos: (e, p) => brisePontosExtensao(p, e) },
  // Vegetação (0.3.0): a planta entra pela caixa da copa; o espalhamento, pela caixa do traçado mais o raio; a trepadeira, pelo eixo da parede.
  planta: { entra: true, pontos: (e) => caixaDePontos([e.at], e.copa / 2) },
  espalhamento: { entra: true, pontos: (e) => caixaDePontos(e.tracado, e.forma === 'regiao' ? 0 : e.raio) },
  trepadeira: { entra: true, pontos: (e, p) => { const w = p.elements[e.hostId]; return isWall(w) ? [w.a, w.b] : []; } },
  footing: { entra: true, pontos: (e, p) => footingPolygon(e, findFootingType(p, e.typeId)) },
  pile: { entra: true, pontos: (e, p) => pilePolygon(e, findPileType(p, e.typeId)) },
  // O móvel entra pela pegada em planta (as peças dele aparecem no corte e na elevação).
  component: { entra: true, pontos: (e, p) => pontosDeMulti(pegadaDoComponente(p, e)) },
  // O móvel importado entra pela caixa da malha em planta (a planta desenha o contorno dela; corte e elevação ainda não projetam a malha).
  furniture: { entra: true, pontos: (e, p) => pontosDoMovel(e, p) },
};

/** Quatro cantos da caixa dos pontos, afastada de `folga` (m). */
function caixaDePontos(pts: readonly { x: number; y: number }[], folga: number): Pontos {
  if (pts.length === 0) return [];
  const x0 = Math.min(...pts.map((q) => q.x)) - folga;
  const x1 = Math.max(...pts.map((q) => q.x)) + folga;
  const y0 = Math.min(...pts.map((q) => q.y)) - folga;
  const y1 = Math.max(...pts.map((q) => q.y)) + folga;
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

function pontosDoMovel(e: Do<'furniture'>, p: Project): Pontos {
  const asset = p.furniture?.assets[e.assetId];
  if (!asset) return [];
  const { min, max } = furnitureBounds(e, asset);
  return [{ x: min[0], y: min[1] }, { x: max[0], y: max[1] }];
}

function pontosDaAbertura(e: Do<'door'> | Do<'window'>, p: Project): Pontos {
  const host = p.elements[e.hostId];
  if (!isWall(host)) return [];
  const dx = host.b.x - host.a.x;
  const dy = host.b.y - host.a.y;
  const len = Math.hypot(dx, dy) || 1;
  return [{ x: host.a.x + (dx / len) * e.offset, y: host.a.y + (dy / len) * e.offset }];
}

/** Os kinds que entram na extensão e os que não entram (com o motivo), para o teste-guarda e para a documentação. */
export const KINDS_NA_EXTENSAO: Readonly<Record<Element['kind'], { entra: boolean; motivo?: string }>> = Object.fromEntries(
  Object.entries(COLETORES).map(([k, c]) => [k, { entra: c.entra, ...(c.motivo ? { motivo: c.motivo } : {}) }]),
) as Record<Element['kind'], { entra: boolean; motivo?: string }>;

/** Kinds do sítio (não são a obra): o terreno e suas regiões. O lote já não entra na extensão. */
export const KINDS_DO_TERRENO: ReadonlySet<Element['kind']> = new Set<Element['kind']>(['terrain', 'terrainRegion', 'lot']);

/** O elemento faz parte da obra (entra na extensão e não é terreno, região de terreno nem lote)? */
export const ehDaObra = (e: Element): boolean => KINDS_NA_EXTENSAO[e.kind].entra && !KINDS_DO_TERRENO.has(e.kind);

/** Nível do elemento: o próprio; a esquadria herda o da parede anfitriã. Sem nível conhecido, undefined. */
function nivelDe(e: Element, p: Project): Id | undefined {
  if (isOpening(e)) {
    const host = p.elements[e.hostId];
    return isWall(host) ? host.levelId : undefined;
  }
  return e.levelId;
}

/** Pontos em planta de tudo o que entra na extensão (do nível dado, ou do modelo inteiro sem nível). */
export function pontosDaExtensao(p: Project, levelId?: Id, soObra = false): Pontos {
  const pts: Pontos = [];
  for (const e of Object.values(p.elements)) {
    if (levelId !== undefined && nivelDe(e, p) !== levelId) continue;
    if (soObra && KINDS_DO_TERRENO.has(e.kind)) continue;
    const c = COLETORES[e.kind] as Coletor<Element>;
    if (c.entra) pts.push(...c.pontos(e, p));
  }
  return pts;
}

/**
 * Memória da caixa por projeto imutável e chave (modelo/obra + nível): o preparo de pranchas e a moldura pedem a mesma
 * extensão várias vezes, e percorrer todos os elementos (com escadas/componentes resolvidos) custa caro. A cópia
 * devolvida isola quem chama de alterar o valor guardado.
 */
const EXTENSAO_CACHE = new WeakMap<Project, Map<string, CaixaPlano | null>>();

function caixaDaExtensao(p: Project, levelId: Id | undefined, soObra: boolean): CaixaPlano | null {
  const chave = `${soObra ? 'obra' : 'modelo'}:${levelId ?? ''}`;
  let porChave = EXTENSAO_CACHE.get(p);
  if (porChave?.has(chave)) {
    const guardada = porChave.get(chave) ?? null;
    return guardada ? { ...guardada } : null;
  }
  const caixa = caixaDosPontos(pontosDaExtensao(p, levelId, soObra));
  if (!porChave) {
    porChave = new Map();
    EXTENSAO_CACHE.set(p, porChave);
  }
  porChave.set(chave, caixa);
  return caixa ? { ...caixa } : null;
}

/**
 * Caixa em planta (m, sem folga) de TODOS os elementos que aparecem em corte e elevação: paredes, esquadrias, pisos,
 * lajes, forros, telhados, escadas, rampas e guarda-corpos. Com `levelId`, só os daquele nível; sem ele, o modelo todo.
 * Null quando nada entra (modelo ou nível sem elemento desenhável).
 */
export function extensaoDoModelo(p: Project, levelId?: Id): CaixaPlano | null {
  return caixaDaExtensao(p, levelId, false);
}

/**
 * Caixa em planta (m, sem folga) só da OBRA: como `extensaoDoModelo`, mas sem terreno, regiões de terreno e lotes (o que
 * é sítio, não edifício). É a base das elevações automáticas. Null sem nenhum elemento da obra.
 */
export function extensaoDaObra(p: Project, levelId?: Id): CaixaPlano | null {
  return caixaDaExtensao(p, levelId, true);
}

function caixaDosPontos(pts: Pontos): CaixaPlano | null {
  if (!pts.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const q of pts) {
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    if (q.x < minX) minX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.x > maxX) maxX = q.x;
    if (q.y > maxY) maxY = q.y;
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}
