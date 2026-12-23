import { arcFromSagitta, arcSample, dist, boxesOverlap, boxOf, intersectSegments, union, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { wallMid } from './wallGeom.ts';
import { ehFamiliaPlacaParametrica, dadosPlacaDoComponente, desenharPlacaPlanta, ehFamiliaPlacaDePlanta, isComponent, vaoDaPortaDaPlaca, matrizDoComponente, isFurniture, isGeneric, wallsOfPlan, type Component, type Id, type Project } from '@hestia/model';
import { caixaLocalDoComponente, pegadaDoComponente, projetarCorposPlanta, resolverComponente, toLocal, wallEndCorners, type ResolucaoFamilia } from '@hestia/engine';
import { cadDrawingIdsInBox as cadBoxIds, cadNear, cadSnapIndexes } from './snapCad.ts';
import { candidatesAt, openingSymbolAt, wallIndexOf } from './pickIndex.ts';
import { furnitureOutline } from './furnitureFootprint.ts';
import { podeSelecionar, type VisibilidadeEnv } from './visibilidade.ts';

export interface Hit {
  id: Id;
  kind: 'wall' | 'door' | 'window';
}

/** Filtro de seleção opcional: sem `env`, as funções puras continuam devolvendo o que sempre devolveram. */
const selecionavel = (env: VisibilidadeEnv | undefined, id: Id, modo: 'clique' | 'caixa'): boolean => !env || podeSelecionar(env, id, modo);

/**
 * Elemento sob o ponto (aberturas têm prioridade sobre a parede que as hospeda). Só as paredes que podem acertar o ponto
 * entram na conta (índice de `pickIndex.ts`); o resultado é o da varredura de todas as paredes, na mesma ordem.
 * Com `env`, o que não se seleciona (oculto ou meio-tom) não é devolvido: a abertura é testada pelo id dela e a parede
 * pelo id da parede.
 */
export function pickAt(p: Project, levelId: Id, at: Vec2, mpp: number, env?: VisibilidadeEnv): Hit | null {
  const tol = 4 * mpp;
  const ix = wallIndexOf(p, levelId);
  const cands = candidatesAt(ix, at, 2 * tol);
  // O vão de qualquer abertura (mesmo de parede mais distante) ganha do desenho: é o alvo mais direto do clique.
  for (const i of cands) {
    const w = ix.walls[i]!;
    const l = toLocal(w.frame, at);
    for (const o of w.opens) {
      if (Math.abs(l.t - o.g.offset) <= o.g.width / 2 + tol && l.s <= w.frame.sHi + tol && l.s >= w.frame.sLo - tol) {
        if (selecionavel(env, o.id, 'clique')) return { id: o.id, kind: o.kind };
      }
    }
  }
  let symbolHit: Hit | null = null;
  let bestWall: { id: Id; d: number } | null = null;
  for (const i of cands) {
    const w = ix.walls[i]!;
    const f = w.frame;
    // O desenho da abertura (folha aberta, arco, projeção, peitoril, batente) também é alvo; a abertura ganha da parede.
    if (!symbolHit) {
      for (const o of w.opens) {
        if (selecionavel(env, o.id, 'clique') && openingSymbolAt(p, f, o, at, tol, mpp)) {
          symbolHit = { id: o.id, kind: o.kind };
          break;
        }
      }
    }
    const l = toLocal(f, at);
    if (l.t < -tol || l.t > f.length + tol) continue;
    const over = l.s > f.sHi ? l.s - f.sHi : l.s < f.sLo ? f.sLo - l.s : 0;
    if (over > tol) continue;
    const d = over + Math.abs(l.s - f.sMid) * 1e-3;
    if (!bestWall || d < bestWall.d) bestWall = { id: w.id, d };
  }
  if (symbolHit) return symbolHit;
  return bestWall && selecionavel(env, bestWall.id, 'clique') ? { id: bestWall.id, kind: 'wall' } : null;
}

export interface Grip {
  wallId: Id;
  /** 'mid' é a alça do meio do arco (muda a flecha). */
  end: 'a' | 'b' | 'mid';
  /** Extremidade do eixo (a linha de locação que a parede move). */
  at: Vec2;
  /**
   * Ponto pegado: a própria extremidade ou um canto visível dela. O arrasto leva este ponto ao destino e o eixo
   * acompanha com o mesmo deslocamento, então pegar o canto que se vê não faz a parede saltar.
   */
  grab: Vec2;
}

/** Alça sob `at` entre as paredes selecionadas: a mais próxima vence (várias selecionadas não escolhem pela ordem). */
export function gripAt(p: Project, ids: Id[], at: Vec2, mpp: number): Grip | null {
  const tol = 9 * mpp;
  let best: (Grip & { d: number }) | null = null;
  const offer = (g: Grip, d: number): void => {
    if (d <= tol && (!best || d < best.d)) best = { ...g, d };
  };
  for (const id of ids) {
    const w = p.elements[id];
    if (!w || w.kind !== 'wall') continue;
    const corners = wallEndCorners(p, w);
    for (const end of ['a', 'b'] as const) {
      const axis = w[end];
      for (const q of [axis, ...corners[end]]) offer({ wallId: id, end, at: axis, grab: q }, dist(q, at));
    }
    if (Math.abs(w.sag) > 1e-6) {
      const m = wallMid(w);
      offer({ wallId: id, end: 'mid', at: m, grab: m }, dist(m, at));
    }
  }
  if (!best) return null;
  const { d: _d, ...grip } = best as Grip & { d: number };
  return grip;
}

/** Tolerância de junção do projeto: a mesma que o motor usa para unir pontas (uma só fonte, J-02). */
export const joinTol = (p: Project): number => p.settings?.joinTolerance ?? 0.02;

/** Comprimento mínimo de parede: abaixo disso a parede some do motor. Arrastar uma ponta até a outra é recusado. */
export const MIN_WALL_LENGTH = 0.01;

/** Paredes (fora de `exclude`) com uma extremidade em `pt`: acompanham o movimento da parede ligada. */
export function connectedEnds(p: Project, levelId: Id, pt: Vec2, exclude: Set<Id>, tol = joinTol(p)): Array<{ wallId: Id; end: 'a' | 'b' }> {
  const out: Array<{ wallId: Id; end: 'a' | 'b' }> = [];
  for (const w of wallsOfPlan(p, levelId)) {
    if (exclude.has(w.id)) continue;
    if (dist(w.a, pt) <= tol) out.push({ wallId: w.id, end: 'a' });
    if (dist(w.b, pt) <= tol) out.push({ wallId: w.id, end: 'b' });
  }
  return out;
}

/**
 * Quem acompanha uma extremidade movida: todas as paredes ligadas nesse nó (canto, T ou nó de 3+), como o Revit
 * mantém a junção. `invert` (Alt) solta só a parede pegada: o nó não acompanha ninguém.
 */
export function followingEnds(p: Project, levelId: Id, pt: Vec2, exclude: Set<Id>, invert = false, tol = joinTol(p)): Array<{ wallId: Id; end: 'a' | 'b' }> {
  return invert ? [] : connectedEnds(p, levelId, pt, exclude, tol);
}

export function idsInBox(p: Project, levelId: Id, a: Vec2, b: Vec2, env?: VisibilidadeEnv): Id[] {
  const box = boxOf([a, b]);
  const crossing = b.x < a.x;
  const inside = (q: Vec2): boolean => q.x >= box.minX && q.x <= box.maxX && q.y >= box.minY && q.y <= box.maxY;
  const corners: Vec2[] = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
  const ids: Id[] = [];
  for (const w of wallsOfPlan(p, levelId)) {
    if (!selecionavel(env, w.id, 'caixa')) continue;
    const arc = arcFromSagitta(w.a, w.b, w.sag);
    const pts = arc ? arcSample(arc, 0, arc.length, 0, 0.05) : [w.a, w.b];
    const bb = boxOf(pts);
    let hit = pts.every(inside);
    if (!hit && crossing && boxesOverlap(bb, box)) {
      hit = pts.some(inside);
      for (let i = 0; !hit && i + 1 < pts.length; i++) {
        const s0 = pts[i]!;
        const s1 = pts[i + 1]!;
        if (corners.some((c, j) => intersectSegments(s0, s1, c, corners[(j + 1) % 4]!) !== null)) hit = true;
      }
    }
    if (hit) ids.push(w.id);
  }
  return ids;
}

/**
 * Desenho CAD importado cujo traço passa a até `tol` do ponto (clique na linha). Desenho com `visible: false` fica de
 * fora: o que não se vê não se seleciona.
 */
export function cadAt(p: Project, levelId: Id, at: Vec2, mpp: number, env?: VisibilidadeEnv): Id | null {
  const id = cadNear(cadSnapIndexes(p, [levelId]), at, 4 * mpp);
  return id && selecionavel(env, id, 'clique') ? id : null;
}

/** Desenhos CAD inteiramente dentro da janela (seleção de janela esquerda→direita). */
export function cadIdsInBox(p: Project, levelId: Id, a: Vec2, b: Vec2, env?: VisibilidadeEnv): Id[] {
  return cadBoxIds(cadSnapIndexes(p, [levelId]), a, b).filter((id) => selecionavel(env, id, 'caixa'));
}

/**
 * Objeto importado sob o ponto: o contorno em planta (hull) guardado no genérico. Aceita o clique na borda com a mesma
 * tolerância do resto da seleção; entre dois objetos sobrepostos vence o de menor área (o mais específico).
 */
export function genericAt(p: Project, levelId: Id, at: Vec2, mpp: number, env?: VisibilidadeEnv): Id | null {
  const tol = 4 * mpp;
  let best: { id: Id; area: number } | null = null;
  for (const e of Object.values(p.elements)) {
    if (!isGeneric(e) || e.levelId !== levelId || !selecionavel(env, e.id, 'clique')) continue;
    const ring = e.outline;
    if (!ring || ring.length < 3) continue;
    if (!insideOrNear(ring, at, tol)) continue;
    const area = Math.abs(ringArea(ring));
    if (!best || area < best.area) best = { id: e.id, area };
  }
  return best?.id ?? null;
}

/**
 * Pegada usada no clique e na caixa (ficha B5). Família sem corpos: exatamente a pegada de sempre. Com corpos, a caixa
 * dos corpos sai e entra a silhueta de B3 (projeção em XY, detalhe médio, como a planta desenha por padrão), para o
 * clique dentro da caixa mas fora do corpo não selecionar a instância.
 */
/**
 * Pegadas já calculadas (ficha N2): a silhueta dos corpos é uma união de triângulos e saía recalculada por componente a CADA movimento do
 * mouse. A pegada só depende da resolução da família (memoizada por `resolverComponente`, mesma referência enquanto família, tipo e
 * valores não mudam) e da posição e orientação da instância; mudar qualquer um dá outra chave, então o cache nunca devolve pegada velha.
 */
interface PegadaEmCache {
  poligonos: MultiPolygon;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
}

const PEGADAS = new WeakMap<ResolucaoFamilia, Map<string, PegadaEmCache>>();
const PEGADAS_PLACA_CLIQUE = new WeakMap<Component, { familias: unknown; aberturas: unknown; entrada: PegadaEmCache }>();

function montarEntradaPegada(poligonos: MultiPolygon): PegadaEmCache {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, area = 0;
  for (const poly of poligonos) {
    const ring = poly[0];
    if (!ring) continue;
    area += Math.abs(ringArea(ring));
    for (const pt of ring) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  return { poligonos, minX, minY, maxX, maxY, area };
}

/** Escala de referência (1:100) do símbolo da placa na planta: o clique e a janela pegam o símbolo desenhado, não só o corpo na parede. */
const ESCALA_REFERENCIA_SIMBOLO_PLACA = 100;

/** Retângulo do símbolo da placa na planta (mundo) na escala de referência; `null` quando o componente não é placa. Em cache pelo desenho. */
function anelDoSimboloDaPlaca(p: Project, c: Component): Vec2[] | null {
  const dados = dadosPlacaDoComponente(p, c);
  if (!dados) return null;
  const vao = vaoDaPortaDaPlaca(p, c);
  const d = desenharPlacaPlanta(c, dados, { escala: ESCALA_REFERENCIA_SIMBOLO_PLACA, numero: 1, simplificada: true, ...(vao === undefined ? {} : { vaoPortaM: vao }) });
  return d.caixa.map(([x, y]) => ({ x, y }));
}

function entradaPegadaParaClique(p: Project, c: Component): PegadaEmCache {
  const familias = p.componentFamilies;
  if (ehFamiliaPlacaDePlanta(familias?.[c.familyId])) {
    const guardadaPlaca = PEGADAS_PLACA_CLIQUE.get(c);
    if (guardadaPlaca && guardadaPlaca.familias === familias && guardadaPlaca.aberturas === p.openingTypes) return guardadaPlaca.entrada;
    const simbolo = anelDoSimboloDaPlaca(p, c);
    const entradaPlaca = montarEntradaPegada([...pegadaDoComponente(p, c), ...(simbolo ? [[simbolo] as MultiPolygon[number]] : [])]);
    PEGADAS_PLACA_CLIQUE.set(c, { familias, aberturas: p.openingTypes, entrada: entradaPlaca });
    return entradaPlaca;
  }
  const res = resolverComponente(p, c);
  const chave = `${c.x},${c.y},${c.z},${c.rotation},${c.mirrored ? 1 : 0},${c.inclinacao?.join(',') ?? ''}`;
  let porChave = PEGADAS.get(res);
  if (!porChave) {
    porChave = new Map();
    PEGADAS.set(res, porChave);
  }
  const guardada = porChave.get(chave);
  if (guardada) return guardada;
  const poligonos = calcularPegadaParaClique(p, c, res);
  const entrada = montarEntradaPegada(poligonos);
  porChave.set(chave, entrada);
  return entrada;
}

function pegadaParaClique(p: Project, c: Component): MultiPolygon {
  return entradaPegadaParaClique(p, c).poligonos;
}

function calcularPegadaParaClique(p: Project, c: Component, res: ResolucaoFamilia): MultiPolygon {
  const corpos = res.corpos ?? [];
  if (corpos.length === 0) return pegadaDoComponente(p, c, res);
  const pecas = pegadaDoComponente(p, c, { ...res, caixaCorpos: null });
  const partes: MultiPolygon[] = pecas.length > 0 ? [pecas] : [];
  // A silhueta já sai no MUNDO: a matriz do componente inclui rotação, espelho e inclinação 3D (B3b).
  for (const poly of projetarCorposPlanta(corpos, 'medium', matrizDoComponente(c))) {
    const anel: Vec2[] = [];
    for (let i = 0; i + 1 < poly.length; i += 2) anel.push({ x: poly[i]!, y: poly[i + 1]! });
    if (anel.length >= 3) partes.push([[anel]]);
  }
  return partes.length === 0 ? [] : union(...partes);
}

interface CaixaComponente { minX: number; minY: number; maxX: number; maxY: number }
const CAIXAS_COMPONENTE = new WeakMap<Component, { familias: unknown; caixa: CaixaComponente }>();
/** Caixa local por resolução: mover/inserir outro componente não obriga a refazer a caixa local da família. */
const CAIXAS_LOCAIS_POR_RESOLUCAO = new WeakMap<ResolucaoFamilia, { caixa: ReturnType<typeof caixaLocalDoComponente> }>();

function caixaLocalEmCache(p: Project, c: Component): ReturnType<typeof caixaLocalDoComponente> {
  // Placa paramétrica: a caixa depende do componente, não só da resolução.
  if (ehFamiliaPlacaParametrica(p.componentFamilies?.[c.familyId])) return caixaLocalDoComponente(p, c);
  const res = resolverComponente(p, c);
  const guardada = CAIXAS_LOCAIS_POR_RESOLUCAO.get(res);
  if (guardada) return guardada.caixa;
  const caixa = caixaLocalDoComponente(p, c);
  CAIXAS_LOCAIS_POR_RESOLUCAO.set(res, { caixa });
  return caixa;
}

/** Caixa em planta do corpo local (peças ou caixa dos corpos), sem calcular a pegada. */
function caixaDoCorpoEmPlanta(p: Project, c: Component): CaixaComponente | null {
  const local = caixaLocalEmCache(p, c);
  if (!local) return null;
  const m = matrizDoComponente(c);
  const g = (i: number): number => m[i] ?? 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const x of [local.min[0], local.max[0]]) {
    for (const y of [local.min[1], local.max[1]]) {
      for (const z of [local.min[2], local.max[2]]) {
        const wx = g(0) * x + g(4) * y + g(8) * z + g(12);
        const wy = g(1) * x + g(5) * y + g(9) * z + g(13);
        if (wx < minX) minX = wx;
        if (wy < minY) minY = wy;
        if (wx > maxX) maxX = wx;
        if (wy > maxY) maxY = wy;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Caixa em planta da instância a partir das peças (sem resolver a face 3D da placa); fallback na pegada para famílias só de corpos. */
function caixaDoComponenteParaPick(p: Project, c: Component): CaixaComponente {
  const familias = p.componentFamilies;
  const guardada = CAIXAS_COMPONENTE.get(c);
  if (guardada && guardada.familias === familias) return guardada.caixa;
  const corpo = caixaDoCorpoEmPlanta(p, c);
  let caixa: CaixaComponente;
  if (ehFamiliaPlacaDePlanta(familias?.[c.familyId])) {
    // Placa: corpo na parede + símbolo desenhado ao lado; a caixa sai das duas geometrias, sem montar a pegada inteira.
    const anel = anelDoSimboloDaPlaca(p, c);
    if (anel && anel.length > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const q of anel) {
        if (q.x < minX) minX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.x > maxX) maxX = q.x;
        if (q.y > maxY) maxY = q.y;
      }
      caixa = corpo
        ? { minX: Math.min(corpo.minX, minX), minY: Math.min(corpo.minY, minY), maxX: Math.max(corpo.maxX, maxX), maxY: Math.max(corpo.maxY, maxY) }
        : { minX, minY, maxX, maxY };
    } else if (corpo) {
      caixa = corpo;
    } else {
      const ent = entradaPegadaParaClique(p, c);
      caixa = { minX: ent.minX, minY: ent.minY, maxX: ent.maxX, maxY: ent.maxY };
    }
  } else if (corpo) {
    caixa = corpo;
  } else {
    const ent = entradaPegadaParaClique(p, c);
    caixa = { minX: ent.minX, minY: ent.minY, maxX: ent.maxX, maxY: ent.maxY };
  }
  CAIXAS_COMPONENTE.set(c, { familias, caixa });
  return caixa;
}

/** Índice espacial em células (m) dos componentes do nível: a consulta de clique/janela não varre todos os componentes. */
const CELULA_COMPONENTE_M = 2;
interface IndiceComponentes { componentes: Component[]; celulas: Map<string, number[]> }
const INDICE_COMPONENTES = new WeakMap<Project, Map<Id, IndiceComponentes>>();
const chaveCelula = (i: number, j: number): string => `${i},${j}`;

function indiceDeComponentes(p: Project, levelId: Id): IndiceComponentes {
  let porNivel = INDICE_COMPONENTES.get(p);
  if (!porNivel) {
    porNivel = new Map();
    INDICE_COMPONENTES.set(p, porNivel);
  }
  const guardado = porNivel.get(levelId);
  if (guardado) return guardado;
  const componentes: Component[] = [];
  const celulas = new Map<string, number[]>();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || e.levelId !== levelId) continue;
    const indice = componentes.length;
    componentes.push(e);
    const c = caixaDoComponenteParaPick(p, e);
    const i0 = Math.floor(c.minX / CELULA_COMPONENTE_M), i1 = Math.floor(c.maxX / CELULA_COMPONENTE_M);
    const j0 = Math.floor(c.minY / CELULA_COMPONENTE_M), j1 = Math.floor(c.maxY / CELULA_COMPONENTE_M);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = chaveCelula(i, j);
        const lista = celulas.get(k);
        if (lista) lista.push(indice);
        else celulas.set(k, [indice]);
      }
    }
  }
  const indice: IndiceComponentes = { componentes, celulas };
  porNivel.set(levelId, indice);
  return indice;
}

