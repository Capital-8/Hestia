import { arcFromSagitta, dist } from '@hestia/geom';
import { criarCacheLista, criarCachePorNivel } from './nivelCache.ts';
import { spanTypeOf } from './openingNominal.ts';
import { idCatalogoNeutro } from './migrarIdsCatalogo.ts';
import { profileMax } from './profile.ts';
import { DEFAULT_VIEW_RANGE, type ViewRange } from './viewRange.ts';
import { isOpening, isRamp, isStair, isWall, type Id, type Level, type Opening, type OpeningType, type Project, type Ramp, type Stair, type Wall, type WallType } from './types.ts';

export const getWall = (p: Project, id: Id): Wall | undefined => {
  const e = p.elements[id];
  return isWall(e) ? e : undefined;
};

/**
 * Paredes por nível, agrupadas e ordenadas numa passada e guardadas por objeto de projeto. O motor pergunta as paredes
 * de um nível dezenas de vezes por edição (montagem das cenas do kernel, cotas, junções); uma varredura de todos os
 * elementos por pergunta custava ~30 ms por clique com centenas de tubos no projeto (fase 5, P2). O cache revalida a
 * lista pedida (ver `criarCachePorNivel`): comandos aplicados no mesmo objeto não devolvem a lista antiga.
 */
export const wallsOnLevel = criarCachePorNivel(isWall);

/**
 * Paredes de OUTRO nível cuja faixa nominal de cota (base até o topo mais alto) atravessa o plano de corte da planta de
 * `levelId` (elevação do nível + `viewRange.cut`, borda exata conta como dentro). Uma parede do N1 com o topo no N3
 * cruza o corte do N2: ali ela é cortada como as paredes do N2, embora o dono (`levelId`) continue sendo o N1.
 * Ficam de fora as paredes cuja base ou topo dependem de piso/telhado do próprio nível (`attachBottomToFloor`,
 * `attachTopToRoof`): a cota real delas sai do nível dono e a faixa nominal não vale.
 * O resultado fica em cache por projeto e nível (a planta pergunta a cada movimento do mouse); a lista devolvida é cópia.
 */
const cruzamCorte = new WeakMap<Project, Map<Id, Wall[]>>();
export function wallsCrossingCut(p: Project, levelId: Id): Wall[] {
  let porNivel = cruzamCorte.get(p);
  if (!porNivel) cruzamCorte.set(p, (porNivel = new Map()));
  let lista = porNivel.get(levelId);
  if (!lista) {
    lista = paredesCruzandoOCorte(p, levelId);
    porNivel.set(levelId, lista);
  }
  return [...lista];
}

function paredesCruzandoOCorte(p: Project, levelId: Id): Wall[] {
  if (!p.levels.some((l) => l.id === levelId)) return [];
  const cut = levelElevation(p, levelId) + viewRangeOf(p, levelId).cut;
  const EPS = 1e-9;
  return Object.values(p.elements)
    .filter(isWall)
    .filter((w) => w.levelId !== levelId && w.attachBottomToFloor !== true && w.attachTopToRoof !== true)
    .filter((w) => {
      const base = wallBaseElevation(p, w);
      const top = base + wallMaxHeight(p, w);
      return Math.min(base, top) <= cut + EPS && Math.max(base, top) >= cut - EPS;
    })
    .sort((a, b) => a.order - b.order);
}

/** Paredes que a planta do nível desenha cortadas: as do nível e as de outros níveis que cruzam o plano de corte. */
export const wallsOfPlan = (p: Project, levelId: Id): Wall[] => {
  const cruzam = wallsCrossingCut(p, levelId);
  return cruzam.length === 0 ? wallsOnLevel(p, levelId) : [...wallsOnLevel(p, levelId), ...cruzam].sort((a, b) => a.order - b.order);
};

/**
 * Aberturas de cada parede por snapshot do projeto (o motor é imutável: elemento novo vem com projeto novo). Monta-se
 * numa só passagem; antes, cada chamada varria `p.elements` inteiro (paredes × elementos em cada nível).
 */
const aberturasPorParede = new WeakMap<Project, Map<Id, Opening[]>>();

function aberturasDoProjeto(p: Project): Map<Id, Opening[]> {
  const hit = aberturasPorParede.get(p);
  if (hit) return hit;
  const porParede = new Map<Id, Opening[]>();
  for (const e of Object.values(p.elements)) {
    if (!isOpening(e)) continue;
    const lista = porParede.get(e.hostId);
    if (lista) lista.push(e);
    else porParede.set(e.hostId, [e]);
  }
  aberturasPorParede.set(p, porParede);
  return porParede;
}

