/**
 * Encontros das pontas de cada lance com o que existe no modelo: patamar, laje/piso (só a camada de concreto), viga (ou
 * parede de concreto) ou nada. Nada é inventado: sem elemento real não há apoio.
 */
import { pointInRing, type Vec2 } from '@hestia/geom';
import { beamElevationSpan, beamPolygon } from './beam.ts';
import { contornoDoPatamar, espessuraPatamar, lancesDaEscada, type LanceEscada } from './escadaGeometria.ts';
import { levelElevation, stairBaseZ, stairTopZ, wallBaseElevation, wallHeight } from './queries.ts';
import { slabRiseAt } from './slab.ts';
import type { Stair, StairType } from './stairTypes.ts';
import { isBeam, isFloor, isSlab, isWall, type Element, type Floor, type Project, type Slab, type Wall } from './types.ts';
import { faixaEstrutural, wallThicknessOf } from './wallType.ts';

export interface VigaNoEncontro {
  id: string;
  nome: string;
  /** Seção em centímetros, "15x40". */
  secao: string;
  z0: number;
  z1: number;
}

/** Cortes de uma viga por uma linha do lance, em `u` (distância para fora a partir da ponta). */
export interface VigaNaLinha extends VigaNoEncontro {
  u0: number;
  u1: number;
}

export interface NaLinha {
  /** Até onde vai o concreto da laje/patamar. */
  alcance: number;
  perto: VigaNaLinha | null;
  longe: VigaNaLinha | null;
}

export interface Encontro {
  lado: 'ini' | 'fim';
  tipo: 'patamar' | 'laje' | 'viga' | 'nada';
  /** Faces de cima e de baixo do concreto que recebe o lance. */
  zTopo: number;
  zFundo: number;
  /** Lance alinhado do outro lado do patamar (escada reta) e o vão entre as duas pontas. */
  continuo: { lance: LanceEscada; vao: number } | null;
  naLinha: (f: number) => NaLinha;
}

interface Apoio extends VigaNoEncontro {
  poly: Vec2[];
  dir: Vec2;
}

interface Placa {
  poly: Vec2[];
  furos: Vec2[][];
  zTopo: (p: Vec2) => number;
  esp: number;
}

export interface VizinhosEscada {
  apoios: Apoio[];
  placas: Placa[];
  /** Dependências de conteúdo para o cache: os elementos vizinhos e os tipos deles. */
  deps: unknown[];
}

const MARGEM = 1.5;

/** Intervalos de `t` em que a reta `origem + dir*t` está dentro do anel. */
export function intervalosNoAnel(poly: readonly Vec2[], origem: Vec2, dir: Vec2): Array<[number, number]> {
  if (poly.length < 3) return [];
  const ts: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const den = dir.x * ey - dir.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p.x - origem.x) * ey - (p.y - origem.y) * ex) / den;
    const u = ((origem.x - p.x) * dir.y - (origem.y - p.y) * dir.x) / -den;
    if (u >= -1e-9 && u <= 1 + 1e-9 && Number.isFinite(t)) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const unicos: number[] = [];
  for (const t of ts) if (!unicos.length || Math.abs(t - unicos[unicos.length - 1]!) > 1e-9) unicos.push(t);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < unicos.length; i++) {
    const a = unicos[i]!;
    const b = unicos[i + 1]!;
    const m = { x: origem.x + dir.x * ((a + b) / 2), y: origem.y + dir.y * ((a + b) / 2) };
    if (b > a + 1e-12 && pointInRing(m, poly as Vec2[])) out.push([a, b]);
  }
  return out;
}

const ehConcreto = (project: Project, camadas: readonly { function: string; materialId: string }[]): boolean =>
  camadas.some((c) => {
    if (c.function !== 'structure') return false;
    const m = project.materials[c.materialId];
    // A hachura do material pode ser trocada pelo usuário; o identificador e o nome também dizem que é concreto.
    return !m || m.hatch === 'concrete' || m.hatch === 'rcConcrete' || /concret|b[eé]ton|hormig|calcestruzzo/i.test(`${c.materialId} ${m.name}`);
  });

