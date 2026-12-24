import { boxOf, boxesOverlap, differenceClipper, intersection, multiArea, multiPoints, secaoOclusaoWasmCarregado, visiveisSecaoWasm, type Box, type MultiPolygon, type Ring } from '@hestia/geom';

let usarSecaoOclusaoWasm = true;

/** Liga/desliga o caminho em lote Rust/Wasm da oclusão de cortes (usado em testes de paridade e medições A/B). */
export function definirUsarSecaoOclusaoWasm(ativo: boolean): void {
  usarSecaoOclusaoWasm = ativo;
}

export function secaoOclusaoWasmAtivo(): boolean {
  return usarSecaoOclusaoWasm && secaoOclusaoWasmCarregado();
}

/**
 * Remoção de superfícies ocultas (linha oculta, como Revit e Archicad) em (t, z) para o corte e a elevação.
 *
 * Cada item é um multipolígono em (t, z) com a profundidade do seu ponto mais próximo ao plano. Ordena-se do mais
 * perto ao mais longe; `occluder` é a união das partes visíveis já processadas (opacas: paredes, pisos, lajes,
 * telhados, escadas e aberturas, com caixilho, folha e vidro). A parte visível de cada item é o polígono menos o
 * `occluder`, e só então ele entra no `occluder`. Empate de profundidade: pela `rank` (corte antes de abertura, que
 * vem antes do além) e depois pela ordem da lista.
 *
 * Corte (depth 0): todas as regiões de corte estão no plano, então a profundidade não separa uma da outra. Quem fica
 * por cima é a cota (ver `cotaKeys`), não a ordem de inserção (decisão 0023 §3, P6).
 *
 * Desempenho: uma caixa envolvente por item; só se subtrai dos já processados cuja caixa encosta na do item, o que
 * é exato (os demais não mudam o resultado) e poupa quase todas as operações booleanas num projeto grande.
 */

/** Ordem de empate na mesma profundidade: o corte antes, depois as aberturas, depois o que está além. */
export const OCCLUSION_RANK = { cut: 0, opening: 1, beyond: 2 } as const;

/** Área (metros quadrados) abaixo da qual uma parte visível é descartada: resíduo numérico de contato, não superfície. */
export const MIN_VISIBLE_AREA = 1e-6;

/**
 * Largura equivalente (m) abaixo da qual uma parte visível é só fresta numérica de contato (ex.: o fio de ~1 µm que sobra
 * ao longo da face inferior de uma escada quando as peças são unidas): 2·área ÷ perímetro, a largura de uma faixa fina.
 */
export const MIN_VISIBLE_WIDTH = 1e-5;

/** Perímetro total (contornos e furos) de um multipolígono. */
function multiPerimeter(m: MultiPolygon): number {
  let sum = 0;
  for (const poly of m) for (const ring of poly) for (let i = 0; i < ring.length; i++) sum += Math.hypot(ring[(i + 1) % ring.length]!.x - ring[i]!.x, ring[(i + 1) % ring.length]!.y - ring[i]!.y);
  return sum;
}

/** Tolerância de cota (m) nas comparações de topo, base e contenção. */
const COTA_EPS = 1e-6;

/** Diferença de chave que faz a parede ganhar do piso, laje, forro, telhado ou escada de mesma cota de topo. */
const WALL_KEY_EPS = 1e-7;

/** Cota de um elemento do corte: a faixa de cotas do elemento inteiro (todas as camadas), não só a da peça. */
export interface OcclusionCota {
  /** Cota da face inferior do elemento. */
  bottom: number;
  /** Cota da face superior do elemento. */
  top: number;
  /** Parede (vertical). Pisos, lajes, forros, telhados e escadas são `false`. */
  wall: boolean;
}

/**
 * Profundidade ao plano de corte em cada ponto (t, z) de um item de face plana inclinada (água de telhado): depth = c + a·t + b·z.
 * Sem plano, o item vale a profundidade constante `depth` (a do ponto mais próximo), como parede, piso e laje plana.
 */
