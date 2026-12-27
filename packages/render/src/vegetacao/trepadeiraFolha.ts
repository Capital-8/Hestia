import { trepadaDaTrepadeira, type EspecFolhaTrepadeira, type Trepada } from '@hestia/engine';
import type { Project, Trepadeira } from '@hestia/model';
import { obterEspecieVegetacao, type EspecieVegetacao } from './catalogo.ts';
import { MASCARAS_DE_FOLHA } from './trepadeiraMascaras.ts';

/**
 * Cartão de folhagem da trepadeira por espécie: medida pelo grupo do catálogo e recorte pela própria textura de folha.
 * A vista 3D de trabalho e o render montam a trepadeira daqui, e por isso mostram as mesmas folhas.
 */

/** Altura do cartão (m) por grupo do catálogo. */
const LADO_DO_GRUPO: Readonly<Record<EspecieVegetacao['grupo'], number>> = {
  forracoes: 0.15,
  arbustos: 0.2,
  arvores: 0.22,
  vasos: 0.27,
  palmeiras: 0.3,
};

/** Contorno (x, y em frações do cartão) da folha pontuda usada quando a textura da espécie é uma lâmina sem recorte. */
export const CONTORNO_LAMINA: ReadonlyArray<readonly [number, number]> = [
  [0, -0.5],
  [0.42, -0.22],
  [0.5, 0.08],
  [0.3, 0.33],
  [0, 0.5],
  [-0.3, 0.33],
  [-0.5, 0.08],
  [-0.42, -0.22],
];

function recorteDoContorno(): number[] {
  return Array.from({ length: 16 }, (_, j) => {
    const y = 0.5 - (j + 0.5) / 16;
    let bits = 0;
    for (let i = 0; i < 16; i++) {
      const x = (i + 0.5) / 16 - 0.5;
      let dentro = false;
      CONTORNO_LAMINA.forEach(([ax, ay], k) => {
        const [bx, by] = CONTORNO_LAMINA[(k + 1) % CONTORNO_LAMINA.length]!;
        if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) dentro = !dentro;
      });
      if (dentro) bits |= 1 << i;
    }
    return bits;
  });
}

export interface FolhaDaEspecie extends EspecFolhaTrepadeira {
  /** Sem recorte na textura: o cartão é o contorno de folha, não um retângulo. */
  lamina: boolean;
}

const CACHE = new Map<string, FolhaDaEspecie>();

export function folhaDaEspecie(sp: EspecieVegetacao): FolhaDaEspecie {
  let f = CACHE.get(sp.id);
  if (f) return f;
  const textura = sp.texturaFolha.replace(/^.*\//, '').replace(/\.\w+$/, '');
  const hex = MASCARAS_DE_FOLHA[textura];
  const celulas = hex ? hex.map((h) => Array.from({ length: 16 }, (_, j) => parseInt(h.slice(j * 4, j * 4 + 4), 16))) : [recorteDoContorno()];
  f = { chave: sp.id, lado: LADO_DO_GRUPO[sp.grupo], proporcao: hex ? 1 : 0.45, celulas, lamina: !hex };
  CACHE.set(sp.id, f);
  return f;
}

/** Canto (u0, v0) e lado, em UV com origem no topo, da variação `celula` do cartão. */
export function uvDaCelula(folha: FolhaDaEspecie, celula: number): { u0: number; v0: number; lado: number } {
  if (folha.celulas.length < 4) return { u0: 0, v0: 0, lado: 1 };
  return { u0: (celula % 2) * 0.5, v0: Math.floor(celula / 2) * 0.5, lado: 0.5 };
}

/** Ramos e folhas de uma trepadeira do projeto, com o cartão da espécie dela. */
export function trepadaComEspecie(p: Project, t: Trepadeira): { trepada: Trepada; folha: FolhaDaEspecie; especie: EspecieVegetacao } {
  const especie = obterEspecieVegetacao(t.especieId);
  const folha = folhaDaEspecie(especie);
  return { trepada: trepadaDaTrepadeira(p, t, folha), folha, especie };
}