function candidatosNasCelulas(ix: IndiceComponentes, minX: number, minY: number, maxX: number, maxY: number): Component[] {
  const i0 = Math.floor(minX / CELULA_COMPONENTE_M), i1 = Math.floor(maxX / CELULA_COMPONENTE_M);
  const j0 = Math.floor(minY / CELULA_COMPONENTE_M), j1 = Math.floor(maxY / CELULA_COMPONENTE_M);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) >= ix.celulas.size) return ix.componentes;
  const vistos = new Set<number>();
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const lista = ix.celulas.get(chaveCelula(i, j));
      if (lista) for (const k of lista) vistos.add(k);
    }
  }
  if (vistos.size === 0) return [];
  return [...vistos].sort((a, b) => a - b).map((k) => ix.componentes[k]!);
}

/**
 * Componente sob o ponto: qualquer anel externo da pegada em planta o contém (com a mesma tolerância de borda da
 * seleção). Entre sobrepostos vence o de menor área, como no objeto genérico. Componentes de outros níveis ficam fora.
 * A consulta espacial limita a pegada exata aos componentes cuja caixa toca o cursor.
 */
export function componentAt(p: Project, levelId: Id, at: Vec2, mpp: number, env?: VisibilidadeEnv): Id | null {
  const tol = 4 * mpp;
  let best: { id: Id; area: number } | null = null;
  const ix = indiceDeComponentes(p, levelId);
  for (const e of candidatosNasCelulas(ix, at.x - tol, at.y - tol, at.x + tol, at.y + tol)) {
    if (!selecionavel(env, e.id, 'clique')) continue;
    const caixa = caixaDoComponenteParaPick(p, e);
    if (at.x < caixa.minX - tol || at.x > caixa.maxX + tol || at.y < caixa.minY - tol || at.y > caixa.maxY + tol) continue;
    const ent = entradaPegadaParaClique(p, e);
    if (at.x < ent.minX - tol || at.x > ent.maxX + tol || at.y < ent.minY - tol || at.y > ent.maxY + tol) continue;
    let hit = false;
    for (const poly of ent.poligonos) {
      const ring = poly[0];
      if (ring && insideOrNear(ring, at, tol)) { hit = true; break; }
    }
    if (!hit) continue;
    if (!best || ent.area < best.area) best = { id: e.id, area: ent.area };
  }
  return best?.id ?? null;
}

