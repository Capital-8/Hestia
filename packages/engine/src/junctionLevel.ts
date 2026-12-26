import { intersection, multiArea, orientedRect, union, type MultiPolygon } from '@hestia/geom';
import type { Id, Project } from '@hestia/model';
import type { LayerBand, ResolvedLayer, ResolvedWall } from './types.ts';
import { bandPiece, levelCutterSet, type LevelCutters, type SolidPiece } from './junctionNet.ts';
import { resolveJunction, type PlanarPiece, type ResolvedPrism } from './junctionPlanar.ts';
import { despachanteDeJuncao } from './resolveDespacho.ts';
import { analyzeLevelTilt, projetoTemParedeInclinada, type Cunha, type LevelTiltAnalysis, type WallTiltJoin } from './wallTiltJoinLevel.ts';
import { proprioDoNivel, quadrosDaInclinada } from './juncaoInclinadaParceiras.ts';
import { resolveLevel } from './resolve.ts';
import { fontesDoCortador } from './junctionIndex.ts';

/**
 * Junção resolvida de um nível (decisão 0023 §3 e §10, P7b e P7c). Uma função única para planta, corte, 3D e
 * quantitativos: cada camada de piso, de laje e de parede sai com as partes em que ela existe, já recortadas pela
 * camada que a vence (`resolveJunction`). Os níveis adjacentes entram como cortadores (P7c): a laje do nível de cima
 * que atravessa a parede do térreo, e a parede do térreo que sobe até a laje. Sem sobreposição, nada é recortado e o
 * desenho segue o original (`cut` falso).
 */

/** Partes de uma camada depois da junção: planta e faixa de cota (absoluta) em que ela existe. Vazio: camada vencida. */
export interface LayerParts {
  layerIndex: number;
  parts: ResolvedPrism[];
}

/** Piso, laje ou parede com a junção resolvida. `cut` falso: nenhuma camada foi recortada, então vale o desenho original. */
export interface ElementJunction {
  cut: boolean;
  layers: LayerParts[];
  /** União, em planta, das partes de todas as camadas (a região que o elemento ocupa depois do corte). Vazia sem corte. */
  region: MultiPolygon;
}

/**
 * Junção de uma parede: partes resolvidas de cada faixa de cada camada (chave `bandKey`). Faixa ausente, ou parede sem
 * `cut`, vale a faixa inteira (como antes). Faixa com topo inclinado guarda as fatias da envolvente de cota; `slopedBandPieces` as converte nas peças reais.
 */
export interface WallJunction {
  cut: boolean;
  bands: ReadonlyMap<string, ResolvedPrism[]>;
  /** Junção inclinada (F2.4): anéis de camada em z=base e z=topo; só em parede ligada a outra quando há tilt. */
  tilt?: WallTiltJoin;
}

/** Junção do nível: piso e laje pelo id do elemento, paredes pelo id da parede (decisão 0023 §3, F1). */
export interface JunctionLevel {
  levelId: Id;
  elements: ReadonlyMap<Id, ElementJunction>;
  walls: ReadonlyMap<Id, WallJunction>;
  /** Cunhas de transição entre paredes inclinadas em continuação (etapa R); ausente = nenhuma. */
  cunhas?: readonly Cunha[];
}

/** Chave de uma faixa dentro de uma parede: camada e faixa de altura, como vêm de `ResolvedWall`. */
export const bandKey = (layerIndex: number, bandIndex: number): string => `${layerIndex}/${bandIndex}`;

/**
 * Entrada da junção: a peça no plano e a camada de origem. Para piso e laje, `layerIndex` é a camada do elemento; para
 * parede, `wall` leva a parede e a chave da faixa, e `flat` diz se a faixa tem cota constante (recortável).
 */
