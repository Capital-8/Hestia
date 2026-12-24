/** Modelo da nota da planta e o pedido que a nota compara. */

import type { ModeloNota, PedidoNota } from '@hestia/model';
import type { GeometriaPavimento } from './geometria.ts';
import type { Planta, Programa } from './tipos.ts';

/** Comprimento do vão além dos lances (m). */
const FOLGA_DA_CHEGADA = 0.25;

export function pedidoDe(p: Programa): PedidoNota {
  return {
    quartos: p.quartos + p.quartosTerreo,
    suites: p.suites,
    banheiros: p.banheiros,
    garagem: p.garagem,
    varanda: p.varanda,
    closet: p.closet && p.suites > 0,
    escritorio: p.escritorio,
    lavabo: p.lavabo,
    lavanderia: p.lavanderia,
  };
}

/** Modelo da nota a partir da planta abstrata e da geometria de cada pavimento. */
export function modeloDaPlanta(planta: Planta, geometrias: readonly GeometriaPavimento[], pedido: PedidoNota): ModeloNota {
  const ambientes = planta.pavimentos.flatMap((pav, i) =>
    pav.comodos.map((c) => ({ id: c.chave, nome: c.nome, uso: c.uso, pavimento: i, rets: c.rets, ...(c.suite ? { suite: true } : {}) })),
  );
  const ligacoes: ModeloNota['ligacoes'][number][] = planta.pavimentos.flatMap((pav) =>
    pav.ligacoes.map((l) => ({ a: l.a, b: l.b, tipo: l.tipo === 'aberta' ? ('aberta' as const) : ('porta' as const) })),
  );
  let noHall = false;
  if (planta.pavimentos.length > 1) {
    // A escada sai do cômodo que contém o vão: o hall, quando há um, ou a sala.
    const v = planta.escada?.vao;
    const xm = v ? (v.x0 + v.x1) / 2 : 0;
    const ym = v ? (v.y0 + v.y1) / 2 : 0;
    const em = planta.pavimentos.map((pav) => pav.comodos.find((c) => c.rets.some((r) => xm > r.x0 && xm < r.x1 && ym > r.y0 && ym < r.y1)));
    noHall = em[0]?.uso === 'circulacao';
    ligacoes.push({ a: em[0]?.chave ?? 'sala', b: em[1]?.chave ?? 'circulacao', tipo: 'escada' });
  }
  const janelas = geometrias.flatMap((g) => g.janelas.map((j) => ({ ambienteId: j.ambiente, area: j.area })));
  // A projeção dos lances, como o crítico a mede: o vão tem ainda a folga da chegada.
  const v = planta.escada?.vao;
  const lances = v ? { x0: v.x0 + 0.045, y0: v.y0, x1: v.x1 - 0.045, y1: v.y1 - FOLGA_DA_CHEGADA } : null;
  const escadas = lances ? [...(noHall ? [{ pavimento: 0, ret: lances }] : []), { pavimento: 1, ret: lances }] : [];
  return { ambientes, ligacoes, janelas, escadas, pedido };
}