/** Componentes cuja pegada está inteira dentro da janela (seleção de janela esquerda→direita). */
export function componentIdsInBox(p: Project, levelId: Id, a: Vec2, b: Vec2, env?: VisibilidadeEnv): Id[] {
  const box = boxOf([a, b]);
  const ids: Id[] = [];
  const ix = indiceDeComponentes(p, levelId);
  for (const e of candidatosNasCelulas(ix, box.minX, box.minY, box.maxX, box.maxY)) {
    if (!selecionavel(env, e.id, 'caixa')) continue;
    const caixa = caixaDoComponenteParaPick(p, e);
    if (caixa.minX < box.minX - 1e-9 || caixa.maxX > box.maxX + 1e-9 || caixa.minY < box.minY - 1e-9 || caixa.maxY > box.maxY + 1e-9) continue;
    const pegada = pegadaParaClique(p, e);
    if (pegada.length === 0) continue;
    const dentro = pegada.every((poly) => {
      const ring = poly[0];
      return !ring || ring.every((q) => q.x >= box.minX && q.x <= box.maxX && q.y >= box.minY && q.y <= box.maxY);
    });
    if (dentro) ids.push(e.id);
  }
  return ids;
}

/** Ray casting + distância às arestas (para o clique na borda contar). */
function insideOrNear(ring: readonly Vec2[], at: Vec2, tol: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > at.y !== b.y > at.y && at.x < ((b.x - a.x) * (at.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / len2));
    if (Math.hypot(at.x - (a.x + t * dx), at.y - (a.y + t * dy)) <= tol) return true;
  }
  return inside;
}

