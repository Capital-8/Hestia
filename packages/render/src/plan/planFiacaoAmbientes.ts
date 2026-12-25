import { resolveRooms } from '@hestia/engine';
import { isRoom, roomLabelFamilyFor, roomLabelSizesFor, type Id, type Project } from '@hestia/model';
import type { MultiPolygon } from '@hestia/geom';
import { caixaDoRotuloEmModelo, posicionarRotuloAmbiente, roomLabelAt, segmentosDeParede } from './rooms.ts';

/* Onde a planta escreve o nome de cada ambiente (mesma regra da planta de piso), para as chamadas não caírem em cima. */

export interface NomeDeAmbiente {
  nome: string;
  /** Ponto de ancoragem (m) e giro (graus) do texto. */
  x: number;
  y: number;
  graus: number;
  poligono: MultiPolygon;
}

export function nomesDeAmbiente(p: Project, levelId: Id, escala: number): NomeDeAmbiente[] {
  const out: NomeDeAmbiente[] = [];
  const mPorMm = escala / 1000;
  const paredes = segmentosDeParede(p, levelId);
  const colocados: ReturnType<typeof caixaDoRotuloEmModelo>[] = [];
  for (const r of resolveRooms(p, levelId)) {
    const room = p.elements[r.roomId];
    const at = room && isRoom(room) && room.labelPosition ? room.labelPosition : roomLabelAt(r);
    if (!room || !isRoom(room) || !r.polygon || !at) continue;
    const mm = roomLabelSizesFor(roomLabelFamilyFor(p.settings, room.labelFamilyId), escala).nameMm;
    let lugar = { at, graus: room.labelRotation ?? 0 };
    if (!room.labelPosition) {
      const linhas = [{ larguraMm: Math.max(0.01, room.name.length * mm * 0.62), alturaMm: mm, dyMm: 0 }];
      const pos = posicionarRotuloAmbiente(at, linhas, mPorMm, r.polygon, [], paredes, colocados, room.labelRotation || undefined);
      lugar = { at: pos.at, graus: pos.rot };
      colocados.push(caixaDoRotuloEmModelo(pos.at, linhas, pos.rot, mPorMm));
    }
    out.push({ nome: room.name, x: lugar.at.x, y: lugar.at.y, graus: lugar.graus, poligono: [r.polygon] });
  }
  return out;
}
