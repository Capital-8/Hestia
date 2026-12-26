import { difference, union, type MultiPolygon, type Vec2 } from '@hestia/geom';
import type { PlantaColocada } from './colocar.ts';
import { caixasSeTocam, cobre, oclusor, recortar, type Oclusor } from './recorte.ts';

/** Folga (m) para o traço que corre sobre o próprio contorno da construção da frente continuar à vista. */
const FOLGA = 1e-3;

/** Uma planta na ordem de pintura, com o que da construção está na frente dela. */
export interface ItemDaCena {
  geom: PlantaColocada;
  frente: readonly Oclusor[];
  /** A planta esconde o que está atrás dela. Sem isso ela é só linhas, e ainda é tapada pelo que está na frente. */
  oculta: boolean;
}

/** O único ponto que decide se a planta esconde o que está atrás: vale para planta, corte, elevação e exportações. */
export function itemDaCena(q: { ocultaAtras?: boolean }, geom: PlantaColocada, frente: readonly Oclusor[]): ItemDaCena {
  return { geom, frente, oculta: q.ocultaAtras !== false };
}

export interface PlantaVisivel {
  linhas: Vec2[][];
  internas: Vec2[][];
  /** Fundo opaco, já sem o que a construção da frente cobre: um multipolígono por anel. */
  fundo: MultiPolygon[];
}

const MASCARAS = new WeakMap<PlantaColocada, Oclusor[]>();
export function mascarasDe(g: PlantaColocada): Oclusor[] {
  let m = MASCARAS.get(g);
  if (!m) MASCARAS.set(g, (m = g.fundo.map((a) => oclusor([a]))));
  return m;
}

const CAIXA = new WeakMap<PlantaColocada, Oclusor>();
function caixaDe(g: PlantaColocada): Oclusor {
  let c = CAIXA.get(g);
  if (!c) CAIXA.set(g, (c = oclusor([...g.fundo, ...g.linhas, ...g.internas])));
  return c;
}

/** Grade espacial para achar quem se cruza sem comparar todos com todos. */
export class Grade<T> {
  private readonly celulas = new Map<string, T[]>();
  constructor(private readonly lado = 6) {}

  private readonly todos: T[] = [];

  /** Falso quando a caixa é grande demais para varrer célula a célula. */
  private cadaCelula(o: Oclusor, f: (chave: string) => void): boolean {
    if ((o.maxX - o.minX) * (o.maxY - o.minY) > 4096 * this.lado * this.lado) return false;
    for (let x = Math.floor(o.minX / this.lado); x <= Math.floor(o.maxX / this.lado); x++) {
      for (let y = Math.floor(o.minY / this.lado); y <= Math.floor(o.maxY / this.lado); y++) f(`${x},${y}`);
    }
    return true;
  }

  por(caixa: Oclusor, item: T): void {
    this.todos.push(item);
    this.cadaCelula(caixa, (k) => {
      const l = this.celulas.get(k);
      if (l) l.push(item);
      else this.celulas.set(k, [item]);
    });
  }

  perto(caixa: Oclusor): Set<T> {
    const out = new Set<T>();
    const varreu = this.cadaCelula(caixa, (k) => {
      for (const i of this.celulas.get(k) ?? []) out.add(i);
    });
    return varreu ? out : new Set(this.todos);
  }
}

/** Acima disto, o que já está todo tapado nem é calculado (multidão de copas uma atrás da outra). */
const PLANTAS_COM_COBERTURA = 100;
/** Lado (m) da célula da cobertura. */
const CELULA = 0.25;

/** Que pedaços do plano já estão tapados: uma célula conta quando os quatro cantos caem num mesmo fundo. */
class Cobertura {
  private readonly tapadas = new Set<number>();

  toda(o: Oclusor): boolean {
    for (let x = Math.floor(o.minX / CELULA); x <= Math.floor(o.maxX / CELULA); x++) {
      for (let y = Math.floor(o.minY / CELULA); y <= Math.floor(o.maxY / CELULA); y++) if (!this.tapadas.has(chaveDaCelula(x, y))) return false;
    }
    return true;
  }

