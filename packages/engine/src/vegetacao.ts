import { dist, pointInRing, type Vec2 } from '@hestia/geom';
import {
  isFloor,
  isPlanta,
  isPool,
  isSlab,
  isWall,
  isEspalhamento,
  LIMITES_VEGETACAO,
  levelElevation,
  poolOutline,
  poolTypeOf,
  type Espalhamento,
  type Id,
  type Planta,
  type Project,
} from '@hestia/model';
import { buildFrame, pointAt } from './frame.ts';

/** Planta produzida por um espalhamento: posição e medidas, sem ser elemento do projeto. */
export interface PlantaGerada {
  /** Id estável: `<espalhamento>#<n>`; n é a ordem de geração, que não muda quando uma borracha remove vizinhas. */
  id: string;
  espalhamentoId: Id;
  especieId: string;
  at: Vec2;
  altura: number;
  copa: number;
  giro: number;
  semente: number;
}

/** Gerador pseudoaleatório de 32 bits (mulberry32): mesma semente, mesma sequência, em qualquer máquina. */
export function aleatorio(seed: number): () => number {
  let a = (seed | 0) ^ 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Anel {
  ring: Vec2[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function anel(ring: Vec2[]): Anel | null {
  if (ring.length < 3) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const v of ring) {
    x0 = Math.min(x0, v.x);
    y0 = Math.min(y0, v.y);
    x1 = Math.max(x1, v.x);
    y1 = Math.max(y1, v.y);
  }
  return { ring, x0, y0, x1, y1 };
}

function dentro(a: Anel, pt: Vec2): boolean {
  return pt.x >= a.x0 && pt.x <= a.x1 && pt.y >= a.y0 && pt.y <= a.y1 && pointInRing(pt, a.ring);
}

/** Retângulo da parede (eixo + espessura) em planta; parede curva vira uma poligonal curta. */
function anelDeParede(p: Project, id: Id): Vec2[] {
  const w = p.elements[id];
  if (!isWall(w)) return [];
  const type = p.wallTypes[w.typeId];
  if (!type) return [];
  const f = buildFrame(w, type);
  if (!f) return [];
  const n = f.arc ? Math.max(4, Math.ceil(f.length / 0.5)) : 1;
  const lado1: Vec2[] = [];
  const lado2: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (f.length * i) / n;
    lado1.push(pointAt(f, t, f.sHi));
    lado2.push(pointAt(f, t, f.sLo));
  }
  return [...lado1, ...lado2.reverse()];
}

/** Regiões em que não se planta sem permissão: construção (paredes), piscinas e pisos/lajes do nível. */
export function regioesDeConstrucao(p: Project, levelId: Id, exceto?: Id): Anel[] {
  const out: Anel[] = [];
  for (const e of Object.values(p.elements)) {
    if ('levelId' in e && e.levelId !== levelId) continue;
    let ring: Vec2[] = [];
    if (isWall(e)) ring = anelDeParede(p, e.id);
    else if ((isFloor(e) || isSlab(e)) && e.id !== exceto) ring = e.boundary;
    else if (isPool(e)) ring = poolOutline(e, poolTypeOf(p.poolTypes, e.typeId));
    const a = anel(ring);
    if (a) out.push(a);
  }
  return out;
}

function distSegmento(pt: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function comprimentoTracado(t: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < t.length; i++) s += dist(t[i - 1]!, t[i]!);
  return s;
}

export function areaPoligono(r: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!;
    const b = r[(i + 1) % r.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Área aproximada coberta pelo espalhamento (m²): faixa do pincel, polígono da região ou faixa da cerca. */ // units-ok: comentário do código, não é texto de interface
export function areaDoEspalhamento(e: Pick<Espalhamento, 'forma' | 'tracado' | 'raio'>): number {
  if (e.forma === 'regiao') return areaPoligono(e.tracado);
  if (e.forma === 'cerca') return comprimentoTracado(e.tracado) * e.raio * 2;
  if (e.tracado.length === 1) return Math.PI * e.raio * e.raio;
  return comprimentoTracado(e.tracado) * e.raio * 2 + Math.PI * e.raio * e.raio;
}

function escolhe(mistura: Espalhamento['mistura'], r: number): Espalhamento['mistura'][number] {
  const total = mistura.reduce((s, m) => s + m.peso, 0);
  let x = r * total;
  for (const m of mistura) {
    x -= m.peso;
    if (x <= 0) return m;
  }
  return mistura[mistura.length - 1]!;
}

/** Contadores de diagnóstico (testes de fluidez): quantas vezes uma geração pesada rodou de fato. */
const estatisticaVegetacao = { geracoesEspalhamento: 0, geracoesLista: 0 };
export function estatisticasVegetacao(): { geracoesEspalhamento: number; geracoesLista: number } {
  return { ...estatisticaVegetacao };
}
export function zerarEstatisticasVegetacao(): void {
  estatisticaVegetacao.geracoesEspalhamento = 0;
  estatisticaVegetacao.geracoesLista = 0;
}

/** Dependências de construção do nível, por projeto imutável: uma leitura por projeto/ nível, nunca por planta. */
const DEPS_CONSTRUCAO = new WeakMap<Project, Map<Id, readonly object[]>>();

function depsDaConstrucao(p: Project, levelId: Id): readonly object[] {
  let porNivel = DEPS_CONSTRUCAO.get(p);
  if (!porNivel) {
    porNivel = new Map();
    DEPS_CONSTRUCAO.set(p, porNivel);
  }
  const guardado = porNivel.get(levelId);
  if (guardado) return guardado;
  const refs: object[] = [];
  for (const e of Object.values(p.elements)) {
    if (!('levelId' in e) || e.levelId !== levelId) continue;
    if (isWall(e) || isFloor(e) || isSlab(e) || isPool(e)) refs.push(e);
  }
  // Os tipos mudam a geometria dos bloqueios (espessura de parede, contorno de piscina): a identidade deles invalida.
  if (p.wallTypes) refs.push(p.wallTypes);
  if (p.poolTypes) refs.push(p.poolTypes);
  porNivel.set(levelId, refs);
  return refs;
}

export function mesmasReferencias(a: readonly object[], b: readonly object[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Plantas geradas por espalhamento, memoizadas pela própria regra + dependências de construção (identidade). */
const CACHE_ESPALHAMENTO = new WeakMap<Espalhamento, { deps: readonly object[]; lista: PlantaGerada[] }>();
/**
 * Memória por conteúdo (LRU curta): desfazer/refazer no histórico recria o objeto do espalhamento com o mesmo conteúdo
 * (o histórico aplica patches), e a regra inteira não precisa ser sorteada de novo.
 */
const CACHE_CONTEUDO_ESPALHAMENTO = new Map<string, { deps: readonly object[]; lista: PlantaGerada[] }>();
const CONTEUDO_MAX = 24;
function guardarLista(e: Espalhamento, deps: readonly object[], lista: PlantaGerada[]): void {
  CACHE_ESPALHAMENTO.set(e, { deps, lista });
  let chave: string;
  try {
    chave = `${e.id}|${JSON.stringify(e)}`;
  } catch {
    return;
  }
  CACHE_CONTEUDO_ESPALHAMENTO.delete(chave);
  CACHE_CONTEUDO_ESPALHAMENTO.set(chave, { deps, lista });
  while (CACHE_CONTEUDO_ESPALHAMENTO.size > CONTEUDO_MAX) {
    const primeira = CACHE_CONTEUDO_ESPALHAMENTO.keys().next().value;
    if (primeira === undefined) break;
    CACHE_CONTEUDO_ESPALHAMENTO.delete(primeira);
  }
}

/**
 * Plantas de um espalhamento. A saída depende só da regra (traçado, raio, densidade, mistura, variações, distância
 * mínima) e da semente: duas chamadas dão o mesmo resultado. O sorteio e a distância mínima rodam sobre TODAS as
 * candidatas; construção e borrachas só filtram depois. Assim apagar uma região ou construir uma parede não muda
 * as plantas vizinhas (as exceções do usuário continuam valendo). O resultado é memoizado por espalhamento e pelas
 * construções que o filtram: editar uma planta, selecionar ou alterar outro espalhamento não refaz este sorteio.
 */
export function plantasDoEspalhamento(p: Project, e: Espalhamento): PlantaGerada[] {
  const deps = depsDaConstrucao(p, e.levelId);
  const cache = CACHE_ESPALHAMENTO.get(e);
  if (cache && mesmasReferencias(cache.deps, deps)) return cache.lista;
  try {
    const porConteudo = CACHE_CONTEUDO_ESPALHAMENTO.get(`${e.id}|${JSON.stringify(e)}`);
    if (porConteudo && mesmasReferencias(porConteudo.deps, deps)) {
      CACHE_ESPALHAMENTO.set(e, { deps, lista: porConteudo.lista });
      return porConteudo.lista;
    }
  } catch {
    // conteúdo não serializável (não acontece no modelo): segue sem a memória por conteúdo
  }
  estatisticaVegetacao.geracoesEspalhamento += 1;
  const rnd = aleatorio(e.semente);
  const cand: Vec2[] = [];
  const max = LIMITES_VEGETACAO.plantasMaxPorEspalhamento;
  const alvo = Math.min(max, Math.round(
    e.forma === 'cerca' ? comprimentoTracado(e.tracado) * e.densidade : areaDoEspalhamento(e) * e.densidade,
  ));
  if (alvo <= 0 || e.tracado.length === 0) {
    const vazio: PlantaGerada[] = [];
    guardarLista(e, deps, vazio);
    return vazio;
  }

  if (e.forma === 'cerca') {
    const passo = 1 / e.densidade;
    const desvio = Math.min(e.raio, passo * 0.25);
    let resto = 0;
    for (let i = 1; i < e.tracado.length && cand.length < alvo; i++) {
      const a = e.tracado[i - 1]!;
      const b = e.tracado[i]!;
      const l = dist(a, b);
      if (l < 1e-9) continue;
      const ux = (b.x - a.x) / l;
      const uy = (b.y - a.y) / l;
      for (let s = resto; s <= l + 1e-9 && cand.length < alvo; s += passo) {
        const o = (rnd() * 2 - 1) * desvio;
        cand.push({ x: a.x + ux * s - uy * o, y: a.y + uy * s + ux * o });
        resto = s + passo - l;
      }
    }
  } else {
    // Dardos em caixa, com grade para a distância mínima. Tentativas limitadas: nunca laço sem fim.
    const pts = e.tracado;
    const r = e.forma === 'pincelada' ? e.raio : 0;
    const xs = pts.map((v) => v.x);
    const ys = pts.map((v) => v.y);
    const x0 = Math.min(...xs) - r;
    const y0 = Math.min(...ys) - r;
    const x1 = Math.max(...xs) + r;
    const y1 = Math.max(...ys) + r;
    const anelRegiao = e.forma === 'regiao' ? anel(pts) : null;
    const celula = Math.max(e.distanciaMinima, 0.05);
    const grade = new Map<string, Vec2[]>();
    const chave = (x: number, y: number): string => `${Math.floor(x / celula)},${Math.floor(y / celula)}`;
    const livre = (c: Vec2): boolean => {
      const cx = Math.floor(c.x / celula);
      const cy = Math.floor(c.y / celula);
      for (let ix = cx - 1; ix <= cx + 1; ix++) {
        for (let iy = cy - 1; iy <= cy + 1; iy++) {
          for (const q of grade.get(`${ix},${iy}`) ?? []) if (Math.hypot(q.x - c.x, q.y - c.y) < e.distanciaMinima) return false;
        }
      }
      return true;
    };
    let tentativas = 0;
    const maxTent = alvo * 12 + 200;
    while (cand.length < alvo && tentativas++ < maxTent) {
      const c = { x: x0 + rnd() * (x1 - x0), y: y0 + rnd() * (y1 - y0) };
      if (e.forma === 'regiao') {
        if (!anelRegiao || !dentro(anelRegiao, c)) continue;
      } else {
        let ok = pts.length === 1 ? Math.hypot(c.x - pts[0]!.x, c.y - pts[0]!.y) <= r : false;
        for (let i = 1; i < pts.length && !ok; i++) ok = distSegmento(c, pts[i - 1]!, pts[i]!) <= r;
        if (!ok) continue;
      }
      if (!livre(c)) continue;
      cand.push(c);
      const k = chave(c.x, c.y);
      const g = grade.get(k);
      if (g) g.push(c);
      else grade.set(k, [c]);
    }
  }

  const bloqueios = e.permitirSobreConstrucao ? [] : regioesDeConstrucao(p, e.levelId, e.hospedeiroId);
  const out: PlantaGerada[] = [];
  cand.forEach((c, n) => {
    // O sorteio de cada planta é consumido sempre, mesmo se ela for filtrada: as demais não mudam.
    const item = escolhe(e.mistura, rnd());
    const esc = Math.max(0.05, 1 + (rnd() * 2 - 1) * e.variacaoEscala);
    const giro = rnd() * Math.PI * 2 * e.variacaoGiro;
    const semente = Math.floor(rnd() * 1e9);
    if (e.borrachas.some((b) => Math.hypot(b.at.x - c.x, b.at.y - c.y) <= b.raio)) return;
    if (bloqueios.some((b) => dentro(b, c))) return;
    out.push({ id: `${e.id}#${n}`, espalhamentoId: e.id, especieId: item.especieId, at: c, altura: item.altura * esc, copa: item.copa * esc, giro, semente });
  });
  guardarLista(e, deps, out);
  return out;
}

/** Toda a vegetação pontual de um nível, já em lista única: plantas inseridas e plantas dos espalhamentos. */
export interface PlantaDoProjeto {
  id: string;
  origem: 'planta' | 'espalhamento';
  levelId: Id;
  especieId: string;
  at: Vec2;
  altura: number;
  copa: number;
  giro: number;
  semente: number;
  /** Cota (m) do pé da planta: nível + deslocamento. A vista 3D e o render podem trocar por uma amostra do terreno. */
  z: number;
  /** `false` quando a planta não esconde o que está atrás; ausente = esconde. */
  ocultaAtras?: boolean;
}

const CACHE_PLANTA = new WeakMap<Planta, { z: number; q: PlantaDoProjeto }>();
const CACHE_ESP_PROJ = new WeakMap<Espalhamento, { lista: PlantaGerada[]; z: number; wrappers: PlantaDoProjeto[] }>();
const CACHE_ELEMENTOS = new WeakMap<Project, ReadonlyArray<Planta | Espalhamento>>();

function elementosDeVegetacaoOrdenados(p: Project): ReadonlyArray<Planta | Espalhamento> {
  let els = CACHE_ELEMENTOS.get(p);
  if (!els) {
    els = Object.values(p.elements)
      .filter((e): e is Planta | Espalhamento => isPlanta(e) || isEspalhamento(e))
      .sort((a, b) => a.order - b.order);
    CACHE_ELEMENTOS.set(p, els);
  }
  return els;
}

function wrapperDaPlanta(p: Project, e: Planta): PlantaDoProjeto {
  const z = levelElevation(p, e.levelId) + e.cotaBase + (e.hospedeiro === 'vaso' ? (e.vasoAltura ?? 0) : 0);
  const guardado = CACHE_PLANTA.get(e);
  if (guardado && guardado.z === z) return guardado.q;
  const q: PlantaDoProjeto = { id: e.id, origem: 'planta', levelId: e.levelId, especieId: e.especieId, at: e.at, altura: e.altura, copa: e.copa, giro: e.giro, semente: e.semente, z, ...(e.ocultaAtras === false ? { ocultaAtras: false } : {}) };
  CACHE_PLANTA.set(e, { z, q });
  return q;
}

function wrappersDoEspalhamento(p: Project, e: Espalhamento): PlantaDoProjeto[] {
  const lista = plantasDoEspalhamento(p, e);
  const z = levelElevation(p, e.levelId);
  const guardado = CACHE_ESP_PROJ.get(e);
  if (guardado && guardado.lista === lista && guardado.z === z) return guardado.wrappers;
  const wrappers = lista.map((g): PlantaDoProjeto => ({
    id: g.id, origem: 'espalhamento', levelId: e.levelId, especieId: g.especieId, at: g.at, altura: g.altura, copa: g.copa, giro: g.giro, semente: g.semente, z, ...(e.ocultaAtras === false ? { ocultaAtras: false } : {}),
  }));
  CACHE_ESP_PROJ.set(e, { lista, z, wrappers });
  return wrappers;
}

interface CacheListaVegetacao {
  lista: PlantaDoProjeto[];
  filtradas: WeakMap<ReadonlySet<Id>, PlantaDoProjeto[]>;
}

const CACHE_LISTA = new WeakMap<Project, Map<string, CacheListaVegetacao>>();

export const donoDaPlantaLista = (q: PlantaDoProjeto): Id => {
  if (q.origem !== 'espalhamento') return q.id;
  const i = q.id.lastIndexOf('#');
  return i >= 0 ? q.id.slice(0, i) : q.id;
};

export function plantasDoProjeto(p: Project, levelId?: Id, ocultos?: ReadonlySet<Id>): PlantaDoProjeto[] {
  let porNivel = CACHE_LISTA.get(p);
  if (!porNivel) {
    porNivel = new Map();
    CACHE_LISTA.set(p, porNivel);
  }
  const chave = levelId ?? '*';
  let cache = porNivel.get(chave);
  if (!cache) {
    estatisticaVegetacao.geracoesLista += 1;
    const out: PlantaDoProjeto[] = [];
    for (const e of elementosDeVegetacaoOrdenados(p)) {
      if (levelId && e.levelId !== levelId) continue;
      if (isPlanta(e)) out.push(wrapperDaPlanta(p, e));
      else for (const q of wrappersDoEspalhamento(p, e)) out.push(q);
    }
    cache = { lista: out, filtradas: new WeakMap() };
    porNivel.set(chave, cache);
  }
  if (!ocultos || ocultos.size === 0) return cache.lista;
  let filtrada = cache.filtradas.get(ocultos);
  if (filtrada) return filtrada;
  filtrada = cache.lista.filter((q) => !ocultos.has(donoDaPlantaLista(q)));
  cache.filtradas.set(ocultos, filtrada);
  return filtrada;
}

export * from './vegetacaoConsulta.ts';
export * from './vegetacaoTrepadeira.ts';

export type { Planta };
