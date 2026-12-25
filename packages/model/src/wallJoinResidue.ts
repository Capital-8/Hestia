import { dist, type Vec2 } from '@hestia/geom';
import type { Command } from './commands.ts';
import { changesWallEnds } from './hostedOffset.ts';
import { lerOriginalElements, obterIndiceElementos } from './indiceElementosComando.ts';
import { wallBaseElevation, wallTopElevation, wallType } from './queries.ts';
import { isWall, type Id, type Project, type Wall } from './types.ts';
import { wallThicknessOf } from './wallType.ts';
import { DEFAULT_JOIN } from './wall.ts';

/** Resíduo de junção: a ponta que perde o parceiro volta ao padrão (butt) no mesmo passo de desfazer do comando. */
export type EndsSnapshot = Map<Id, { a: Vec2; b: Vec2; levelId: Id }>;

/** O comando (ou algum filho de um lote) pode mover pontas de parede. */
export function movesWallEnds(c: Command): boolean {
  switch (c.type) {
    case 'setWallEnds': return true;
    case 'transform': return true;
    case 'updateElements': return changesWallEnds(c.patch as Partial<Wall>);
    case 'batch': return c.commands.some(movesWallEnds);
    default: return false;
  }
}

function coletarIdsParedeAlvo(c: Command, out: Set<Id>): boolean {
  switch (c.type) {
    case 'setWallEnds':
      out.add(c.id);
      return true;
    case 'transform':
      if (c.copy?.idMap) return true;
      for (const id of c.ids) out.add(id);
      return true;
    case 'updateElements':
      if (changesWallEnds(c.patch as Partial<Wall>)) for (const id of c.ids) out.add(id);
      return true;
    case 'batch':
      for (const sub of c.commands) if (!coletarIdsParedeAlvo(sub, out)) return false;
      return true;
    default:
      return true;
  }
}

export function snapshotEnds(p: Project, c?: Command): EndsSnapshot {
  const s: EndsSnapshot = new Map();
  const orig = lerOriginalElements(p);
  if (c) {
    const alvos = new Set<Id>();
    if (coletarIdsParedeAlvo(c, alvos)) {
      for (const id of alvos) {
        const e = orig[id];
        if (isWall(e)) s.set(e.id, { a: { ...e.a }, b: { ...e.b }, levelId: e.levelId });
      }
      return s;
    }
  }
  for (const e of Object.values(orig)) if (isWall(e)) s.set(e.id, { a: { ...e.a }, b: { ...e.b }, levelId: e.levelId });
  return s;
}

/**
 * Mesma faixa de junção: o mesmo nível, ou outro nível cuja faixa de altura nominal (base..topo) se sobrepõe à da parede
 * de forma ESTRITA (encostar topo com base não une). O model não vê a cota resolvida do engine: vale a nominal.
 */
function sameBand(p: Project, w: Wall, v: Wall): boolean {
  if (v.levelId === w.levelId) return true;
  const [wb, wt] = [wallBaseElevation(p, w), wallTopElevation(p, w)];
  const [vb, vt] = [wallBaseElevation(p, v), wallTopElevation(p, v)];
  return Math.max(Math.min(wb, wt), Math.min(vb, vt)) < Math.min(Math.max(wb, wt), Math.max(vb, vt)) - 1e-9;
}

/** Há outra parede do nível (ou de outro nível na mesma faixa de altura) com uma ponta no ponto (tolerância de junção, mais meia espessura dela: canto desenhado pela face). */
function hasPartner(p: Project, w: Wall, o: Vec2, walls: Wall[], tol: number): boolean {
  for (const v of walls) {
    if (v.id === w.id) continue;
    const reach = tol + wallThicknessOf(wallType(p, v)) / 2;
    if (dist(v.a, o) <= reach || dist(v.b, o) <= reach) return true;
  }
  return false;
}