/** Vigas, paredes de concreto, lajes e pisos ao redor da escada. */
export function vizinhosDaEscada(project: Project, stair: Stair, z0: number, z1: number): VizinhosEscada {
  const out: VizinhosEscada = { apoios: [], placas: [], deps: [] };
  const pts = stair.components.flatMap((c) =>
    (c.kind === 'landing' ? c.boundary : [...c.boundaryLeft, ...c.boundaryRight]).flatMap((q) => [q.a, q.b]),
  );
  if (pts.length === 0) return out;
  const box = [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))] as const;
  const perto = (poly: readonly Vec2[]): boolean => {
    let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of poly) {
      a = Math.min(a, p.x);
      b = Math.min(b, p.y);
      c = Math.max(c, p.x);
      d = Math.max(d, p.y);
    }
    return c >= box[0] - MARGEM && a <= box[2] + MARGEM && d >= box[1] - MARGEM && b <= box[3] + MARGEM;
  };
  const foraDaAltura = (zb: number, zt: number): boolean => zt < z0 - 1 || zb > z1 + 1;
  const candidatos: Element[] = [];
  for (const e of Object.values(project.elements)) if (isBeam(e) || isWall(e) || isSlab(e) || isFloor(e)) candidatos.push(e);
  candidatos.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const e of candidatos) {
    if (isBeam(e)) {
      const t = project.beamTypes?.[e.typeId];
      if (!t) continue;
      const span = beamElevationSpan(project, e, t);
      const poly = beamPolygon(e, t);
      if (foraDaAltura(span.z0, span.z1) || poly.length < 3 || !perto(poly)) continue;
      const len = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) || 1;
      const marca = (e as { marca?: string; mark?: string }).marca ?? (e as { mark?: string }).mark;
      out.apoios.push({
        id: e.id,
        nome: marca?.trim() ? marca.trim() : e.id,
        secao: `${Math.round(t.width * 100)}x${Math.round(t.depth * 100)}`,
        z0: span.z0,
        z1: span.z1,
        poly,
        dir: { x: (e.b.x - e.a.x) / len, y: (e.b.y - e.a.y) / len },
      });
      out.deps.push(e, t);
    } else if (isWall(e)) {
      const w = e as Wall;
      const t = project.wallTypes[w.typeId];
      if (!t || !ehConcreto(project, t.layers)) continue;
      const zb = wallBaseElevation(project, w);
      const zt = zb + wallHeight(project, w);
      const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      if (!(len > 1e-9) || foraDaAltura(zb, zt)) continue;
      const dir = { x: (w.b.x - w.a.x) / len, y: (w.b.y - w.a.y) / len };
      const h = Math.max(0.01, wallThicknessOf(t)) / 2;
      const poly = [
        { x: w.a.x - dir.y * h, y: w.a.y + dir.x * h },
        { x: w.b.x - dir.y * h, y: w.b.y + dir.x * h },
        { x: w.b.x + dir.y * h, y: w.b.y - dir.x * h },
        { x: w.a.x + dir.y * h, y: w.a.y - dir.x * h },
      ];
      if (!perto(poly)) continue;
      const marca = (w as { mark?: string }).mark;
      out.apoios.push({ id: w.id, nome: marca?.trim() ? marca.trim() : w.id, secao: `${Math.round(h * 200)}`, z0: zb, z1: zt, poly, dir });
      out.deps.push(e, t);
    } else {
      const s = e as Slab | Floor;
      const t = isSlab(e) ? project.slabTypes[s.typeId] : project.floorTypes[s.typeId];
      if (!t || !ehConcreto(project, t.layers) || s.boundary.length < 3 || !perto(s.boundary)) continue;
      const faixa = faixaEstrutural(t);
      const base = levelElevation(project, s.levelId) + s.heightOffset - faixa.recuo;
      if (foraDaAltura(base - faixa.espessura, base)) continue;
      const slope = isSlab(e) ? e.slope : null;
      out.placas.push({ poly: s.boundary, furos: s.holes, zTopo: (p) => base + slabRiseAt(slope, p), esp: faixa.espessura });
      out.deps.push(e, t);
    }
  }
  return out;
}

/**
 * Até onde o concreto `alcance` (ao longo de `dir` desde `tip`) pode ser usado para a ponta da barra ficar com o
 * cobrimento também de uma borda em viés ou de um canto. Borda de esquadro não muda nada.
 */