export interface OcclusionPlane {
  c: number;
  a: number;
  b: number;
}

export interface OcclusionItem {
  /** Face vista de perfil (de ponta): não cobre nada, só é coberta (como o Lapin: face paralela à vista não esconde nada). */
  passive?: boolean;
  /** Profundidade em cada ponto, para face inclinada; ausente = constante `depth`. */
  plane?: OcclusionPlane;
  /** Distância do plano de corte (ou da linha de elevação) ao ponto mais próximo do item. */
  depth: number;
  /** Ordem de empate (`OCCLUSION_RANK`). */
  rank: number;
  polygons: MultiPolygon;
  /** Só no corte (depth 0): a cota do elemento de origem. Sem o campo, o item não entra na regra de cota. */
  cota?: OcclusionCota;
}

/**
 * Chave de cota de cada região de corte (depth 0); os demais itens ficam sem chave. Quem tem a maior chave fica por
 * cima onde se sobrepõe. A regra (decisão 0023 §3):
 * 1. Cota de topo: o elemento mais alto prevalece no ponto.
 * 2. Parede contida em cota: se a base e o topo da parede estão dentro da faixa de cotas de um piso, laje, forro,
 *    telhado ou escada que a toca em planta, a parede não é ocultada por ele (a chave da parede vai para o topo desse
 *    elemento). Parede embutida no piso aparece inteira e o piso perde só a parte em comum; a área do conjunto não cai.
 * 3. Empate de topo: a parede fica por cima; o resto, pela ordem da lista.
 */
export function cotaKeys(items: OcclusionItem[]): Array<number | undefined> {
  const boxes = items.map((it) => (it.cota && it.polygons.length > 0 ? boxOf(multiPoints(it.polygons)) : undefined));
  const horizontal = items.map((it, i) => (it.cota && !it.cota.wall ? i : -1)).filter((i) => i >= 0);
  return items.map((it, i): number | undefined => {
    const c = it.cota;
    const box = boxes[i];
    if (!c || !box) return undefined;
    if (!c.wall) return c.top;
    let key = c.top;
    for (const j of horizontal) {
      const other = items[j]!.cota!;
      const otherBox = boxes[j];
      if (!otherBox || !boxesOverlap(box, otherBox, 0)) continue;
      if (other.bottom <= c.bottom + COTA_EPS && c.top <= other.top + COTA_EPS) key = Math.max(key, other.top);
    }
    return key + WALL_KEY_EPS;
  });
}

/**
 * Índice espacial das partes visíveis já processadas: grade uniforme sobre (t, z) que devolve, em ordem de inserção, só as
 * caixas que encostam na consulta. Antes cada item varria TODAS as partes anteriores (O(n²) em caixas); numa elevação com
 * dezenas de escadas acabadas são milhares de peças e a varredura passava de 100 ms. O conjunto devolvido é o mesmo (a grade só
 * descarta quem não pode encostar), e a ordem é a de inserção, então a diferença de polígonos sai igual à varredura completa.
 * Caixa que cobre muitas células (parede comprida, laje) fica numa lista à parte, varrida sempre.
 */
class GradeDeCaixas<T extends { box: Box }> {
  private readonly celulas = new Map<number, number[]>();
  private readonly grandes: number[] = [];
  private readonly lista: T[] = [];
  private visto: Int32Array = new Int32Array(0);
  private carimbo = 0;

  constructor(
    private readonly x0: number,
    private readonly y0: number,
    private readonly lado: number,
    private readonly colunas: number,
  ) {}

  private faixa(min: number, max: number, origem: number, n: number): [number, number] {
    const i0 = Math.max(0, Math.min(n - 1, Math.floor((min - origem) / this.lado)));
    const i1 = Math.max(0, Math.min(n - 1, Math.floor((max - origem) / this.lado)));
    return [i0, i1];
  }