/** Aberturas da parede, na ordem do projeto. A lista devolvida é cópia: quem a altera não mexe no índice. */
export const openingsOfWall = (p: Project, wallId: Id): Opening[] => [...(aberturasDoProjeto(p).get(wallId) ?? [])];

export const wallType = (p: Project, w: Wall): WallType => {
  const t = p.wallTypes[w.typeId] ?? p.wallTypes[p.defaults.wallTypeId];
  if (!t) throw new Error(`Tipo de parede ausente: ${w.typeId}`);
  return t;
};

/** Tipo da abertura já normalizado para o VÃO (`width`/`height` = vão, mesmo com `nominalRef` 'leaf'; ver `openingNominal.ts`). */
export const openingType = (p: Project, o: Opening): OpeningType => {
  const t = p.openingTypes[o.typeId];
  if (!t) throw new Error(`Tipo de abertura ausente: ${o.typeId}`);
  return spanTypeOf(t);
};

/** Arco do eixo, ou null se a parede for reta. */
export const wallArc = (w: Wall) => arcFromSagitta(w.a, w.b, w.sag);

/** Comprimento do eixo (comprimento de arco nas paredes curvas). */
export const wallLength = (w: Wall): number => wallArc(w)?.length ?? dist(w.a, w.b);

/**
 * Índice por id de nível, guardado por lista de níveis (`p.levels`). O projeto é imutável e compartilha o mesmo array
 * de níveis entre edições de elementos; a validação por posição confere se a lista mudou no lugar (testes/importadores
 * mutáveis) sem voltar à busca linear. `levelElevation` é chamada dentro dos laços de armaduras e vigas dezenas de
 * milhares de vezes: antes cada chamada percorria `p.levels.find`.
 */
interface NivelNoIndice {
  indice: number;
  nivel: Level;
}

const indicesDeNiveis = new WeakMap<readonly Level[], Map<Id, NivelNoIndice>>();
const estatisticasNiveis = { montagens: 0 };

/** Contadores do índice de níveis (montagens do mapa por id), para testes de fluidez. */
export function estatisticasIndiceNiveis(): { montagens: number } {
  return { ...estatisticasNiveis };
}

export function zerarEstatisticasIndiceNiveis(): void {
  estatisticasNiveis.montagens = 0;
}

function montarIndiceDeNiveis(levels: readonly Level[]): Map<Id, NivelNoIndice> {
  estatisticasNiveis.montagens += 1;
  const mapa = new Map<Id, NivelNoIndice>();
  for (let i = 0; i < levels.length; i++) {
    const nivel = levels[i]!;
    // Como `Array.prototype.find`: em ids repetidos vale a primeira ocorrência.
    if (!mapa.has(nivel.id)) mapa.set(nivel.id, { indice: i, nivel });
  }
  return mapa;
}

function nivelPorId(p: Project, levelId: Id): Level | undefined {
  const levels = p.levels;
  let mapa = indicesDeNiveis.get(levels);
  if (!mapa) {
    mapa = montarIndiceDeNiveis(levels);
    indicesDeNiveis.set(levels, mapa);
  }
  const achado = mapa.get(levelId);
  if (achado && levels[achado.indice] === achado.nivel && achado.nivel.id === levelId) return achado.nivel;
  // Lista alterada no lugar ou id novo: refaz o índice da lista e responde pelo valor atual.
  mapa = montarIndiceDeNiveis(levels);
  indicesDeNiveis.set(levels, mapa);
  return mapa.get(levelId)?.nivel;
}

export const levelElevation = (p: Project, levelId: Id): number => nivelPorId(p, levelId)?.elevation ?? 0;

/** Intervalo de vista do nível; o padrão se o nível não existir. */
export const viewRangeOf = (p: Project, levelId: Id): ViewRange =>
  nivelPorId(p, levelId)?.viewRange ?? { ...DEFAULT_VIEW_RANGE };

/** Campos de cota de uma parede; a candidata de sobreposição também passa por aqui antes de entrar no projeto. */
export type WallElevationInput = Pick<Wall, 'levelId' | 'baseOffset' | 'topLevelId' | 'topOffset' | 'height'>;

export const wallBaseElevation = (p: Project, w: WallElevationInput): number => levelElevation(p, w.levelId) + w.baseOffset;

export function wallTopElevation(p: Project, w: WallElevationInput): number {
  if (w.topLevelId) return levelElevation(p, w.topLevelId) + w.topOffset;
  return wallBaseElevation(p, w) + w.height;
}

export const wallHeight = (p: Project, w: WallElevationInput): number => Math.max(0.01, wallTopElevation(p, w) - wallBaseElevation(p, w));