interface Tagged {
  piece: PlanarPiece;
  layerIndex: number;
  wall?: { id: Id; key: string; flat: boolean };
}

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Peça plana de uma peça de sólido: a faixa de cota é a envolvente dos vértices. Membrana (espessura zero) fica de fora. */
function planarOf(sp: SolidPiece): PlanarPiece | null {
  const meta = sp.meta;
  if (!meta || sp.poly.length === 0) return null;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const poly of sp.poly) {
    for (const ring of poly) {
      for (const v of ring) {
        const [a, b] = sp.span(v);
        z0 = Math.min(z0, a);
        z1 = Math.max(z1, b);
      }
    }
  }
  if (!(z1 - z0 > 1e-9)) return null;
  return { meta: { kind: meta.kind, priority: meta.priority, core: meta.core, ...(meta.explicit ? { explicit: true } : {}), ...(meta.venceParede ? { venceParede: true } : {}) }, poly: sp.poly, z0, z1, owner: meta.owner, ...(sp.external ? { external: true } : {}) };
}

/** Assinatura do conteúdo das peças (camada, faixa, prioridade e contorno): muda quando o nível muda. */
function signature(tagged: readonly Tagged[]): string {
  return tagged
    .map(({ piece: t, layerIndex }) => {
      const poly = t.poly.map((p) => p.map((ring) => ring.map((v) => `${r6(v.x)},${r6(v.y)}`).join(' ')).join('/')).join('#');
      return `${t.external ? 'x' : ''}${t.owner}|${layerIndex}|${t.meta.kind}|${t.meta.priority}|${t.meta.core ? 1 : 0}|${t.meta.explicit ? 1 : 0}${t.meta.venceParede ? 'v' : ''}|${r6(t.z0)}|${r6(t.z1)}|${poly}`;
    })
    .join('\n');
}

/** Cache por nível e por conteúdo (como o circuito de ambientes, decisão 0023 §11): nível não editado = mesmo resultado. */
const TETO_CACHE_JUNCAO = 48;
const levelCache = new Map<Id, { sig: string; value: JunctionLevel; tj: ReadonlyMap<Id, WallTiltJoin> | undefined }>();
function guardarLevelCache(id: Id, entry: { sig: string; value: JunctionLevel; tj: ReadonlyMap<Id, WallTiltJoin> | undefined }): void {
  levelCache.delete(id);
  levelCache.set(id, entry);
  while (levelCache.size > TETO_CACHE_JUNCAO) {
    const first = levelCache.keys().next().value;
    if (first === undefined) break;
    levelCache.delete(first);
  }
}
/** Esvazia o cache de junção por nível e conteúdo; ver `cachesDeConteudo.ts`. */
export function esvaziarCacheDeJuncao(): void {
  levelCache.clear();
  cacheConteudoJuncao.clear();
}
/** Atalho por snapshot imutável: evita reconstruir assinatura e cortadores quando o mesmo nível é consultado de novo. */
const projectLevelCache = new WeakMap<Project, Map<Id, JunctionLevel>>();
/** Atalho por nível por cima do despacho: um passo que não tocou paredes/pisos/lajes do nível reaproveita a junção. */
const projectJunctionCache = new WeakMap<Project, Map<Id, JunctionLevel>>();
const cacheConteudoJuncao = new Map<Id, { fontes: readonly unknown[]; valor: JunctionLevel }>();
function guardarCacheConteudoJuncao(id: Id, entry: { fontes: readonly unknown[]; valor: JunctionLevel }): void {
  cacheConteudoJuncao.delete(id);
  cacheConteudoJuncao.set(id, entry);
  while (cacheConteudoJuncao.size > TETO_CACHE_JUNCAO) {
    const first = cacheConteudoJuncao.keys().next().value;
    if (first === undefined) break;
    cacheConteudoJuncao.delete(first);
  }
}
const estatisticasJuncaoCache = { calculos: 0, acertos: 0 };

/** Contadores do cache de conteúdo da junção: cálculos efetivos e reaproveitamentos por fontes iguais. */
export function estatisticasCacheJuncaoNivel(): { calculos: number; acertos: number } {
  return { ...estatisticasJuncaoCache };
}

export function zerarEstatisticasCacheJuncaoNivel(): void {
  estatisticasJuncaoCache.calculos = 0;
  estatisticasJuncaoCache.acertos = 0;
}