  add(item: T): void {
    const k = this.lista.length;
    this.lista.push(item);
    if (this.visto.length <= k) {
      const maior = new Int32Array(Math.max(64, this.visto.length * 2));
      maior.set(this.visto);
      this.visto = maior;
    }
    const b = item.box;
    const [i0, i1] = this.faixa(b.minX, b.maxX, this.x0, this.colunas);
    const [j0, j1] = this.faixa(b.minY, b.maxY, this.y0, this.colunas);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > MAX_CELULAS_POR_CAIXA) {
      this.grandes.push(k);
      return;
    }
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const chave = i * this.colunas + j;
        const c = this.celulas.get(chave);
        if (c) c.push(k);
        else this.celulas.set(chave, [k]);
      }
    }
  }

  /** Os itens cuja caixa encosta em `box` (folga `eps`), na ordem em que entraram. */
  consultar(box: Box, eps: number): T[] {
    this.carimbo++;
    const achados: number[] = [];
    const ver = (k: number): void => {
      if (this.visto[k] === this.carimbo) return;
      this.visto[k] = this.carimbo;
      if (boxesOverlap(this.lista[k]!.box, box, eps)) achados.push(k);
    };
    const [i0, i1] = this.faixa(box.minX - eps, box.maxX + eps, this.x0, this.colunas);
    const [j0, j1] = this.faixa(box.minY - eps, box.maxY + eps, this.y0, this.colunas);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const c = this.celulas.get(i * this.colunas + j);
        if (c) for (const k of c) ver(k);
      }
    }
    for (const k of this.grandes) ver(k);
    achados.sort((p, q) => p - q);
    return achados.map((k) => this.lista[k]!);
  }
}

/** Até tantos vértices de oclusores, vale a subtração de sempre (passada única ou lotes de 4 na ordem de entrada). */
const VERTICES_LEVES = 400;
/** Também vale o de sempre quando nenhum oclusor tem tantos vértices (muitos retângulos, p. ex.): só oclusores complexos pedem lotes por vértices. */
const OCLUSOR_COMPLEXO = 500;
/** Acima de tantos oclusores, a subtração leve vai em lotes de `LOTE_DE_OCLUSORES` (comportamento de antes). */
const MAX_OCLUSORES_POR_PASSADA = 8;
const LOTE_DE_OCLUSORES = 4;
/** Acima disso, os oclusores entram em lotes de até tantos vértices (um oclusor maior que o orçamento vai sozinho). */
const VERTICES_POR_LOTE = 96;

const verticesDe = (m: MultiPolygon): number => m.reduce((s, p) => s + p.reduce((t, r) => t + r.length, 0), 0);

function caixaDe(m: MultiPolygon): Box {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of m) for (const r of p) for (const v of r) { if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x; if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y; }
  return { minX, minY, maxX, maxY };
}

/**
 * `item − (o1 ∪ o2 ∪ ...)`. O custo da passada do kernel cresce muito mais que o número de vértices dos oclusores (as interseções entre eles entram na conta,
 * mesmo longe da peça): no projeto do dono (paredes em arco inclinadas, ~120 lascas por oclusor, 3,6 mil vértices) uma peça de 4 vértices menos 8 oclusores
 * levava 2,5 a 5 s numa só passada, e os mesmos oclusores em lotes de ~100 vértices, do menor para o maior, levam poucos ms (a peça costuma sumir nos primeiros).
 * A região resultante é a mesma (a diferença não depende da ordem nem do agrupamento); só a ordem dos vértices pode mudar. Oclusor cuja caixa não encosta no
 * resto da peça é pulado. Para quando a peça some. Poucos vértices (até `VERTICES_LEVES`): como antes (uma passada, ou lotes de 4 acima de 8 oclusores).
 */
