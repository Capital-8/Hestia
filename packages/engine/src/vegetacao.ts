import { convexHull, dist, pointInRing, type Vec2 } from '@hestia/geom';
import {
  isFloor,
  isPlanta,
  isPool,
  isSlab,
  isTerrain,
  isTerrainRegion,
  isWall,
  isEspalhamento,
  isTrepadeira,
  LIMITES_VEGETACAO,
  MATERIAL_TERRENO_PADRAO,
  materialExplicitoDaRegiao,
  materialExplicitoDoTerreno,
  levelElevation,
  poolOutline,
  poolTypeOf,
  portePorAltura,
  wallBaseElevation,
  wallHeight,
  type Espalhamento,
  type Id,
  type Planta,
  type PortePlanta,
  type Project,
  type Terrain,
  type Trepadeira,
} from '@hestia/model';
import { buildFrame, normalAt, pointAt } from './frame.ts';
import { servicoTerreno } from './kernelTerrenoServico.ts';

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

function areaPoligono(r: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!;
    const b = r[(i + 1) % r.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Área aproximada coberta pelo espalhamento (m²): faixa do pincel, polígono da região ou faixa da cerca. */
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

/**
 * Plantas de um espalhamento. A saída depende só da regra (traçado, raio, densidade, mistura, variações, distância
 * mínima) e da semente: duas chamadas dão o mesmo resultado. O sorteio e a distância mínima rodam sobre TODAS as
 * candidatas; construção e borrachas só filtram depois. Assim apagar uma região ou construir uma parede não muda
 * as plantas vizinhas (as exceções do usuário continuam valendo).
 */
export function plantasDoEspalhamento(p: Project, e: Espalhamento): PlantaGerada[] {
  const rnd = aleatorio(e.semente);
  const cand: Vec2[] = [];
  const max = LIMITES_VEGETACAO.plantasMaxPorEspalhamento;
  const alvo = Math.min(max, Math.round(
    e.forma === 'cerca' ? comprimentoTracado(e.tracado) * e.densidade : areaDoEspalhamento(e) * e.densidade,
  ));
  if (alvo <= 0 || e.tracado.length === 0) return [];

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
}

export function plantasDoProjeto(p: Project, levelId?: Id, ocultos?: ReadonlySet<Id>): PlantaDoProjeto[] {
  const out: PlantaDoProjeto[] = [];
  const els = Object.values(p.elements).sort((a, b) => ('order' in a && 'order' in b ? a.order - b.order : 0));
  for (const e of els) {
    if (ocultos?.has(e.id)) continue;
    if (isPlanta(e) && (!levelId || e.levelId === levelId)) {
      out.push({ id: e.id, origem: 'planta', levelId: e.levelId, especieId: e.especieId, at: e.at, altura: e.altura, copa: e.copa, giro: e.giro, semente: e.semente, z: levelElevation(p, e.levelId) + e.cotaBase + (e.hospedeiro === 'vaso' ? (e.vasoAltura ?? 0) : 0) });
    } else if (isEspalhamento(e) && (!levelId || e.levelId === levelId)) {
      const z = levelElevation(p, e.levelId);
      for (const g of plantasDoEspalhamento(p, e)) out.push({ id: g.id, origem: 'espalhamento', levelId: e.levelId, especieId: g.especieId, at: g.at, altura: g.altura, copa: g.copa, giro: g.giro, semente: g.semente, z });
    }
  }
  return out;
}

/** Linha do quantitativo de vegetação por espécie. */
export interface LinhaQuantitativoVegetacao {
  especieId: string;
  quantidade: number;
  porte: PortePlanta;
  alturaMedia: number;
  copaMedia: number;
}

export interface QuantitativoVegetacao {
  linhas: LinhaQuantitativoVegetacao[];
  total: number;
  /** Área (m²) coberta por forração (espalhamento de plantas de porte pequeno): soma das áreas das regiões e faixas. */
  areaForracao: number;
  /** Área (m²) de grama da superfície do terreno e das regiões de terreno com material de grama (`mat_grama`). */
  areaGrama: number;
}

function areaDaBordaTerreno(t: Terrain): number {
  const pts: Vec2[] = [];
  if (t.borda && t.borda.length >= 6) {
    for (let i = 0; i + 1 < t.borda.length; i += 2) pts.push({ x: t.borda[i]!, y: t.borda[i + 1]! });
    return areaPoligono(pts);
  }
  for (let i = 0; i + 2 < t.pontos.length; i += 3) pts.push({ x: t.pontos[i]!, y: t.pontos[i + 1]! });
  for (const c of t.curvas) for (let i = 0; i + 1 < c.xy.length; i += 2) pts.push({ x: c.xy[i]!, y: c.xy[i + 1]! });
  for (const q of t.quebras) for (let i = 0; i + 2 < q.xyz.length; i += 3) pts.push({ x: q.xyz[i]!, y: q.xyz[i + 1]! });
  const h = convexHull(pts);
  return h.length >= 3 ? areaPoligono(h) : 0;
}

function areaGramaDoProjeto(p: Project): number {
  const regioes = Object.values(p.elements).filter(isTerrainRegion);
  let total = 0;
  for (const t of Object.values(p.elements).filter(isTerrain)) {
    const areaTerreno = areaDaBordaTerreno(t);
    const materialTerreno = materialExplicitoDoTerreno(p, t) ?? MATERIAL_TERRENO_PADRAO;
    const regs = regioes.filter((r) => r.terrenoId === t.id);
    const areaRegiao = (r: (typeof regs)[number]): number => areaPoligono(r.contorno);
    const materialRegiao = (r: (typeof regs)[number]): string => materialExplicitoDaRegiao(p, r) ?? MATERIAL_TERRENO_PADRAO;
    if (materialTerreno === MATERIAL_TERRENO_PADRAO) {
      const naoGrama = regs.filter((r) => materialRegiao(r) !== MATERIAL_TERRENO_PADRAO).reduce((s, r) => s + areaRegiao(r), 0);
      total += Math.max(0, areaTerreno - naoGrama);
    } else {
      total += regs.filter((r) => materialRegiao(r) === MATERIAL_TERRENO_PADRAO).reduce((s, r) => s + areaRegiao(r), 0);
    }
  }
  return total;
}

/** Quantitativo por espécie, com porte pela altura média; a área de forração soma espalhamentos de porte pequeno. */
export function quantitativoVegetacao(p: Project, levelId?: Id): QuantitativoVegetacao {
  const mapa = new Map<string, { n: number; h: number; c: number }>();
  for (const pl of plantasDoProjeto(p, levelId)) {
    const m = mapa.get(pl.especieId) ?? { n: 0, h: 0, c: 0 };
    m.n += 1;
    m.h += pl.altura;
    m.c += pl.copa;
    mapa.set(pl.especieId, m);
  }
  const linhas = [...mapa.entries()]
    .map(([especieId, m]) => ({ especieId, quantidade: m.n, porte: portePorAltura(m.h / m.n), alturaMedia: m.h / m.n, copaMedia: m.c / m.n }))
    .sort((a, b) => (a.especieId < b.especieId ? -1 : 1));
  let areaForracao = 0;
  for (const e of Object.values(p.elements)) {
    if (!isEspalhamento(e) || (levelId && e.levelId !== levelId)) continue;
    const alt = e.mistura.reduce((s, m) => s + m.altura * m.peso, 0) / e.mistura.reduce((s, m) => s + m.peso, 0);
    if (e.forma !== 'cerca' && portePorAltura(alt) === 'pequeno') areaForracao += areaDoEspalhamento(e);
  }
  return { linhas, total: linhas.reduce((s, l) => s + l.quantidade, 0), areaForracao, areaGrama: areaGramaDoProjeto(p) };
}

/** Folha de trepadeira numa face de parede: posição 3D, normal da face e tamanho. */
export interface FolhaTrepadeira {
  pos: [number, number, number];
  normal: Vec2;
  escala: number;
  giro: number;
  semente: number;
}

/**
 * Pontos de folhagem de uma trepadeira ou jardim vertical. A cobertura é a fração da face preenchida; portas e
 * janelas da parede viram vazios (com a folga pedida), e a camada de folhas tem a espessura pedida.
 */
export function folhasDaTrepadeira(p: Project, t: Trepadeira): FolhaTrepadeira[] {
  const w = p.elements[t.hostId];
  if (!isWall(w)) return [];
  const type = p.wallTypes[w.typeId];
  if (!type) return [];
  const f = buildFrame(w, type);
  if (!f) return [];
  const base = wallBaseElevation(p, w);
  const alturaMax = Math.min(t.altura, wallHeight(p, w));
  const sFace = t.face === 'a' ? f.sHi : f.sLo;
  const sinal = t.face === 'a' ? 1 : -1;
  const vaos: { u0: number; u1: number; z0: number; z1: number }[] = [];
  for (const o of Object.values(p.elements)) {
    if ((o.kind !== 'door' && o.kind !== 'window') || o.hostId !== w.id) continue;
    const ot = p.openingTypes[o.typeId];
    if (!ot) continue;
    const alt = o.heightOverride ?? ot.height;
    const sill = o.sillOverride ?? ot.sill;
    vaos.push({ u0: o.offset - ot.width / 2 - t.folgaAberturas, u1: o.offset + ot.width / 2 + t.folgaAberturas, z0: sill - t.folgaAberturas, z1: sill + alt + t.folgaAberturas });
  }
  const rnd = aleatorio(t.semente);
  const l0 = f.length * t.de;
  const l1 = f.length * t.ate;
  const area = (l1 - l0) * alturaMax;
  // Uma folha a cada ~0,08 m² cheio: 12 por m² na cobertura total. Teto para não explodir em muros longos.
  const n = Math.min(40000, Math.round(area * 12 * t.cobertura));
  const out: FolhaTrepadeira[] = [];
  for (let i = 0; i < n; i++) {
    const u = l0 + rnd() * (l1 - l0);
    // Mais densa embaixo, rala em cima: a trepadeira sobe a partir do solo.
    const v = Math.pow(rnd(), 1.4) * alturaMax;
    const esc = 0.7 + rnd() * 0.6;
    const giro = rnd() * Math.PI * 2;
    const semente = Math.floor(rnd() * 1e9);
    const prof = rnd() * t.espessura;
    if (vaos.some((o) => u >= o.u0 && u <= o.u1 && v >= o.z0 && v <= o.z1)) continue;
    const nrm = normalAt(f, u);
    const pos = pointAt(f, u, sFace + sinal * prof);
    out.push({ pos: [pos.x, pos.y, base + v], normal: { x: nrm.x * sinal, y: nrm.y * sinal }, escala: esc, giro, semente });
  }
  return out;
}

export function trepadeirasDoNivel(p: Project, levelId: Id): Trepadeira[] {
  return Object.values(p.elements).filter(isTrepadeira).filter((t) => t.levelId === levelId);
}

export type { Planta };

/**
 * Plantas do projeto já assentadas no terreno: quem está no terreno (planta com hospedeiro 'terreno' e espalhamento sem
 * laje) ganha a cota do terreno no ponto, pelo kernel de terreno; sem terreno ou sem kernel, vale a cota do nível.
 * Plantas em laje ou vaso mantêm a cota calculada. Uma consulta em lote para todos os pontos.
 */
export function plantasAssentadas(p: Project, ocultos?: ReadonlySet<Id>, levelId?: Id): PlantaDoProjeto[] {
  const lista = plantasDoProjeto(p, levelId, ocultos);
  if (lista.length === 0) return lista;
  const noTerreno = lista.filter((q) => {
    if (q.origem === 'espalhamento') return !(p.elements[q.id.split('#')[0]!] as Espalhamento | undefined)?.hospedeiroId;
    const e = p.elements[q.id];
    return isPlanta(e) && e.hospedeiro === 'terreno';
  });
  if (noTerreno.length === 0) return lista;
  let cotas: ReturnType<ReturnType<typeof servicoTerreno>['cotaDoTerreno']> = null;
  try {
    cotas = servicoTerreno().cotaDoTerreno(p, noTerreno.map((q) => q.at), 1);
  } catch {
    cotas = null;
  }
  if (!cotas) return lista;
  const porId = new Map<string, number>();
  noTerreno.forEach((q, i) => {
    const z = cotas![i]?.z;
    if (typeof z === 'number' && Number.isFinite(z)) porId.set(q.id, z);
  });
  return lista.map((q) => (porId.has(q.id) ? { ...q, z: porId.get(q.id)! + (p.elements[q.id] && isPlanta(p.elements[q.id]) ? (p.elements[q.id] as Planta).cotaBase : 0) } : q));
}