function igualFonteJuncao(x: unknown, y: unknown): boolean {
  if (Object.is(x, y)) return true;
  if (Array.isArray(x) && Array.isArray(y)) {
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (!igualFonteJuncao(x[i], y[i])) return false;
    return true;
  }
  return false;
}

function mesmasFontesJuncao(a: readonly unknown[], b: readonly unknown[]): boolean {
  return igualFonteJuncao(a, b);
}
/** Conteúdo de cortadores compartilhado entre snapshots também compartilha a junção e sua assinatura. */
const cutterSetResultCache = new WeakMap<LevelCutters, { value: JunctionLevel; tj: ReadonlyMap<Id, WallTiltJoin> | undefined }>();

/** Junções inclinadas das paredes do nível (F2.4), ou `undefined` sem parede inclinada. A altura é a resolvida (anexo a piso/telhado). */
function tiltJoinsOfLevel(p: Project, levelId: Id): LevelTiltAnalysis | undefined {
  if (!projetoTemParedeInclinada(p)) return undefined;
  const { q, donas, frames } = quadrosDaInclinada(p, levelId);
  if (!frames.some((f) => f.wall.tilt)) return undefined;
  const walls = resolveLevel(p, levelId).walls;
  const heights = new Map(Object.values(walls).map((w) => [w.wallId, w.height] as const));
  for (const f of frames) if (!heights.has(f.wall.id) && f.z) heights.set(f.wall.id, f.z.top - f.z.z0);
  // `analyzeLevelTilt` guarda o resultado por conteúdo: o Map é o MESMO enquanto as paredes do nível não mudam (identidade serve de chave).
  const an = analyzeLevelTilt(frames, heights, p.settings?.joinTolerance);
  if (q === p) return an;
  return proprioDoNivel(an, frames, donas);
}

/** Junção inclinada (análise por nível, em cache) de uma parede; `undefined` sem parede inclinada no nível ou sem ligação. */
export const juncaoInclinadaDaParede = (p: Project, levelId: Id, wallId: Id): WallTiltJoin | undefined => tiltJoinsOfLevel(p, levelId)?.joins.get(wallId);

/** Cunhas de transição do nível (etapa R); vazio sem parede inclinada. */
export const cunhasDoNivel = (p: Project, levelId: Id): readonly Cunha[] => tiltJoinsOfLevel(p, levelId)?.cunhas ?? [];

/** Volume (metros cúbicos) das partes de uma camada: área em planta vezes a altura de cada parte. */
const volumeOfParts = (parts: readonly ResolvedPrism[]): number => parts.reduce((s, x) => s + multiArea(x.poly) * (x.z1 - x.z0), 0);

/**
 * A camada perdeu volume? Compara o volume antes e depois (tolerância 1e-9 metros cúbicos), não a identidade do polígono: o
 * `difference` que não tira nada devolve geometria nova com a mesma área, e isso não é corte (P7c, `cut` falso).
 */
const lostVolume = (t: PlanarPiece, parts: readonly ResolvedPrism[]): boolean =>
  Math.abs(multiArea(t.poly) * (t.z1 - t.z0) - volumeOfParts(parts)) > 1e-9;

/**
 * Projeto reduzido da junção (`projetoDaJuncao`) -> o projeto inteiro de que saiu. O reduzido é uma cópia rasa com menos níveis, nova a
 * cada nível, e o kernel Rust trabalha sobre o projeto inteiro (uma única cena, enviada uma vez): quem despacha a junção ao Rust troca o
 * reduzido pelo inteiro (a junção do nível é a mesma nos dois, que é a garantia da redução).
 */
export const projetoInteiroDaJuncao = new WeakMap<Project, Project>();

/**
 * Junção resolvida do nível. Pisos, lajes e paredes com camadas recortadas pela de maior prioridade (`resolveJunction`),
 * com os elementos dos níveis adjacentes como cortadores (P7c, só o que cruza a cota). Lajes com caimento ficam de fora,
 * porque a faixa inclinada não se recorta por aproximação plana (quantitativos já integram).
 */