function isDefault(j: Wall['joinStart']): boolean {
  return j.kind === DEFAULT_JOIN.kind && j.flip === DEFAULT_JOIN.flip && j.transicao === undefined;
}

/**
 * Depois de um comando que moveu pontas: zera a configuração das pontas que ficaram sem parceiro (livres ou em T), tanto
 * nas paredes movidas quanto nas que perderam o parceiro que estava no ponto antigo. Pontas que ainda têm par (canto
 * arrastado junto) mantêm a esquadria. Roda uma vez por comando externo, depois dos filhos de um lote.
 */
export function clearJoinResidue(p: Project, before: EndsSnapshot): void {
  if (before.size === 0) return;
  const tol = p.settings.joinTolerance;
  const movedIds = new Set<Id>();
  const moved: Wall[] = [];
  // As paredes alvo do comando valem como estão agora, mesmo as que não saíram do lugar (tipo ou altura podem ter mudado).
  const movedMap = new Map<Id, Wall>();
  for (const [id, old] of before) {
    const w = p.elements[id];
    if (!isWall(w)) continue;
    const atual = { ...w, a: { ...w.a }, b: { ...w.b } };
    movedMap.set(id, atual);
    if (dist(w.a, old.a) > 1e-9 || dist(w.b, old.b) > 1e-9) {
      movedIds.add(id);
      moved.push(atual);
    }
  }
  if (moved.length === 0) return;
  const orig = lerOriginalElements(p);
  const idx = obterIndiceElementos(p);
  // Níveis que podem ter paredes sobrepondo a faixa vertical das paredes movidas.
  const niveisAlvo = new Set<Id>(moved.map((w) => w.levelId));
  const all: Wall[] = [];
  const adicionados = new Set<Id>();
  const incluirNivel = (lid: Id): void => {
    const ids = idx.paredesPorNivel.get(lid);
    if (!ids) return;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      if (adicionados.has(id)) continue;
      adicionados.add(id);
      const e = orig[id];
      if (!isWall(e)) continue;
      all.push(movedMap.get(e.id) ?? e);
    }
  };
  for (const w of moved) {
    const [wb, wt] = [wallBaseElevation(p, w), wallTopElevation(p, w)];
    const wMin = Math.min(wb, wt);
    const wMax = Math.max(wb, wt);
    for (const l of p.levels) {
      if (niveisAlvo.has(l.id)) continue;
      // Verifica de forma conservadora apenas niveis com faixa nominal proxima (ate +-12m).
      if (l.elevation <= wMax + 12 && l.elevation + 12 >= wMin) niveisAlvo.add(l.id);
    }
  }
  for (const lid of niveisAlvo) incluirNivel(lid);
  const candIds = new Set<Id>(movedIds);
  for (const w of moved) {
    const old = before.get(w.id)!;
    const reach = tol + wallThicknessOf(wallType(p, w)) / 2;
    for (const v of all) {
      if (candIds.has(v.id) || v.id === w.id || !sameBand(p, w, v)) continue;
      if ([old.a, old.b].some((o) => dist(v.a, o) <= reach || dist(v.b, o) <= reach)) candIds.add(v.id);
    }
  }
  for (const id of candIds) {
    const w = movedMap.get(id) ?? (orig[id] as Wall | undefined);
    if (!w || !isWall(w)) continue;
    const needA = !isDefault(w.joinStart);
    const needB = !isDefault(w.joinEnd);
    if (!needA && !needB) continue;
    const walls = all.filter((v) => sameBand(p, w, v));
    const resetA = needA && !hasPartner(p, w, w.a, walls, tol);
    const resetB = needB && !hasPartner(p, w, w.b, walls, tol);
    if (!resetA && !resetB) continue;
    const draftW = p.elements[id];
    if (!isWall(draftW)) continue;
    if (resetA) draftW.joinStart = { ...DEFAULT_JOIN };
    if (resetB) draftW.joinEnd = { ...DEFAULT_JOIN };
  }
}