  /** Soma um fundo; falso quando ele não tapa nada de novo. */
  somar(o: Oclusor): boolean {
    let novo = false;
    for (const k of celulasDe(o)) {
      if (!this.tapadas.has(k)) {
        this.tapadas.add(k);
        novo = true;
      }
    }
    return novo;
  }
}

const chaveDaCelula = (x: number, y: number): number => (x + 32768) * 65536 + y + 32768;

const CELULAS = new WeakMap<Oclusor, number[]>();
/** Células inteiras dentro de um fundo; calculadas uma vez por máscara. */
function celulasDe(o: Oclusor): number[] {
  let out = CELULAS.get(o);
  if (out) return out;
  CELULAS.set(o, (out = []));
  const x0 = Math.floor(o.minX / CELULA);
  const x1 = Math.floor(o.maxX / CELULA);
  const y0 = Math.floor(o.minY / CELULA);
  const y1 = Math.floor(o.maxY / CELULA);
  // cada canto é testado uma vez: a linha de baixo serve à célula de cima
  let abaixo = Array.from({ length: x1 - x0 + 2 }, (_, i) => cobre(o, (x0 + i) * CELULA, y0 * CELULA));
  for (let y = y0; y <= y1; y++) {
    const acima = abaixo.map((_, i) => cobre(o, (x0 + i) * CELULA, (y + 1) * CELULA));
    for (let x = x0; x <= x1; x++) if (abaixo[x - x0] && abaixo[x - x0 + 1] && acima[x - x0] && acima[x - x0 + 1]) out.push(chaveDaCelula(x, y));
    abaixo = acima;
  }
  return out;
}

/** Só há o que pular quando as copas se amontoam: a soma das caixas passa bem da área que todas ocupam. */
function amontoadas(itens: readonly ItemDaCena[]): boolean {
  if (itens.length <= PLANTAS_COM_COBERTURA) return false;
  const caixas = itens.map((i) => caixaDe(i.geom));
  const soma = caixas.reduce((s, c) => s + (c.maxX - c.minX) * (c.maxY - c.minY), 0);
  const largura = caixas.reduce((m, c) => Math.max(m, c.maxX), -Infinity) - caixas.reduce((m, c) => Math.min(m, c.minX), Infinity);
  const altura = caixas.reduce((m, c) => Math.max(m, c.maxY), -Infinity) - caixas.reduce((m, c) => Math.min(m, c.minY), Infinity);
  return soma > 2 * largura * altura;
}

const assinatura = (o: readonly Oclusor[]): string => o.map((c) => `${c.minX},${c.minY},${c.maxX},${c.maxY},${c.aneis[0]?.length}`).join(';');

interface Guardado {
  plantas: PlantaColocada[];
  predios: string;
  visivel: PlantaVisivel;
}
const VISIVEIS = new WeakMap<PlantaColocada, Guardado>();

/**
 * Do mais longe ao mais perto: cada planta perde os traços que as da frente e a construção da frente cobrem. O resultado
 * fica memoizado pelo que de fato a cobre: editar uma planta só refaz as vizinhas.
 */