export function junctionLevel(p: Project, levelId: Id): JunctionLevel {
  let porNivel = projectJunctionCache.get(p);
  if (porNivel) {
    const guardada = porNivel.get(levelId);
    if (guardada !== undefined) {
      estatisticasJuncaoCache.acertos += 1;
      return guardada;
    }
  } else {
    porNivel = new Map();
    projectJunctionCache.set(p, porNivel);
  }
  // Inclui os níveis: a cota de um nível vizinho muda o corte de pisos/lajes que alcançam este nível.
  const fontes = [...fontesDoCortador(p, levelId), p.levels];
  const hit = cacheConteudoJuncao.get(levelId);
  if (hit && mesmasFontesJuncao(hit.fontes, fontes)) {
    estatisticasJuncaoCache.acertos += 1;
    cacheConteudoJuncao.delete(levelId);
    cacheConteudoJuncao.set(levelId, hit);
    porNivel.set(levelId, hit.valor);
    return hit.valor;
  }
  estatisticasJuncaoCache.calculos += 1;
  // Fatia B do kernel Rust (0050, B5): o despachante devolve a junção do Rust, no mesmo tipo, ou cai neste TypeScript.
  const d = despachanteDeJuncao();
  const valor = d ? d(p, levelId, () => junctionLevelTs(p, levelId)) : junctionLevelTs(p, levelId);
  guardarCacheConteudoJuncao(levelId, { fontes, valor });
  porNivel.set(levelId, valor);
  return valor;
}

/** O motor TypeScript da junção, sem despacho (a referência do Rust e o retorno de qualquer falha do kernel). */
export function junctionLevelTs(p: Project, levelId: Id): JunctionLevel {
  const exact = projectLevelCache.get(p)?.get(levelId);
  if (exact) return exact;
  const remember = (value: JunctionLevel): JunctionLevel => {
    let byLevel = projectLevelCache.get(p);
    if (!byLevel) {
      byLevel = new Map();
      projectLevelCache.set(p, byLevel);
    }
    byLevel.set(levelId, value);
    return value;
  };
  const cutters = levelCutterSet(p, levelId);
  // Junção inclinada (F2.4): só quando o nível tem parede inclinada; sem ela nada muda (caminho idêntico ao de antes).
  const tiltAnalysis = tiltJoinsOfLevel(p, levelId);
  const tiltJoins = tiltAnalysis?.joins;
  const cutterResult = cutterSetResultCache.get(cutters);
  if (cutterResult && cutterResult.tj === tiltJoins) return remember(cutterResult.value);
  // Cortadores do nível e dos níveis que o alcançam (F1b). Laje com caimento fica de fora da junção.
  const tagged: Tagged[] = [];
  for (const sp of [...cutters.floors, ...cutters.slabs, ...cutters.walls].flatMap((c) => c.pieces)) {
    const meta = sp.meta;
    if (!meta || (meta.kind === 'slab' && !sp.flat)) continue;
    const piece = planarOf(sp);
    if (!piece) continue;
    const layerIndex = meta.layerIndex ?? -1;
    tagged.push(
      meta.kind === 'wall'
        ? { piece, layerIndex, wall: { id: meta.owner, key: bandKey(layerIndex, meta.bandIndex ?? 0), flat: sp.flat } }
        : { piece, layerIndex },
    );
  }

  const sig = signature(tagged);
  const hit = levelCache.get(levelId);
  // As junções inclinadas entram por identidade (o Map é estável enquanto a chave de `tiltJoinsOfLevel` vale).
  if (hit && hit.sig === sig && hit.tj === tiltJoins) {
    cutterSetResultCache.set(cutters, { value: hit.value, tj: tiltJoins });
    return remember(hit.value);
  }

  const res = resolveJunction(tagged.map((t) => t.piece));
  const elements = new Map<Id, ElementJunction>();
  const walls = new Map<Id, { cut: boolean; bands: Map<string, ResolvedPrism[]>; tilt?: WallTiltJoin }>();
  tagged.forEach(({ piece, layerIndex, wall }, i) => {
    const parts = res[i]!;
    // Peça de outro nível só corta (0023 §10, P7c): não faz parte do desenho deste nível.
    if (piece.external) return;
    // Intacta só se o volume sobrou: uma fatia com a mesma forma, mas em cota menor, já foi recortada. Comparar volume
    // pega este caso e o da peça recortada só em altura (P7c, F7), sem depender da identidade do polígono.
    const untouched = !lostVolume(piece, parts);
    if (wall) {
      const wj = walls.get(wall.id) ?? { cut: false, bands: new Map<string, ResolvedPrism[]>() };
      // A faixa inclinada também guarda as partes (fatias da envolvente de cota): o desenho as converte nas peças reais.
      if (!untouched) wj.cut = true;
      wj.bands.set(wall.key, parts);
      walls.set(wall.id, wj);
      return;
    }
    const owner = piece.owner!;
    const el = elements.get(owner) ?? { cut: false, layers: [], region: [] };
    if (!untouched) el.cut = true;
    el.layers.push({ layerIndex, parts });
    elements.set(owner, el);
  });
  for (const el of elements.values()) {
    if (el.cut) el.region = union(...el.layers.flatMap((l) => l.parts.map((x) => x.poly)));
  }
  for (const [id, tilt] of tiltJoins ?? []) {
    const wj = walls.get(id) ?? { cut: false, bands: new Map<string, ResolvedPrism[]>() };
    wj.tilt = tilt;
    walls.set(id, wj);
  }
  const value: JunctionLevel = tiltAnalysis?.cunhas.length ? { levelId, elements, walls, cunhas: tiltAnalysis.cunhas } : { levelId, elements, walls };
  guardarLevelCache(levelId, { sig, value, tj: tiltJoins });
  cutterSetResultCache.set(cutters, { value, tj: tiltJoins });
  return remember(value);
}

