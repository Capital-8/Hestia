import { boxOf, dist, mid, type Box, type Vec2 } from '@hestia/geom';
import { refitStairToHeight, type SectionOrigin, type SectionResult } from '@hestia/engine';
import {
  beamElevationSpan,
  beamTypeMap,
  briseResolvido,
  ceilingTypeThickness,
  columnElevationSpan,
  floorTypeThickness,
  isBeam,
  isBrise,
  isCeiling,
  isColumn,
  isFloor,
  isRamp,
  isRoof,
  isSlab,
  isStair,
  isWall,
  levelElevation,
  rampBaseZ,
  rampMaxSlope,
  rampTopLevel,
  rampTopZ,
  slabTypeThickness,
  stairBaseZ,
  stairTopLevel,
  stairTopZ,
  wallBaseElevation,
  wallTopElevation,
  type Command,
  type Element,
  type Id,
  type Project,
  type Ramp,
  type Stair,
} from '@hestia/model';

/**
 * Alças de altura da vista de corte/elevação: topo e base dos elementos selecionados, mais as alças do perfil do
 * telhado (beiral, cumeeira e inclinação) e as do desnível da escada/rampa. Todas trabalham na cota absoluta `z` do
 * desenho `(t, z)` e devolvem um COMANDO (o arraste inteiro é um passo de desfazer); a interface só liga o ponteiro.
 *
 * A regra de vínculo é a mesma do painel de Propriedades: o que está preso a nível/perfil/telhado/alvo não é arrastado
 * às cegas — a alça responde `locked` e a barra de status explica. O snap da cota é para os níveis existentes e, fora
 * deles, para múltiplos de 5 cm.
 */

export type SectionHeightTarget = 'wall' | 'column' | 'beam' | 'brise' | 'floor' | 'slab' | 'ceiling' | 'roof' | 'stair' | 'ramp';
export type SectionHeightGripKind = 'base' | 'top' | 'roof-eave' | 'roof-ridge' | 'roof-slope';

export interface SectionHeightGrip {
  id: Id;
  target: SectionHeightTarget;
  kind: SectionHeightGripKind;
  /** Ponto da alça em `(t, z)`. */
  at: Vec2;
  /** Cota da alça (absoluta). */
  z: number;
  /** Telhado: cotas do perfil e distância em planta entre beiral e cumeeira, para a inclinação. */
  roof?: { eaveZ: number; ridgeZ: number; run: number };
}

export type SectionHeightReason = 'ok' | 'no-change' | 'locked' | 'min' | 'roof-shape';

/** Observação não bloqueante do arraste (o comando é aplicado e a barra de status avisa). */
export interface SectionHeightNotice {
  code: 'ramp-over-slope';
  /** Inclinação resultante (fração). */
  slope: number;
  /** Máximo aceito pelo tipo da rampa (fração). */
  max: number;
}