export function alcanceComCobrimento(poly: readonly Vec2[], tip: Vec2, dir: Vec2, alcance: number): number {
  const folga = 0.029;
  const perto = (s: number): number => {
    const q = { x: tip.x + dir.x * s, y: tip.y + dir.y * s };
    return Math.min(
      ...poly.map((a, i) => {
        const b = poly[(i + 1) % poly.length]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t);
      }),
    );
  };
  let r = alcance;
  while (r > folga + 0.005 && alcance - r < 0.2 && perto(r - folga) < 0.0255) r -= 0.002;
  return r;
}

/** Concreto da placa (menos os furos) que começa junto da ponta: até onde vai, ou 0. */
function alcanceDaPlaca(p: Placa, tip: Vec2, dir: Vec2): number {
  let faixas = intervalosNoAnel(p.poly, tip, dir);
  for (const furo of p.furos) {
    for (const [a, b] of intervalosNoAnel(furo, tip, dir)) {
      faixas = faixas.flatMap(([x, y]): Array<[number, number]> => {
        if (b <= x || a >= y) return [[x, y]];
        const r: Array<[number, number]> = [];
        if (a > x) r.push([x, a]);
        if (b < y) r.push([b, y]);
        return r;
      });
    }
  }
  const f = faixas.find(([a, b]) => a <= 0.25 && b > 0.05);
  return f ? f[1] : 0;
}

function vigasNaLinha(apoios: readonly Apoio[], tip: Vec2, dir: Vec2, zRef: number, ate: number): { perto: VigaNaLinha | null; longe: VigaNaLinha | null } {
  let perto: VigaNaLinha | null = null;
  let longe: VigaNaLinha | null = null;
  for (const a of apoios) {
    if (Math.abs(a.dir.x * dir.x + a.dir.y * dir.y) > 0.7) continue;
    if (a.z1 < zRef - 0.3 || (a.z1 > zRef + 0.1 && a.z0 > zRef - 0.05)) continue;
    for (const [u0, u1] of intervalosNoAnel(a.poly, tip, dir)) {
      if (u1 <= 0.005 || u0 > ate) continue;
      const v: VigaNaLinha = { id: a.id, nome: a.nome, secao: a.secao, z0: a.z0, z1: Math.min(a.z1, zRef), u0, u1 };
      if (!perto || u0 < perto.u0) perto = v;
      if (!longe || u1 > longe.u1) longe = v;
    }
  }
  return { perto, longe };
}

/** Lance alinhado com `l` do outro lado do patamar vizinho. */
function alinhado(stair: Stair, lances: readonly LanceEscada[], l: LanceEscada, lado: 'ini' | 'fim'): { lance: LanceEscada; vao: number } | null {
  const viz = lado === 'ini' ? l.ci - 2 : l.ci + 2;
  const o = lances.find((x) => x.ci === viz);
  if (!o || stair.components[lado === 'ini' ? l.ci - 1 : l.ci + 1]?.kind !== 'landing') return null;
  if (o.eixo.x * l.eixo.x + o.eixo.y * l.eixo.y < 0.999) return null;
  const [antes, depois] = lado === 'ini' ? [o, l] : [l, o];
  const dx = depois.origem.x - antes.origem.x;
  const dy = depois.origem.y - antes.origem.y;
  const lateral = Math.abs(-dx * l.eixo.y + dy * l.eixo.x);
  const vao = dx * l.eixo.x + dy * l.eixo.y - antes.L;
  return lateral < 0.05 && Math.abs(o.largura - l.largura) < 0.05 && vao > 0 ? { lance: o, vao } : null;
}