/**
 * Região em planta do preenchimento de um piso ou laje (decisões 0023 F7 e 0025). Com corte, é a região resolvida do
 * elemento; quando a camada de topo tem regra explícita de término, é a própria camada (o piso para na face da parede e
 * o resto segue sob ela). Sem corte, é a camada de cima: o término dela vale mesmo sem junção (sem isso, o piso ia até a
 * face de acabamento).
 */
export function fillRegionOf(top: { explicit: boolean; polygon: MultiPolygon }, el?: ElementJunction): MultiPolygon {
  const parts = top.explicit && el?.cut ? el.layers.find((l) => l.layerIndex === 0)?.parts : undefined;
  if (parts) return union(...parts.map((x) => x.poly));
  return el?.cut ? el.region : top.polygon;
}

/**
 * Partes de uma camada para o desenho: as resolvidas quando o elemento foi cortado e a camada está nele; senão `fallback`
 * (a camada inteira, como antes). Membrana e camada sem junção caem no `fallback`.
 */
export function layerPartsOf(el: ElementJunction | undefined, layerIndex: number, fallback: ResolvedPrism[]): ResolvedPrism[] {
  if (!el || !el.cut) return fallback;
  const hit = el.layers.filter((l) => l.layerIndex === layerIndex);
  return hit.length ? hit.flatMap((l) => l.parts) : fallback;
}

/** Tolerância (m) das cotas ao converter as fatias da junção nas peças de uma faixa inclinada. */
const EPS_INCL = 1e-9;

/**
 * Peças reais de uma faixa de topo inclinado depois da junção. A junção recorta a envolvente de cota da faixa (fatias `parts`, cada uma com
 * uma região em planta e um intervalo de cota); aqui cada fatia `[ra, rb]` vira o que de fato existe nela: onde o topo do plano está acima de
 * `rb` a faixa é plana (`ra`..`rb`), onde o topo está entre `ra` e `rb` ela segue inclinada (a partir de `ra`) e onde está abaixo de `ra`
 * não há material. As regiões vêm de tiras perpendiculares ao eixo do plano (a altura só muda ao longo dele). Sem corte (uma fatia com a região
 * inteira), a faixa volta como era.
 */
