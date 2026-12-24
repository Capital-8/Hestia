/**
 * Nome de uma peça para os avisos: o tipo (e a marca) e o ambiente, nunca o código interno.
 */

import { pointInPolygon } from '@hestia/geom';
import { isColumn, isOpening, isWall, openingTypeById, type Project, type Wall } from '@hestia/model';
import { resolveRooms, type ResolvedRoom } from './rooms.ts';

/** Distância do eixo em que se procura o ambiente de cada lado da parede (m). */
const AO_LADO_M = 0.25;

export function criarRotulos(p: Project) {
  const salas = new Map<string, ResolvedRoom[]>();
  const salasDoNivel = (levelId: string): ResolvedRoom[] => {
    let lista = salas.get(levelId);
    if (!lista) salas.set(levelId, (lista = resolveRooms(p, levelId).filter((r) => r.polygon)));
    return lista;
  };

  /** Ambientes dos dois lados da parede, no ponto a `dist` metros do começo. */
  const salasAoLado = (w: Wall, dist: number): ResolvedRoom[] => {
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const n = Math.hypot(dx, dy) || 1;
    return [1, -1].flatMap((lado) => {
      const ponto = {
        x: w.a.x + (dx * dist - dy * lado * AO_LADO_M) / n,
        y: w.a.y + (dy * dist + dx * lado * AO_LADO_M) / n,
      };
      const sala = salasDoNivel(w.levelId).find((r) => pointInPolygon(ponto, r.polygon!));
      return sala ? [sala] : [];
    });
  };

  /** Nomes dos ambientes dos dois lados; sem ambiente, o nome do nível. */
  const lugarNaParede = (w: Wall, dist: number): string =>
    [...new Set(salasAoLado(w, dist).map((s) => s.name))].join(' / ') || (p.levels.find((l) => l.id === w.levelId)?.name ?? '');

  return {
    /** Ids dos ambientes que a porta ou janela liga. */
    ambientesDoVao(id: string): string[] {
      const o = p.elements[id];
      if (!isOpening(o)) return [];
      const host = p.elements[o.hostId];
      return isWall(host) ? salasAoLado(host, o.offset).map((s) => s.roomId) : [];
    },
    /** "Janela de correr 2 folhas 150 x 120 J1 (Sala)". */
    abertura(id: string): string {
      const o = p.elements[id];
      if (!isOpening(o)) return id;
      const tipo = openingTypeById(p, o.typeId);
      const nome = [tipo?.name, o.mark].filter(Boolean).join(' ');
      const host = p.elements[o.hostId];
      return isWall(host) ? `${nome} (${lugarNaParede(host, o.offset)})` : nome;
    },
    /** Só o lugar da parede, para a frase que já diz "parede". */
    parede(id: string): string | null {
      const w = p.elements[id];
      return isWall(w) ? `(${lugarNaParede(w, Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / 2)})` : null;
    },
    pilar(id: string): string | null {
      const c = p.elements[id];
      return isColumn(c) ? [c.mark, `(${p.levels.find((l) => l.id === c.levelId)?.name ?? ''})`].filter(Boolean).join(' ') : null;
    },
  };
}
