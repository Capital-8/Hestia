import type { Material } from './types.ts';

/**
 * Veio variado por peça (tábuas coladas): a MESMA textura do material, deslocada (e, na travessa de topo, girada 90°)
 * conforme o índice do corpo. Não troca o material nem a cor. O editor, a vista 3D do projeto e o render usam estas
 * funções, então o trecho de veio de cada tábua é o mesmo nos três.
 */
export const SEPARADOR_VEIO = '~veio';
export type TipoVeio = 'tabuas' | 'cruzado';
const VARIANTES = 8;
const frac = (x: number): number => x - Math.floor(x);

/** Id da variante de veio de um material para o corpo `indice` (`<id>~veio<t|x><0..7>`). */
export function idComVeio(materialId: string, tipo: TipoVeio, indice: number): string {
  return `${materialId}${SEPARADOR_VEIO}${tipo === 'cruzado' ? 'x' : 't'}${((indice % VARIANTES) + VARIANTES) % VARIANTES}`;
}

export interface VeioLido {
  base: string;
  tipo: TipoVeio;
  variante: number;
}

/** Inverso de `idComVeio`; `null` se o id não é de uma variante de veio. */
export function lerVeio(id: string): VeioLido | null {
  const m = /^(.*)~veio([tx])([0-7])$/.exec(id);
  if (!m) return null;
  return { base: m[1]!, tipo: m[2] === 'x' ? 'cruzado' : 'tabuas', variante: Number(m[3]) };
}

/** Deslocamento (m, no plano da textura) e rotação extra (graus) da variante, para a textura de escala `escalaM`. */
export function ajusteDoVeio(tipo: TipoVeio, variante: number, escalaM: number): { dx: number; dy: number; rotacaoExtra: number } {
  return { dx: frac(variante * 0.61803398875) * escalaM, dy: frac(variante * 0.41421356237 + 0.3) * escalaM, rotacaoExtra: tipo === 'cruzado' ? 90 : 0 };
}

const cache = new WeakMap<Material, Map<string, Material>>();

/** Cópia do material com o veio da variante; sem textura, devolve o próprio material. Nunca muta a entrada. */
export function materialComVeio(m: Material, tipo: TipoVeio, variante: number, id?: string): Material {
  const t = m.aparencia?.textura;
  if (t === undefined || m.aparencia === undefined) return m;
  const chave = `${tipo}${variante}|${id ?? ''}`;
  let porChave = cache.get(m);
  if (!porChave) cache.set(m, (porChave = new Map()));
  const feito = porChave.get(chave);
  if (feito) return feito;
  const a = ajusteDoVeio(tipo, variante, t.escalaMetros);
  const novo: Material = {
    ...m,
    ...(id !== undefined ? { id } : {}),
    aparencia: { ...m.aparencia, textura: { ...t, rotacao: t.rotacao + a.rotacaoExtra, deslocamento: [t.deslocamento[0] + a.dx, t.deslocamento[1] + a.dy] } },
  };
  porChave.set(chave, novo);
  return novo;
}