export function slopedBandPieces(b: LayerBand, parts: readonly ResolvedPrism[], baseZ: number): LayerBand[] {
  const s = b.slope!;
  const area = multiArea(b.poly);
  if (parts.length === 1) {
    const p = parts[0]!;
    if (p.z0 - baseZ <= b.z0 + EPS_INCL && Math.abs(multiArea(p.poly) - area) <= EPS_INCL) return [b];
  }
  const k = (s.h1 - s.h0) / (s.t1 - s.t0);
  const out: LayerBand[] = [];
  for (const p of parts) {
    const ra = Math.max(p.z0 - baseZ, b.z0);
    const rb = Math.min(p.z1 - baseZ, b.z1);
    if (!(rb - ra > EPS_INCL) || p.poly.length === 0) continue;
    // Alcance da região em torno de `o`: as tiras vão de -R a R ao longo do eixo e têm R de meia-largura.
    let R = 1;
    for (const poly of p.poly) for (const ring of poly) for (const v of ring) R = Math.max(R, Math.hypot(v.x - s.o.x, v.y - s.o.y) + 1);
    const tira = (lo: number, hi: number): MultiPolygon => {
      const a = Math.max(lo, -R);
      const c = Math.min(hi, R);
      return c - a > EPS_INCL ? [[orientedRect(s.o.x + (s.d.x * (a + c)) / 2, s.o.y + (s.d.y * (a + c)) / 2, s.d.x, s.d.y, (c - a) / 2, R)]] : [];
    };
    const emitir = (region: MultiPolygon, plana: boolean): void => {
      if (region.length === 0) return;
      const poly = intersection(p.poly, region);
      if (poly.length === 0 || multiArea(poly) <= 1e-12) return;
      out.push(plana ? { z0: ra, z1: rb, poly } : { z0: ra, z1: rb, poly, slope: s });
    };
    if (Math.abs(k) < 1e-12) {
      // topo constante em `h0`
      if (s.h0 >= rb - EPS_INCL) emitir([[orientedRect(s.o.x, s.o.y, s.d.x, s.d.y, R, R)]], true);
      else if (s.h0 > ra + EPS_INCL) emitir([[orientedRect(s.o.x, s.o.y, s.d.x, s.d.y, R, R)]], false);
      continue;
    }
    // posição ao longo do eixo em que o topo vale `z`
    const uEm = (z: number): number => s.t0 + (z - s.h0) / k;
    const uA = uEm(ra);
    const uB = uEm(rb);
    if (k > 0) {
      emitir(tira(uB, R), true);
      emitir(tira(uA, uB), false);
    } else {
      emitir(tira(-R, uB), true);
      emitir(tira(uB, uA), false);
    }
  }
  return out;
}

/**
 * Faixas de uma camada de parede depois da junção com piso e laje, no formato de `LayerBand` (cota relativa à base da
 * parede). Faixa recortada vira as partes que sobram; sem corte, a própria faixa. Corte, 3D e planta usam esta função,
 * e quem desenha funde as faixas depois (`fuseBands`).
 */
export function wallLayerBandsAfterJunction(jl: JunctionLevel | undefined, rw: ResolvedWall, layer: ResolvedLayer): LayerBand[] {
  return layer.bands.flatMap((b, bandIndex) => {
    const parts = wallBandCut(jl, rw.wallId, layer.layerIndex, bandIndex);
    if (!parts) return [b];
    if (b.slope) return slopedBandPieces(b, parts, rw.baseZ);
    return parts.map((x) => ({ z0: x.z0 - rw.baseZ, z1: x.z1 - rw.baseZ, poly: x.poly }));
  });
}

/**
 * Partes de uma faixa de parede para o desenho (planta, corte e 3D): as resolvidas quando a parede foi recortada por piso
 * ou laje; senão `fallback` (a faixa inteira). Faixa com topo inclinado devolve as fatias da envolvente (`wallLayerBandsAfterJunction` as converte).
 */