export function ocultarEmOrdem(itens: readonly ItemDaCena[]): PlantaVisivel[] {
  const grade = new Grade<number>();
  const out = new Array<PlantaVisivel>(itens.length);
  const cobertura = amontoadas(itens) ? new Cobertura() : null;
  /** Falso quando a planta não precisa entrar na conta das de trás: não esconde, ou nada tapa de novo. */
  const soma = ({ geom, oculta }: ItemDaCena): boolean => oculta && (!cobertura || mascarasDe(geom).reduce((novo, m) => cobertura.somar(m) || novo, false));
  for (let i = itens.length - 1; i >= 0; i--) {
    const { geom, frente } = itens[i]!;
    const caixa = caixaDe(geom);
    if (cobertura?.toda(caixa)) {
      out[i] = { linhas: [], internas: [], fundo: [] };
      continue;
    }
    const naFrente = [...grade.perto(caixa)].filter((j) => caixasSeTocam(caixa, caixaDe(itens[j]!.geom))).sort((a, b) => a - b).map((j) => itens[j]!.geom);
    const predios = frente.filter((o) => caixasSeTocam(caixa, o));
    const chavePredios = assinatura(predios);
    const g = VISIVEIS.get(geom);
    if (g && g.predios === chavePredios && g.plantas.length === naFrente.length && g.plantas.every((x, k) => x === naFrente[k])) {
      out[i] = g.visivel;
      if (soma(itens[i]!)) grade.por(caixa, i);
      continue;
    }
    const tapam = [...naFrente.flatMap(mascarasDe), ...predios];
    const escondido = (x: number, y: number): boolean => tapam.some((o) => cobre(o, x, y));
    const visiveis = (ls: Vec2[][]): Vec2[][] => ls.flatMap((l) => (cobertura?.toda(oclusor([l])) ? [] : recortar(l, false, tapam, escondido) ?? [l]));
    const fundo = (itens[i]!.oculta ? geom.fundo : []).map((a): MultiPolygon => (predios.length ? difference([[a]], ...predios.map((o): MultiPolygon => [o.aneis as Vec2[][]])) : [[a]]));
    const visivel = { linhas: visiveis(geom.linhas), internas: visiveis(geom.internas), fundo: fundo.filter((m) => m.length > 0) };
    VISIVEIS.set(geom, { plantas: naFrente, predios: chavePredios, visivel });
    out[i] = visivel;
    if (soma(itens[i]!)) grade.por(caixa, i);
  }
  return out;
}

interface Traco {
  pts: Vec2[];
  closed: boolean;
}
interface Preenchimento {
  polygons: MultiPolygon;
  hatch?: unknown;
}

/**
 * Tira dos traços e das hachuras já desenhados o que fica atrás das plantas: o que está dentro do fundo de uma planta e
 * não pertence à construção que está na frente dela. Altera as listas no lugar; `manter` (anotações) não é tocado.
 */
export function esconderAtrasDasPlantas<S extends Traco, F extends Preenchimento>(
  strokes: S[],
  fills: F[],
  itens: readonly ItemDaCena[],
  manter?: ReadonlySet<object>,
): void {
  if (itens.length === 0) return;
  interface Mascara {
    o: Oclusor;
    frente: readonly Oclusor[];
  }
  const grade = new Grade<Mascara>();
  for (const it of itens) if (it.oculta) for (const o of mascarasDe(it.geom)) grade.por(o, { o, frente: it.frente });
  const tapado = (m: Mascara, x: number, y: number): boolean => cobre(m.o, x, y) && !m.frente.some((p) => cobre(p, x, y, FOLGA));

  const saida: S[] = [];
  for (const s of strokes) {
    if (manter?.has(s)) {
      saida.push(s);
      continue;
    }
    const caixa = oclusor([s.pts]);
    const perto = [...grade.perto(caixa)].filter((m) => caixasSeTocam(caixa, m.o));
    const partes = perto.length
      ? recortar(s.pts, s.closed, [...perto.map((m) => m.o), ...perto.flatMap((m) => m.frente)], (x, y) => perto.some((m) => tapado(m, x, y)))
      : null;
    if (!partes) saida.push(s);
    else for (const pts of partes) saida.push({ ...s, pts, closed: false });
  }
  strokes.length = 0;
  for (const s of saida) strokes.push(s);

  for (const [i, f] of fills.entries()) {
    if (!f.hatch || manter?.has(f)) continue;
    const caixa = oclusor(f.polygons.flat());
    const perto = [...grade.perto(caixa)].filter((m) => caixasSeTocam(caixa, m.o));
    if (perto.length === 0) continue;
    const some = perto.map((m) => (m.frente.length ? difference([[m.o.aneis[0] as Vec2[]]], ...m.frente.map((o): MultiPolygon => [o.aneis as Vec2[][]])) : ([[m.o.aneis[0]]] as MultiPolygon)));
    fills[i] = { ...f, polygons: difference(f.polygons, union(...some)) };
  }
}