export function encontroDoLance(
  stair: Stair,
  tipo: StairType,
  lances: readonly LanceEscada[],
  viz: VizinhosEscada,
  l: LanceEscada,
  lado: 'ini' | 'fim',
): Encontro {
  const zPonta = lado === 'ini' ? l.za : l.zb;
  const sPonta = lado === 'ini' ? 0 : l.L;
  const dir = lado === 'ini' ? { x: -l.eixo.x, y: -l.eixo.y } : l.eixo;
  const comp = stair.components[lado === 'ini' ? l.ci - 1 : l.ci + 1];
  if (comp?.kind === 'landing') {
    const poly = contornoDoPatamar(comp);
    const terminal = !stair.components[lado === 'ini' ? l.ci - 2 : l.ci + 2];
    const alcanceEm = (f: number): number => {
      const faixa = intervalosNoAnel(poly, l.ponto(sPonta, f), dir).find(([a, b]) => a <= 0.05 && b > 0);
      return faixa ? alcanceComCobrimento(poly, l.ponto(sPonta, f), dir, faixa[1]) : 0;
    };
    return {
      lado,
      tipo: 'patamar',
      zTopo: zPonta,
      zFundo: zPonta - espessuraPatamar(tipo),
      continuo: alinhado(stair, lances, l, lado),
      // Patamar entre lances é a laje simples da própria escada, sem viga; só o da saída ou da chegada pode ter.
      naLinha: (f) => {
        const alcance = alcanceEm(f);
        const vigas = terminal ? vigasNaLinha(viz.apoios, l.ponto(sPonta, f), dir, zPonta, alcance + 0.05) : { perto: null, longe: null };
        return { alcance, ...vigas };
      },
    };
  }
  const meio = l.ponto(sPonta, 0.5);
  let placa: Placa | null = null;
  let zPlaca = -Infinity;
  for (const p of viz.placas) {
    const z = p.zTopo({ x: meio.x + dir.x * 0.1, y: meio.y + dir.y * 0.1 });
    if (z < zPonta - 0.3 || z > zPonta + 0.05 || z <= zPlaca || alcanceDaPlaca(p, meio, dir) <= 0) continue;
    placa = p;
    zPlaca = z;
  }
  const zRef = placa ? zPlaca : zPonta;
  const naLinha = (f: number): NaLinha => {
    const tip = l.ponto(sPonta, f);
    const alcance = placa ? alcanceDaPlaca(placa, tip, dir) : 0;
    // Só a viga junto do canto recebe o lance; uma viga afastada sob a laje não é apoio da escada.
    return { alcance, ...vigasNaLinha(viz.apoios, tip, dir, zRef, placa ? Math.min(alcance, 0.5) : 0.2) };
  };
  if (placa) return { lado, tipo: 'laje', zTopo: zPlaca, zFundo: zPlaca - placa.esp, continuo: null, naLinha };
  const v = naLinha(0.5).longe;
  if (v) return { lado, tipo: 'viga', zTopo: v.z1, zFundo: v.z0, continuo: null, naLinha };
  return { lado, tipo: 'nada', zTopo: zPonta, zFundo: lado === 'ini' && l.ci === 0 ? zPonta : -Infinity, continuo: null, naLinha };
}

/** Viga (ou parede de concreto) em que o lance morre, junto do canto da ponta. */
export const vigaNoCanto = (n: NaLinha): VigaNaLinha | null => (n.perto && n.perto.u0 <= 0.2 ? n.perto : null);

const apoiosPorProjeto = new WeakMap<Project['elements'], Element[]>();

/**
 * O último lance morre numa viga (ou parede de concreto)? Decide, no corpo 3D, se existe a faixa de concreto atrás do
 * último espelho. Filtro barato primeiro: só olha a escada a fundo quando há viga perto da chegada.
 */
export function vigaNaChegada(project: Project, stair: Stair, tipo: StairType): boolean {
  if (stair.components[stair.components.length - 1]?.kind !== 'run') return false;
  let apoios = apoiosPorProjeto.get(project.elements);
  if (!apoios) apoiosPorProjeto.set(project.elements, (apoios = Object.values(project.elements).filter((e) => isBeam(e) || isWall(e))));
  if (apoios.length === 0) return false;
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const lances = lancesDaEscada(stair, tipo, z0, z1);
  const l = lances.find((x) => x.ci === stair.components.length - 1);
  if (!l) return false;
  const p = l.ponto(l.L, 0.5);
  const perto = apoios.some((e) => {
    const { a, b } = e as { a: Vec2; b: Vec2 };
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t) < l.largura / 2 + 0.6;
  });
  if (!perto) return false;
  return vigaNoCanto(encontroDoLance(stair, tipo, lances, vizinhosDaEscada(project, stair, z0, z1), l, 'fim').naLinha(0.5)) !== null;
}