export function subtrairEmLotes(poligonos: MultiPolygon, oclusores: MultiPolygon[]): MultiPolygon {
  const tamanhos = oclusores.map(verticesDe);
  if (tamanhos.reduce((s, n) => s + n, 0) <= VERTICES_LEVES || Math.max(0, ...tamanhos) < OCLUSOR_COMPLEXO) {
    if (oclusores.length <= MAX_OCLUSORES_POR_PASSADA) return differenceClipper(poligonos, ...oclusores);
    let resto = poligonos;
    for (let i = 0; i < oclusores.length && resto.length > 0; i += LOTE_DE_OCLUSORES) resto = differenceClipper(resto, ...oclusores.slice(i, i + LOTE_DE_OCLUSORES));
    return resto;
  }
  const ordem = oclusores.map((_, i) => i).sort((i, j) => tamanhos[i]! - tamanhos[j]! || i - j);
  let resto = poligonos;
  let lote: MultiPolygon[] = [];
  let loteVertices = 0;
  const descarregar = (): void => {
    if (lote.length === 0) return;
    resto = differenceClipper(resto, ...lote);
    lote = [];
    loteVertices = 0;
  };
  for (const i of ordem) {
    if (resto.length === 0) break;
    const o = oclusores[i]!;
    if (loteVertices + tamanhos[i]! > VERTICES_POR_LOTE) descarregar();
    if (resto.length === 0) break;
    const c = caixaDe(resto);
    const d = caixaDe(o);
    if (d.minX > c.maxX + 1e-6 || d.maxX < c.minX - 1e-6 || d.minY > c.maxY + 1e-6 || d.maxY < c.minY - 1e-6) continue;
    lote.push(o);
    loteVertices += tamanhos[i]!;
  }
  descarregar();
  return resto;
}

/** Folga (m) de profundidade: abaixo disso duas faces estão no mesmo plano e nenhuma cobre a outra. */
const DEPTH_EPS = 1e-6;

/** Planos de profundidade iguais (águas coplanares vizinhas), com a folga de ponto flutuante. */
const mesmoPlano = (p: OcclusionPlane, q: OcclusionPlane): boolean => Math.abs(p.c - q.c) < 1e-3 && Math.abs(p.a - q.a) < 1e-4 && Math.abs(p.b - q.b) < 1e-4;

const planeOf = (it: OcclusionItem): OcclusionPlane => it.plane ?? { c: it.depth, a: 0, b: 0 };

/**
 * Região de `box` (com folga) onde `front` está mais perto do plano de corte que `back`:
 * depth_front(t, z) + eps < depth_back(t, z). Semiplano linear em (t, z), recortado com Sutherland-Hodgman.
 */
function frontRegion(front: OcclusionPlane, back: OcclusionPlane, box: Box, winTies = false): MultiPolygon {
  // `winTies`: o empate (dentro da folga) fica com `front`; sem ele, `front` só cobre quando está na frente por mais que a folga.
  const c = front.c - back.c + (winTies ? -DEPTH_EPS : DEPTH_EPS);
  const a = front.a - back.a;
  const b = front.b - back.b;
  const pad = 1;
  let ring: Ring = [
    { x: box.minX - pad, y: box.minY - pad },
    { x: box.maxX + pad, y: box.minY - pad },
    { x: box.maxX + pad, y: box.maxY + pad },
    { x: box.minX - pad, y: box.maxY + pad },
  ];
  const f = (v: { x: number; y: number }): number => -(c + a * v.x + b * v.y);
  const out: Ring = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const fp = f(p);
    const fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) {
      const k = fp / (fp - fq);
      out.push({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
    }
  }
  ring = out;
  return ring.length >= 3 ? [[ring]] : [];
}

/** Mais células que isto numa só caixa: ela vai para a lista de grandes. */
const MAX_CELULAS_POR_CAIXA = 64;

/**
 * Parte visível de cada item, alinhada a `items` (multipolígono vazio quando o item está oculto ou é residual).
 * Quando o módulo Rust/Wasm está carregado, resolve todo o lote em uma única travessia; caso contrário cai na reserva TS.
 */
export function visibleParts(items: OcclusionItem[]): MultiPolygon[] {
  if (usarSecaoOclusaoWasm && secaoOclusaoWasmCarregado()) {
    const res = visiveisSecaoWasm(items);
    if (res !== null) return res;
  }
  return visiblePartsTs(items);
}