export function wallBandPartsOf(
  jl: JunctionLevel | undefined,
  wallId: Id,
  layerIndex: number,
  bandIndex: number,
  fallback: ResolvedPrism[],
): ResolvedPrism[] {
  return wallBandCut(jl, wallId, layerIndex, bandIndex) ?? fallback;
}

/** Partes recortadas de uma faixa de parede, ou `undefined` quando a faixa não foi recortada (vale a inteira). */
export function wallBandCut(jl: JunctionLevel | undefined, wallId: Id, layerIndex: number, bandIndex: number): ResolvedPrism[] | undefined {
  const wj = jl?.walls.get(wallId);
  if (!wj || !wj.cut) return undefined;
  return wj.bands.get(bandKey(layerIndex, bandIndex));
}

/** Peças de piso e laje (próprias e de outros níveis) que cortam parede, como entram na junção do nível. */
function pecasNaoParede(p: Project, levelId: Id): PlanarPiece[] {
  const cutters = levelCutterSet(p, levelId);
  const out: PlanarPiece[] = [];
  for (const sp of [...cutters.floors, ...cutters.slabs].flatMap((c) => c.pieces)) {
    const meta = sp.meta;
    if (!meta || (meta.kind === 'slab' && !sp.flat)) continue;
    const piece = planarOf(sp);
    if (piece) out.push(piece);
  }
  return out;
}

/**
 * Junção só de algumas paredes do nível, para a edição de esquadria no 3D: a parede nunca é cortada por outra parede
 * (`pairCuts`), só por piso e laje, então o resultado dela depende apenas das próprias faixas e das peças de piso e laje.
 * `p` é o projeto da junção (o reduzido de `projetoDaJuncao`) em que esses cortadores já estão em cache. O resultado
 * de cada parede é o mesmo que `junctionLevel` daria para ela com as mesmas peças de piso e laje.
 */
export function junctionOfWalls(p: Project, levelId: Id, paredes: readonly ResolvedWall[]): ReadonlyMap<Id, WallJunction> {
  const tagged: Array<{ piece: PlanarPiece; wall: { id: Id; key: string; flat: boolean } }> = [];
  for (const rw of paredes) {
    for (const l of rw.layers) {
      l.bands.forEach((b, bandIndex) => {
        const sp = bandPiece(rw, b, { priority: l.priority, core: l.core, layerIndex: l.layerIndex, bandIndex });
        const piece = sp.meta ? planarOf(sp) : null;
        if (piece) tagged.push({ piece, wall: { id: rw.wallId, key: bandKey(l.layerIndex, bandIndex), flat: sp.flat } });
      });
    }
  }
  const res = resolveJunction([...tagged.map((t) => t.piece), ...pecasNaoParede(p, levelId)]);
  const walls = new Map<Id, { cut: boolean; bands: Map<string, ResolvedPrism[]> }>();
  for (const rw of paredes) walls.set(rw.wallId, { cut: false, bands: new Map() });
  tagged.forEach(({ piece, wall }, i) => {
    const parts = res[i]!;
    const wj = walls.get(wall.id)!;
    if (lostVolume(piece, parts)) wj.cut = true;
    wj.bands.set(wall.key, parts);
  });
  return walls;
}

/**
 * Alguma peça de piso ou laje (do nível ou de outro que o alcança) ocupa a faixa de cota `[z0, z1]` sobre a caixa
 * `[minX, minY, maxX, maxY]`? Se não, mudar uma esquadria nessa faixa não altera o corte de piso ou laje por parede.
 */
export function pisoOuLajeNaFaixa(p: Project, levelId: Id, z0: number, z1: number, caixa: readonly [number, number, number, number]): boolean {
  const eps = 1e-6;
  for (const t of pecasNaoParede(p, levelId)) {
    if (!(Math.min(t.z1, z1) - Math.max(t.z0, z0) > eps)) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const poly of t.poly) for (const ring of poly) for (const v of ring) {
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
    if (maxX >= caixa[0] - eps && minX <= caixa[2] + eps && maxY >= caixa[1] - eps && minY <= caixa[3] + eps) return true;
  }
  return false;
}
