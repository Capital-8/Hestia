import type { Vec2 } from '@hestia/geom';
import ipeAmarelo from './dados/ipe_amarelo.json' with { type: 'json' };
import palmeiraImperial from './dados/palmeira_imperial.json' with { type: 'json' };
import araucaria from './dados/araucaria.json' with { type: 'json' };

/**
 * Desenho 2D das espécies, gerado a partir do modelo 3D (`tools/vegetacao2d`). Em milésimos: de lado, a copa tem
 * largura 1 centrada em x = 0 e a altura vai de 0 a 1; em planta, o raio máximo é 0,5.
 */
interface VistaCrua {
  m: number[][];
  l: number[][];
  i: number[][];
}
interface NivelCru {
  topo: VistaCrua;
  lados: VistaCrua[];
}
interface DesenhoCru {
  cheio: NivelCru;
  reduzido: NivelCru;
}

export interface VistaDoDesenho {
  /** Anéis do fundo opaco. */
  m: Vec2[][];
  /** Contornos visíveis. */
  l: Vec2[][];
  /** Linhas de dentro (galhos, folhas, marcas). */
  i: Vec2[][];
}

const ESPECIES: Readonly<Record<string, DesenhoCru>> = {
  ipe_amarelo: ipeAmarelo,
  palmeira_imperial: palmeiraImperial,
  araucaria,
};

/** A partir deste denominador de escala (1:200 ou menor) usa o nível reduzido. */
export const ESCALA_DO_NIVEL_REDUZIDO = 200;

export const temDesenho = (especieId: string): boolean => Object.hasOwn(ESPECIES, especieId);

const CACHE = new Map<string, VistaDoDesenho>();
const pontos = (a: readonly number[]): Vec2[] => Array.from({ length: a.length / 2 }, (_, i) => ({ x: a[2 * i]! / 1000, y: a[2 * i + 1]! / 1000 }));

/** Vista normalizada de uma espécie: `'topo'` ou a direção lateral 0..3 (olhando a 0°, 90°, 180°, 270°). Compartilhada. */
export function vistaDoDesenho(especieId: string, vista: 'topo' | number, reduzido: boolean): VistaDoDesenho {
  const chave = `${especieId}|${vista}|${reduzido ? 1 : 0}`;
  let v = CACHE.get(chave);
  if (!v) {
    const nivel = ESPECIES[especieId]![reduzido ? 'reduzido' : 'cheio'];
    const crua = vista === 'topo' ? nivel.topo : nivel.lados[vista]!;
    v = { m: crua.m.map(pontos), l: crua.l.map(pontos), i: crua.i.map(pontos) };
    // O arredondamento em milésimos não pode mudar o diâmetro: em planta o ponto mais distante fica exatamente em 0,5.
    if (vista === 'topo') {
      const k = 0.5 / Math.max(...[...v.m, ...v.l, ...v.i].flatMap((a) => a.map((q) => Math.hypot(q.x, q.y))));
      for (const a of [...v.m, ...v.l, ...v.i]) for (const q of a) Object.assign(q, { x: q.x * k, y: q.y * k });
    }
    CACHE.set(chave, v);
  }
  return v;
}

/** Direção lateral desenhada mais próxima do olhar `azimute` (radianos, no mundo) sobre uma planta girada de `giro`. */
export function direcaoDaVista(azimute: number, giro: number): number {
  return ((Math.round((azimute - giro) / (Math.PI / 2)) % 4) + 4) % 4;
}