/** Implementação TypeScript de referência/reserva de `visibleParts`. */
export function visiblePartsTs(items: OcclusionItem[]): MultiPolygon[] {
  const out: MultiPolygon[] = items.map((): MultiPolygon => []);
  const keys = cotaKeys(items);
  const order = items
    .map((_, i) => i)
    .filter((i) => items[i]!.polygons.length > 0)
    .sort((i, j) => items[i]!.depth - items[j]!.depth || items[i]!.rank - items[j]!.rank || (keys[j] ?? 0) - (keys[i] ?? 0) || i - j);

  // A parte visível de um item está dentro da caixa dele, então a grade usa as caixas dos itens para dimensionar.
  const caixas = new Map<number, Box>();
  const total: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const i of order) {
    const b = boxOf(multiPoints(items[i]!.polygons));
    caixas.set(i, b);
    total.minX = Math.min(total.minX, b.minX);
    total.minY = Math.min(total.minY, b.minY);
    total.maxX = Math.max(total.maxX, b.maxX);
    total.maxY = Math.max(total.maxY, b.maxY);
  }
  const n = order.length;
  const colunas = Math.max(1, Math.min(512, Math.ceil(Math.sqrt(n))));
  const lado = Math.max((total.maxX - total.minX) / colunas, (total.maxY - total.minY) / colunas, 1e-6);
  const grade = new GradeDeCaixas<{ box: Box; polygons: MultiPolygon; idx: number }>(total.minX, total.minY, lado, colunas + 1);
  for (const i of order) {
    const item = items[i]!;
    const box = caixas.get(i)!;
    const near = grade.consultar(box, 1e-9);
    const passive = item.passive === true;
    const sloped = (j: number): boolean => items[j]!.plane !== undefined && (items[j]!.plane!.a !== 0 || items[j]!.plane!.b !== 0);
    const pi = planeOf(item);
    // Quem cobre o item: o já processado inteiro (profundidade constante) ou, com face inclinada de um dos lados, só onde está na frente.
    const hits = near.map((o) => {
      if (!sloped(i) && !sloped(o.idx)) return o.polygons;
      const po = planeOf(items[o.idx]!);
      // Mesmo plano (águas coplanares vizinhas): nenhuma cobre a outra por profundidade; vale a ordem de antes (o já processado cobre).
      if (mesmoPlano(po, pi)) return o.polygons;
      const region = frontRegion(po, pi, o.box, true);
      return region.length > 0 ? intersection(o.polygons, region) : [];
    });
    const visible = hits.length > 0 ? subtrairEmLotes(item.polygons, hits.filter((h) => h.length > 0)) : item.polygons;
    // Onde o item está na frente de um já processado de face inclinada, ele o cobre: tira o item dali (o corpo inclinado vinha antes
    // pela profundidade do ponto mais próximo e escondia indevidamente o que está na frente da sua parte alta).
    if (visible.length > 0 && !passive) {
      for (const o of near) {
        if (!sloped(i) && !sloped(o.idx)) continue;
        const po = planeOf(items[o.idx]!);
        if (mesmoPlano(po, pi)) continue;
        const region = frontRegion(pi, po, box);
        if (region.length === 0) continue;
        const covering = intersection(visible, region);
        if (covering.length === 0) continue;
        const rest = o.polygons.length > 0 ? differenceClipper(o.polygons, covering) : [];
        o.polygons = rest;
        out[o.idx] = rest;
      }
    }
    if (visible.length === 0) continue;
    const area0 = multiArea(visible);
    if (area0 < MIN_VISIBLE_AREA || (2 * area0) / multiPerimeter(visible) < MIN_VISIBLE_WIDTH) continue;
    out[i] = visible;
    if (!passive) grade.add({ box: boxOf(multiPoints(visible)), polygons: visible, idx: i });
  }
  return out;
}