export interface SectionHeightResult {
  command: Command | null;
  /** Cota já arredondada ao milímetro (a mesma que a prévia mostra). */
  z: number;
  reason: SectionHeightReason;
  /** Aviso a mostrar depois de aplicar o comando (ex.: rampa acima do limite do tipo). */
  notice?: SectionHeightNotice;
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
const round1 = (v: number): number => Math.round(v * 10) / 10;
const EPS = 1e-6;
/** Percentual máximo aceito pelo modelo (validateRoofs). */
const ROOF_MAX_PERCENT = 300;
/** Passo do snap de cota fora dos níveis (m). */
export const COTA_PASSO = 0.05;

/** Origem do corte pertence ao elemento? */
function origemDoElemento(origin: SectionOrigin, id: Id): boolean {
  return origin.wallId === id || origin.columnId === id || origin.beamId === id || origin.briseId === id || origin.floorId === id || origin.slabId === id || origin.ceilingId === id || origin.roofId === id || origin.stairId === id || origin.rampId === id;
}

/** Caixa visível (t, z) do elemento no resultado do corte/elevação; null quando ele não aparece. */
export function caixaVisivelNoCorte(result: SectionResult, id: Id): Box | null {
  const pontos: Vec2[] = [];
  const add = (polys: SectionResult['cut'][number]['polygons']): void => {
    for (const poly of polys) for (const ring of poly) for (const p of ring) pontos.push(p);
  };
  for (const r of result.cut) {
    if (r.parts?.length) {
      for (const part of r.parts) if (origemDoElemento(part.origin, id)) add(part.polygons);
    } else if (r.sources.some((o) => origemDoElemento(o, id))) add(r.polygons);
  }
  for (const b of result.beyond) if (origemDoElemento(b, id)) add(b.polygons);
  if (pontos.length === 0) return null;
  const b = boxOf(pontos);
  return Number.isFinite(b.minX) && Number.isFinite(b.minY) && Number.isFinite(b.maxX) && Number.isFinite(b.maxY) ? b : null;
}

/** Faixa vertical efetiva do elemento (base e topo absolutos), ou null quando o kind não tem alça de altura. */
function faixaDoElemento(p: Project, e: Element): { z0: number; z1: number } | null {
  if (isWall(e)) return { z0: wallBaseElevation(p, e), z1: wallTopElevation(p, e) };
  if (isColumn(e)) { const s = columnElevationSpan(p, e); return { z0: s.z0, z1: s.z1 }; }
  if (isBeam(e)) { const s = beamElevationSpan(p, e); return { z0: s.z0, z1: s.z1 }; }
  if (isBrise(e)) { const r = briseResolvido(p, e); return { z0: r.baseZ, z1: r.topoZ }; }
  if (isFloor(e)) { const top = levelElevation(p, e.levelId) + e.heightOffset; return { z0: top - floorTypeThickness(p.floorTypes[e.typeId]!), z1: top }; }
  if (isSlab(e)) { const top = levelElevation(p, e.levelId) + e.heightOffset; return { z0: top - slabTypeThickness(p.slabTypes[e.typeId]!), z1: top }; }
  if (isCeiling(e)) { const top = levelElevation(p, e.levelId) + e.heightOffset; return { z0: top - ceilingTypeThickness(p.ceilingTypes[e.typeId]!), z1: top }; }
  if (isRoof(e)) { const top = levelElevation(p, e.levelId) + e.heightOffset; return { z0: top, z1: top }; }
  if (isStair(e)) return { z0: stairBaseZ(p, e), z1: stairTopZ(p, e) };
  if (isRamp(e)) return { z0: rampBaseZ(p, e), z1: rampTopZ(p, e) };
  return null;
}

const alvoDoElemento = (e: Element): SectionHeightTarget | null => {
  if (isWall(e)) return 'wall';
  if (isColumn(e)) return 'column';
  if (isBeam(e)) return 'beam';
  if (isBrise(e)) return 'brise';
  if (isFloor(e)) return 'floor';
  if (isSlab(e)) return 'slab';
  if (isCeiling(e)) return 'ceiling';
  if (isRoof(e)) return 'roof';
  if (isStair(e)) return 'stair';
  if (isRamp(e)) return 'ramp';
  return null;
};

/** Meio do lado de menor/maior cota das arestas do telhado, se a vista as tiver. */
function meioDaAresta(pontos: Vec2[]): Vec2 | null {
  if (pontos.length === 0) return null;
  return { x: (Math.min(...pontos.map((q) => q.x)) + Math.max(...pontos.map((q) => q.x))) / 2, y: (Math.min(...pontos.map((q) => q.y)) + Math.max(...pontos.map((q) => q.y))) / 2 };
}

/** Alças do telhado no perfil desenhado: beiral (cota mais baixa), cumeeira (mais alta) e inclinação entre elas. */
function alcasDoTelhado(result: SectionResult, id: Id, caixa: Box): SectionHeightGrip[] {
  const arestas = (result.roofEdges ?? []).filter((e) => e.roofId === id);
  const beiral = arestas.filter((e) => e.kind === 'eave');
  const cumeeira = arestas.filter((e) => e.kind === 'ridge');
  const pontoBaixo = meioDaAresta(beiral.flatMap((e) => [e.a, e.b])) ?? { x: (caixa.minX + caixa.maxX) / 2, y: caixa.minY };
  const pontoAlto = meioDaAresta(cumeeira.flatMap((e) => [e.a, e.b])) ?? { x: (caixa.minX + caixa.maxX) / 2, y: caixa.maxY };
  const eaveZ = pontoBaixo.y;
  const ridgeZ = Math.max(eaveZ, pontoAlto.y);
  const run = Math.abs(pontoAlto.x - pontoBaixo.x);
  const perfil = { eaveZ, ridgeZ, run };
  return [
    { id, target: 'roof', kind: 'roof-eave', at: pontoBaixo, z: eaveZ, roof: perfil },
    { id, target: 'roof', kind: 'roof-ridge', at: pontoAlto, z: ridgeZ, roof: perfil },
    { id, target: 'roof', kind: 'roof-slope', at: { x: (pontoBaixo.x + pontoAlto.x) / 2, y: (eaveZ + ridgeZ) / 2 }, z: (eaveZ + ridgeZ) / 2, roof: perfil },
  ];
}

/**
 * Alças de altura dos elementos selecionados. Só entram kinds com cota própria e que aparecem no resultado (oculto
 * não tem alça). Telhado usa beiral/cumeeira/inclinação; escada e rampa usam base/topo.
 */
export function sectionHeightGrips(p: Project, result: SectionResult, ids: readonly Id[]): SectionHeightGrip[] {
  const out: SectionHeightGrip[] = [];
  const vistos = new Set<Id>();
  for (const id of ids) {
    if (vistos.has(id)) continue;
    vistos.add(id);
    const e = p.elements[id];
    if (!e) continue;
    const target = alvoDoElemento(e);
    const caixa = caixaVisivelNoCorte(result, id);
    if (!target || !caixa) continue;
    if (target === 'roof') {
      out.push(...alcasDoTelhado(result, id, caixa));
      continue;
    }
    const faixa = faixaDoElemento(p, e);
    if (!faixa) continue;
    const t = (caixa.minX + caixa.maxX) / 2;
    out.push({ id, target, kind: 'base', at: { x: t, y: faixa.z0 }, z: faixa.z0 });
    out.push({ id, target, kind: 'top', at: { x: t, y: faixa.z1 }, z: faixa.z1 });
  }
  return out;
}

/** Alça mais próxima do ponto (t, z) dentro da tolerância; empate fica com a ordem de `sectionHeightGrips`. */
export function pickSectionHeightGrip(grips: readonly SectionHeightGrip[], point: Vec2, tolerance: number): SectionHeightGrip | null {
  const tol = Math.max(0, tolerance);
  let best: SectionHeightGrip | null = null;
  let bestD = Infinity;
  for (const g of grips) {
    const d = Math.hypot(point.x - g.at.x, point.y - g.at.y);
    if (d <= tol && d < bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}

/**
 * Cota do arraste com snap: primeiro o nível existente mais próximo (dentro da tolerância em metros), depois um
 * múltiplo de 5 cm. Devolve a cota no milímetro.
 */
export function cotaComSnapNoCorte(p: Project, z: number, tolM = 0.05): number {
  const tol = Math.max(0.005, Math.min(0.2, tolM));
  let melhor = Number.NaN;
  let dist = Infinity;
  for (const l of p.levels) {
    const d = Math.abs(l.elevation - z);
    if (d <= tol && d < dist) { melhor = l.elevation; dist = d; }
  }
  if (Number.isFinite(melhor)) return round3(melhor);
  return round3(Math.round(z / COTA_PASSO) * COTA_PASSO);
}

/** Espessura efetiva de piso, laje e forro (a base fica uma espessura abaixo do topo). */
function espessuraDoElemento(p: Project, e: Element): number {
  if (isFloor(e)) return floorTypeThickness(p.floorTypes[e.typeId]!);
  if (isSlab(e)) return slabTypeThickness(p.slabTypes[e.typeId]!);
  if (isCeiling(e)) return ceilingTypeThickness(p.ceilingTypes[e.typeId]!);
  return 0;
}

const semComando = (z: number, reason: SectionHeightReason): SectionHeightResult => ({ command: null, z, reason });

/**
 * Reajuste do croqui da escada pela MESMA regra do painel de níveis/propriedades: o desnível novo recalcula o número
 * de espelhos e o espelho/piso (`refitStairToHeight`, decisão 0041). Os componentes vão no mesmo comando da altura,
 * então o arraste inteiro continua sendo um passo de desfazer. `fixed` mantém o croqui, como no painel.
 */
function comReajusteDaEscada(p: Project, e: Stair, patch: Partial<Stair>): Partial<Stair> {
  const proxima: Stair = { ...e, ...patch };
  const fit = refitStairToHeight(p, proxima);
  if (fit.components) patch.components = fit.components;
  if (fit.freePath) patch.freePath = fit.freePath;
  if (fit.manualLandings) patch.manualLandings = fit.manualLandings;
  return patch;
}

/** Comprimento horizontal dos lances da rampa (a mesma conta de `ResolvedRamp.flightsLength`: espelho inicial→final). */
function comprimentoDosLancesDaRampa(r: Ramp): number {
  let total = 0;
  for (const c of r.components) {
    if (c.kind !== 'run') continue;
    const first = c.risers[0];
    const last = c.risers[c.risers.length - 1];
    if (first && last) total += dist(mid(first.a, first.b), mid(last.a, last.b));
  }
  return total;
}

/** Inclinação resultante da rampa (fração) e o limite do tipo, quando há; o limite é o mesmo do painel. */
function inclinacaoDaRampa(p: Project, r: Ramp): { slope: number; max: number | null } {
  const run = comprimentoDosLancesDaRampa(r);
  const slope = run > EPS ? (rampTopZ(p, r) - rampBaseZ(p, r)) / run : 0;
  const tipo = p.rampTypes[r.typeId];
  return { slope: round6(slope), max: tipo ? rampMaxSlope(tipo) : null };
}

/**
 * Comando da alça arrastada até a cota `z` (absoluta). Puro: só lê o projeto e devolve o comando (ou o motivo de não
 * alterar). A interface executa o comando — um passo de desfazer.
 */
export function sectionHeightCommand(p: Project, grip: SectionHeightGrip, z: number): SectionHeightResult {
  const alvo = round3(z);
  const e = p.elements[grip.id];
  if (!e) return semComando(alvo, 'no-change');
  const atual = faixaDoElemento(p, e);
  if (!atual) return semComando(alvo, 'no-change');

  if (grip.target === 'wall' && isWall(e)) {
    if (grip.kind === 'top') {
      if (e.topLevelId || e.topProfile || e.attachTopToFloor || e.attachTopToRoof || e.attachTopToCeilingId) return semComando(alvo, 'locked');
      const height = round3(alvo - wallBaseElevation(p, e));
      if (height < 0.01) return semComando(alvo, 'min');
      return { command: { type: 'updateElements', ids: [e.id], patch: { height } }, z: alvo, reason: 'ok' };
    }
    if (e.attachBottomToFloor || e.attachTopToFloor || e.attachTopToRoof || e.topProfile) return semComando(alvo, 'locked');
    const height = round3(wallTopElevation(p, e) - alvo);
    if (height < 0.01) return semComando(alvo, 'min');
    return { command: { type: 'updateElements', ids: [e.id], patch: { baseOffset: round3(alvo - levelElevation(p, e.levelId)), height } }, z: alvo, reason: 'ok' };
  }

  if (grip.target === 'column' && isColumn(e)) {
    if (grip.kind === 'top') {
      if (e.attachTopToFloor || e.attachTopToRoof) return semComando(alvo, 'locked');
      if (e.topLevelId) {
        return { command: { type: 'updateElements', ids: [e.id], patch: { topOffset: round3(alvo - levelElevation(p, e.topLevelId)) } }, z: alvo, reason: 'ok' };
      }
      const height = round3(alvo - atual.z0);
      if (height < 0.05) return semComando(alvo, 'min');
      return { command: { type: 'updateElements', ids: [e.id], patch: { height } }, z: alvo, reason: 'ok' };
    }
    if (e.attachBottomToFloor) return semComando(alvo, 'locked');
    if (atual.z1 - alvo < 0.05) return semComando(alvo, 'min');
    const patch = e.topLevelId ? { baseOffset: round3(alvo - levelElevation(p, e.levelId)) } : { baseOffset: round3(alvo - levelElevation(p, e.levelId)), height: round3(atual.z1 - alvo) };
    return { command: { type: 'updateElements', ids: [e.id], patch }, z: alvo, reason: 'ok' };
  }

  if (grip.target === 'beam' && isBeam(e)) {
    const depth = beamTypeMap(p)[e.typeId]?.depth ?? 0.4;
    const zOffset = grip.kind === 'top' ? alvo - levelElevation(p, e.levelId) : alvo + depth - levelElevation(p, e.levelId);
    if (Math.abs(round3(zOffset) - e.zOffset) < EPS) return semComando(alvo, 'no-change');
    return { command: { type: 'updateElements', ids: [e.id], patch: { zOffset: round3(zOffset) } }, z: alvo, reason: 'ok' };
  }

  if (grip.target === 'brise' && isBrise(e)) {
    if (grip.kind === 'top') {
      const altura = round3(alvo - atual.z0);
      if (altura < 0.05) return semComando(alvo, 'min');
      if (Math.abs(altura - (atual.z1 - atual.z0)) < EPS) return semComando(alvo, 'no-change');
      return { command: { type: 'updateBrise', id: e.id, patch: { altura } }, z: alvo, reason: 'ok' };
    }
    const altura = round3(atual.z1 - alvo);
    if (altura < 0.05) return semComando(alvo, 'min');
    const cotaBase = round3(alvo - levelElevation(p, e.levelId));
    if (Math.abs(cotaBase - e.cotaBase) < EPS && Math.abs(altura - (atual.z1 - atual.z0)) < EPS) return semComando(alvo, 'no-change');
    return { command: { type: 'updateBrise', id: e.id, patch: { cotaBase, altura } }, z: alvo, reason: 'ok' };
  }

  if ((grip.target === 'floor' || grip.target === 'slab' || grip.target === 'ceiling') && (isFloor(e) || isSlab(e) || isCeiling(e))) {
    const top = levelElevation(p, e.levelId) + e.heightOffset;
    const espessura = espessuraDoElemento(p, e);
    const heightOffset = grip.kind === 'top' ? alvo - levelElevation(p, e.levelId) : alvo + espessura - levelElevation(p, e.levelId);
    if (Math.abs(round3(heightOffset) - e.heightOffset) < EPS) return semComando(alvo, 'no-change');
    // A base nunca passa do topo (o topo é a face de cima do elemento).
    if (grip.kind === 'base' && alvo > top - 0.01) return semComando(alvo, 'min');
    return { command: { type: 'updateElements', ids: [e.id], patch: { heightOffset: round3(heightOffset) } }, z: alvo, reason: 'ok' };
  }

  if ((grip.target === 'stair' || grip.target === 'ramp') && (isStair(e) || isRamp(e))) {
    const nivelDaCota = p.levels.find((l) => Math.abs(l.elevation - alvo) <= EPS) ?? null;
    const topo = isStair(e) ? stairTopLevel(p, e) : rampTopLevel(p, e);
    let patch: Partial<Stair> | Partial<Ramp>;
    if (grip.kind === 'base') {
      if (alvo >= atual.z1 - 0.01) return semComando(alvo, 'min');
      // Sem nível de topo efetivo (nem automático), a altura guarda o topo; com ele, o topo vem do nível.
      const altura = topo ? {} : { height: round3(atual.z1 - alvo) };
      patch = nivelDaCota
        ? { levelId: nivelDaCota.id, baseOffset: 0, ...altura }
        : { baseOffset: round3(alvo - levelElevation(p, e.levelId)), ...altura };
    } else {
      if (alvo <= atual.z0 + 0.01) return semComando(alvo, 'min');
      patch = nivelDaCota
        ? { topLevelId: nivelDaCota.id, topOffset: 0 }
        : topo
          ? { topOffset: round3(alvo - topo.elevation) }
          : { height: round3(alvo - atual.z0) };
    }
    if (isStair(e)) {
      const comEscada = comReajusteDaEscada(p, e, patch as Partial<Stair>);
      return { command: { type: 'updateElements', ids: [e.id], patch: comEscada }, z: alvo, reason: 'ok' };
    }
    // Rampa: a inclinação é derivada do desnível; no modo 'slope' o alvo do painel acompanha. Acima do limite do tipo
    // (a mesma tabela usada pelo painel), o comando ainda é aplicado e o resultado traz o aviso para a barra de status.
    const proxima: Ramp = { ...e, ...(patch as Partial<Ramp>) };
    const { slope, max } = inclinacaoDaRampa(p, proxima);
    if (e.inputMode === 'slope' && slope > 0) (patch as Partial<Ramp>).slopeTarget = slope;
    const notice: SectionHeightNotice | undefined = max !== null && slope > max + EPS ? { code: 'ramp-over-slope', slope, max } : undefined;
    return { command: { type: 'updateElements', ids: [e.id], patch }, z: alvo, reason: 'ok', ...(notice ? { notice } : {}) };
  }

  if (grip.target === 'roof' && isRoof(e)) {
    const perfil = grip.roof;
    if (!perfil || perfil.run < 0.05) return semComando(alvo, 'min');
    if (grip.kind === 'roof-eave') {
      const heightOffset = round3(e.heightOffset + (alvo - perfil.eaveZ));
      if (Math.abs(heightOffset - e.heightOffset) < EPS) return semComando(alvo, 'no-change');
      return { command: { type: 'updateElements', ids: [e.id], patch: { heightOffset } }, z: alvo, reason: 'ok' };
    }
    if (e.shape !== 'shed' && e.shape !== 'gable' && e.shape !== 'hip') return semComando(alvo, 'roof-shape');
    const subida = Math.max(0, alvo - perfil.eaveZ);
    const run = grip.kind === 'roof-slope' ? perfil.run / 2 : perfil.run;
    const percent = Math.min(ROOF_MAX_PERCENT, Math.max(1, round1((subida / run) * 100)));
    if (Math.abs(percent - e.slopePercent) < 0.05) return semComando(alvo, 'no-change');
    return { command: { type: 'updateElements', ids: [e.id], patch: { slopePercent: percent } }, z: alvo, reason: 'ok' };
  }

  return semComando(alvo, 'no-change');
}
