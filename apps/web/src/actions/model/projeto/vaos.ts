/**
 * Vão das vigas: entre dois apoios (parede embaixo, pilar ou parede que cruza) a viga não passa de um limite; onde
 * passaria, entram pilares intermediários em partes iguais.
 */

import type { ActionContext } from '@hestia/action-api';
import { beamTypeMap, makeColumn, type Command, type Project, type Vec2, type Wall } from '@hestia/model';
import { applyCommand } from '../common.ts';
import { r4, type Ret } from './tipos.ts';

/** Maior trecho de viga sem apoio (m). */
export const VAO_MAXIMO = 6.5;
/** Seção usada quando o vão passa do limite e o pilar cairia no meio de um cômodo. */
export const VIGA_REFORCADA = 'bt_conc_20x50';
const TOL = 0.2;

export interface Segmento {
  readonly a: Vec2;
  readonly b: Vec2;
}

/** Trechos sem apoio da viga, como distâncias a partir de `a`. */
export function trechosSoltos(viga: Segmento, paredes: readonly Segmento[], pilares: readonly Vec2[]): [number, number][] {
  const L = Math.hypot(viga.b.x - viga.a.x, viga.b.y - viga.a.y);
  if (L < 1e-6) return [];
  const u = { x: (viga.b.x - viga.a.x) / L, y: (viga.b.y - viga.a.y) / L };
  const ao = (q: Vec2): number => (q.x - viga.a.x) * u.x + (q.y - viga.a.y) * u.y;
  const fora = (q: Vec2): number => Math.abs((q.x - viga.a.x) * u.y - (q.y - viga.a.y) * u.x);
  const apoiados: [number, number][] = [];
  const ponto = (s: number): void => {
    if (s > -TOL && s < L + TOL) apoiados.push([s, s]);
  };
  for (const q of pilares) if (fora(q) <= TOL) ponto(ao(q));
  for (const p of paredes) {
    const [fa, fb] = [fora(p.a), fora(p.b)];
    if (fa <= TOL && fb <= TOL) {
      const [s, t] = [ao(p.a), ao(p.b)].sort((x, y) => x - y) as [number, number];
      if (t > 0 && s < L) apoiados.push([Math.max(0, s), Math.min(L, t)]);
      continue;
    }
    // Parede atravessada ou que termina na viga.
    const lado = (q: Vec2): number => (q.x - viga.a.x) * u.y - (q.y - viga.a.y) * u.x;
    const [la, lb] = [lado(p.a), lado(p.b)];
    if (fa <= TOL) ponto(ao(p.a));
    else if (fb <= TOL) ponto(ao(p.b));
    else if (la * lb < 0) {
      const k = la / (la - lb);
      ponto(ao({ x: p.a.x + (p.b.x - p.a.x) * k, y: p.a.y + (p.b.y - p.a.y) * k }));
    }
  }
  apoiados.sort((a, b) => a[0] - b[0]);
  const soltos: [number, number][] = [];
  let cursor = 0;
  for (const [s, t] of [...apoiados, [L, L] as [number, number]]) {
    if (s - cursor > 0.05) soltos.push([cursor, Math.min(L, s)]);
    cursor = Math.max(cursor, t);
  }
  return soltos;
}

/** Onde pôr pilares para nenhum trecho solto passar do limite. */
export function pilaresNoVao(viga: Segmento, paredes: readonly Segmento[], pilares: readonly Vec2[], serve: (q: Vec2) => boolean = () => true): Vec2[] {
  const L = Math.hypot(viga.b.x - viga.a.x, viga.b.y - viga.a.y);
  return trechosSoltos(viga, paredes, pilares).flatMap(([s, t]) => {
    const n = Math.ceil((t - s) / VAO_MAXIMO - 1e-6);
    const parte = (t - s) / n;
    const em = (d: number): Vec2 => ({ x: viga.a.x + ((viga.b.x - viga.a.x) * d) / L, y: viga.a.y + ((viga.b.y - viga.a.y) * d) / L });
    // Fora do ponto ideal enquanto os dois vãos continuarem dentro do limite; sem lugar, não entra pilar.
    return Array.from({ length: Math.max(0, n - 1) }, (_, i) => {
      for (let k = 0; k <= 40; k++) {
        const desvio = (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * 0.1;
        if (Math.abs(desvio) > VAO_MAXIMO - parte + 1e-6) break;
        const q = em(s + parte * (i + 1) + desvio);
        if (serve(q)) return q;
      }
      return null;
    }).filter((q): q is Vec2 => q !== null);
  });
}

/** Pilares intermediários sob as vigas cujo vão passaria do limite. */
export function apoiarVaos(
  ctx: ActionContext,
  sim: Project,
  commands: Command[],
  vigas: readonly string[],
  apoio: { levelId: string; altura: number; pilares: string[] },
  tipoPilarId: string,
  /** Cômodos, em coordenadas do projeto, no meio dos quais o pilar atrapalha: ali a viga é que cresce. */
  evitar: readonly Ret[] = [],
): void {
  const paredes = Object.values(sim.elements).filter((e): e is Wall => e.kind === 'wall' && e.levelId === apoio.levelId);
  const pontos = Object.values(sim.elements).flatMap((e) => (e.kind === 'column' && e.levelId === apoio.levelId ? [e.at] : []));
  const vaos = Object.values(sim.elements).flatMap((e) => {
    if (e.kind !== 'door' && e.kind !== 'window') return [];
    const w = sim.elements[e.hostId];
    const largura = sim.openingTypes[e.typeId]?.width ?? 0.9;
    if (w?.kind !== 'wall' || w.levelId !== apoio.levelId) return [];
    const k = e.offset / Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    return [{ x: w.a.x + (w.b.x - w.a.x) * k, y: w.a.y + (w.b.y - w.a.y) * k, meia: largura / 2 }];
  });
  const serve = (q: Vec2): boolean =>
    !vaos.some((v) => Math.hypot(v.x - q.x, v.y - q.y) < v.meia + 0.35) && !evitar.some((r) => q.x > r.x0 + 0.2 && q.x < r.x1 - 0.2 && q.y > r.y0 - 0.2 && q.y < r.y1 - 0.2);
  for (const id of vigas) {
    const viga = sim.elements[id];
    if (viga?.kind !== 'beam') continue;
    for (const at of pilaresNoVao(viga, paredes, pontos, serve)) {
      const column = makeColumn({ id: ctx.newId('col'), typeId: tipoPilarId, levelId: apoio.levelId, at: { x: r4(at.x), y: r4(at.y) }, height: apoio.altura });
      const cmd: Command = { type: 'addColumn', column };
      applyCommand(sim, cmd);
      commands.push(cmd);
      pontos.push(column.at);
      apoio.pilares.push(column.id);
    }
    const reforcada = beamTypeMap(sim)[VIGA_REFORCADA];
    if (reforcada && trechosSoltos(viga, paredes, pontos).some(([a, b]) => b - a > VAO_MAXIMO + 0.01)) {
      const cmd: Command = { type: 'updateElements', ids: [viga.id], patch: { typeId: reforcada.id } };
      applyCommand(sim, cmd);
      commands.push(cmd);
    }
  }
}