/** Altura máxima: a do perfil superior, quando há, senão a altura reta. */
export const wallMaxHeight = (p: Project, w: WallElevationInput & Pick<Wall, 'topProfile' | 'sag'>): number =>
  w.topProfile && w.sag === 0 ? profileMax(w.topProfile) : wallHeight(p, w);

export const openingSill = (t: OpeningType, o: Opening): number => o.sillOverride ?? t.sill;

/**
 * Altura efetiva do vão: override da instância quando ele é um número finito e positivo; ausente, nulo, inválido ou não
 * positivo usa a altura do tipo (um override corrompido nunca derruba a geometria).
 */
export const openingHeight = (t: OpeningType, o: Opening): number => {
  const h = o.heightOverride;
  return typeof h === 'number' && Number.isFinite(h) && h > 0 ? h : t.height;
};

/** Quantos elementos usam o tipo de parede. */
/** Paredes por tipo, contadas numa passada e guardadas por objeto de projeto (o navegador pergunta o uso de cada tipo a cada edição). */
const paredesPorTipo = new WeakMap<Project, Map<Id, number>>();
export const wallTypeUsage = (p: Project, typeId: Id): number => {
  let n = paredesPorTipo.get(p);
  if (!n) {
    n = new Map();
    for (const e of Object.values(p.elements)) if (isWall(e)) n.set(e.typeId, (n.get(e.typeId) ?? 0) + 1);
    paredesPorTipo.set(p, n);
  }
  return n.get(typeId) ?? 0;
};

export const materialUsage = (p: Project, materialId: Id): number => {
  let n = 0;
  for (const t of Object.values(p.wallTypes)) for (const l of t.layers) if (l.materialId === materialId) n++;
  for (const t of Object.values(p.openingTypes)) {
    if (t.frameMaterialId === materialId) n++;
    if (t.glassMaterialId === materialId) n++;
  }
  return n;
};

/** Nível de menor elevação estritamente acima do nível dado, ou null (sem nível acima ou nível inexistente). */
export function levelAbove(p: Project, levelId: Id): Level | null {
  const base = nivelPorId(p, levelId);
  if (!base) return null;
  let best: Level | null = null;
  for (const l of p.levels) if (l.elevation > base.elevation && (!best || l.elevation < best.elevation)) best = l;
  return best;
}

/** Nível de topo efetivo da escada: o explícito (topLevelId) ou o imediatamente acima; null se não houver. */
export function stairTopLevel(p: Project, s: Stair): Level | null {
  if (s.topLevelId !== null) return nivelPorId(p, s.topLevelId) ?? null;
  return levelAbove(p, s.levelId);
}

/** Cota absoluta da base da escada: elevação do nível + baseOffset. */
export const stairBaseZ = (p: Project, s: Stair): number => levelElevation(p, s.levelId) + s.baseOffset;

/** Cota absoluta do topo: elevação do nível de topo + topOffset; sem nível de topo, base + height. */
export function stairTopZ(p: Project, s: Stair): number {
  const top = stairTopLevel(p, s);
  return top ? top.elevation + s.topOffset : stairBaseZ(p, s) + s.height;
}

export const stairs = criarCacheLista(isStair);

export const stairsOnLevel = criarCachePorNivel(isStair);

/** Quantas escadas usam o tipo de escada. */
export const stairTypeUsage = (p: Project, typeId: Id): number => stairs(p).filter((s) => s.typeId === typeId).length;

/** Nível de topo efetivo da rampa: o explícito (topLevelId) ou o imediatamente acima; null se não houver. */
export function rampTopLevel(p: Project, r: Ramp): Level | null {
  if (r.topLevelId !== null) return nivelPorId(p, r.topLevelId) ?? null;
  return levelAbove(p, r.levelId);
}

/** Cota absoluta da base da rampa: elevação do nível + baseOffset. */
export const rampBaseZ = (p: Project, r: Ramp): number => levelElevation(p, r.levelId) + r.baseOffset;

/** Cota absoluta do topo: elevação do nível de topo + topOffset; sem nível de topo, base + height. */
export function rampTopZ(p: Project, r: Ramp): number {
  const top = rampTopLevel(p, r);
  return top ? top.elevation + r.topOffset : rampBaseZ(p, r) + r.height;
}

export const ramps = criarCacheLista(isRamp);

export const rampsOnLevel = criarCachePorNivel(isRamp);

/** Quantas rampas usam o tipo de rampa. */
export const rampTypeUsage = (p: Project, typeId: Id): number => ramps(p).filter((r) => idCatalogoNeutro(r.typeId) === idCatalogoNeutro(typeId)).length;