function ringArea(ring: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export {
  pickColumnAt,
  pickBeamAt,
  pickFootingAt,
  pickPileAt,
  columnIdsInBox,
  beamIdsInBox,
  footingIdsInBox,
  pileIdsInBox,
  selectedColumns,
  selectedBeams,
  selectedFootings,
  selectedPiles,
} from './structuralPick.ts';



/**
 * Móvel importado sob o ponto: o contorno em planta (base da caixa do bloco, girada/escalada) na mesma tolerância do
 * resto da seleção; entre dois sobrepostos vence o de menor área.
 */
export function furnitureAt(p: Project, levelId: Id, at: Vec2, mpp: number, env?: VisibilidadeEnv): Id | null {
  const tol = 4 * mpp;
  let best: { id: Id; area: number } | null = null;
  for (const e of Object.values(p.elements)) {
    if (!isFurniture(e) || e.levelId !== levelId || !selecionavel(env, e.id, 'clique')) continue;
    const asset = p.furniture?.assets[e.assetId];
    if (!asset) continue;
    const ring = furnitureOutline(e, asset);
    if (!insideOrNear(ring, at, tol)) continue;
    const area = Math.abs(ringArea(ring));
    if (!best || area < best.area) best = { id: e.id, area };
  }
  return best?.id ?? null;
}
