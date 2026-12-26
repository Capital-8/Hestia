import type { PlantaDoProjeto } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { colocarEmPlanta } from '../vegetacao/desenho2d/colocar.ts';
import { ESCALA_DO_NIVEL_REDUZIDO, temDesenho } from '../vegetacao/desenho2d/dados.ts';
import { ocultarEmOrdem, type ItemDaCena, type PlantaVisivel } from '../vegetacao/desenho2d/ocultar.ts';
import type { Oclusor } from '../vegetacao/desenho2d/recorte.ts';

/** Acima disto, o nível reduzido em qualquer escala: centenas de copas juntas não se leem traço a traço. */
export const PLANTAS_NO_NIVEL_CHEIO = 600;

export interface PlantaDesenhada {
  planta: PlantaDoProjeto;
  cena: ItemDaCena;
  visivel: PlantaVisivel;
}

/**
 * Plantas com desenho próprio em planta, da mais baixa à mais alta (a mais alta cobre a de baixo), já sem o que as de
 * cima e a construção da frente escondem.
 */
export function desenhosEmPlanta(plantas: readonly PlantaDoProjeto[], escala: number, frente?: (at: Vec2) => Oclusor[]): PlantaDesenhada[] {
  const comDesenho = plantas.filter((q) => temDesenho(q.especieId));
  const reduzido = escala >= ESCALA_DO_NIVEL_REDUZIDO || comDesenho.length > PLANTAS_NO_NIVEL_CHEIO;
  const ordem = comDesenho
    .sort((a, b) => a.z + a.altura - b.z - b.altura || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const cenas = ordem.map((q): ItemDaCena => ({ geom: colocarEmPlanta(q, reduzido), frente: frente?.(q.at) ?? [] }));
  return ocultarEmOrdem(cenas).map((visivel, i) => ({ planta: ordem[i]!, cena: cenas[i]!, visivel }));
}

/** Envoltória convexa do desenho: o contorno de seleção e de cursor. */
export function envoltoria(aneis: ReadonlyArray<readonly Vec2[]>): Vec2[] {
  const p = aneis.flat().sort((a, b) => a.x - b.x || a.y - b.y);
  const giro = (o: Vec2, a: Vec2, b: Vec2): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const meia = (pts: Vec2[]): Vec2[] => {
    const h: Vec2[] = [];
    for (const q of pts) {
      while (h.length > 1 && giro(h[h.length - 2]!, h[h.length - 1]!, q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...meia(p), ...meia([...p].reverse())];
}
