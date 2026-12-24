import {
  columnPolygon,
  findBeamType,
  findColumnType,
  isBeam,
  isColumn,
  type Beam,
  type Column,
  type Project,
  type Slab,
} from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { cmDe, ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import { caixaDoTexto, type CaixaTextoMm, Pincel } from './pincel.ts';
import { marcaDaPeca } from './iguais.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Folga máxima (m) entre a peça de apoio e a laje para a peça ser considerada encostada nela. */
export const FOLGA_APOIO_LAJE_M = 0.05;
const TOL = 1e-6;

export interface ApoioLaje {
  id: string;
  tipo: 'viga' | 'pilar';
  marca: string;
  secao: string;
  rotulo: string;
  /** Pegada da peça no projeto (viga: retângulo em torno do eixo; pilar: seção girada). */
  poligono: Vec2[];
}

export interface Retangulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface ApoioIndexado {
  id: string;
  tipo: 'viga' | 'pilar';
  elemento: Beam | Column;
  poligono: Vec2[];
  eixo?: { a: Vec2; b: Vec2; comprimento: number; ux: number; uy: number };
}

interface IndiceApoios {
  beamTypes: object | undefined;
  columnTypes: object | undefined;
  levels: unknown;
  porNivel: Map<string, ApoioIndexado[]>;
}

const INDICE = new WeakMap<object, IndiceApoios>();

const pontoEmPoligono = (q: Vec2, anel: readonly Vec2[]): boolean => {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
};

const distPontoSegmento = (q: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-18) return Math.hypot(q.x - a.x, q.y - a.y);
  const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
  return Math.hypot(q.x - (a.x + dx * t), q.y - (a.y + dy * t));
};

const distanciaPoligonos = (a: readonly Vec2[], b: readonly Vec2[]): number => {
  if (a.some((q) => pontoEmPoligono(q, b)) || b.some((q) => pontoEmPoligono(q, a))) return 0;
  let d = Infinity;
  for (const q of a) for (let i = 0; i < b.length; i++) d = Math.min(d, distPontoSegmento(q, b[i]!, b[(i + 1) % b.length]!));
  for (const q of b) for (let i = 0; i < a.length; i++) d = Math.min(d, distPontoSegmento(q, a[i]!, a[(i + 1) % a.length]!));
  return d;
};

const poligonoViga = (v: Beam, largura: number): Vec2[] => {
  const dx = v.b.x - v.a.x;
  const dy = v.b.y - v.a.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-12) return [];
  const nx = (-dy / d) * (largura / 2);
  const ny = (dx / d) * (largura / 2);
  return [
    { x: v.a.x + nx, y: v.a.y + ny },
    { x: v.b.x + nx, y: v.b.y + ny },
    { x: v.b.x - nx, y: v.b.y - ny },
    { x: v.a.x - nx, y: v.a.y - ny },
  ];
};

const indiceApoios = (project: Project): IndiceApoios => {
  const salvo = INDICE.get(project.elements);
  if (salvo && salvo.beamTypes === project.beamTypes && salvo.columnTypes === project.columnTypes && salvo.levels === project.levels) return salvo;
  const porNivel = new Map<string, ApoioIndexado[]>();
  for (const e of Object.values(project.elements)) {
    if (!e || !('levelId' in e)) continue;
    if (isBeam(e)) {
      const poligono = poligonoViga(e, findBeamType(project, e.typeId).width);
      if (poligono.length === 0) continue;
      const dx = e.b.x - e.a.x;
      const dy = e.b.y - e.a.y;
      const comprimento = Math.hypot(dx, dy) || 1;
      const item: ApoioIndexado = { id: e.id, tipo: 'viga', elemento: e, poligono, eixo: { a: e.a, b: e.b, comprimento, ux: dx / comprimento, uy: dy / comprimento } };
      const lista = porNivel.get(e.levelId);
      if (lista) lista.push(item);
      else porNivel.set(e.levelId, [item]);
    } else if (isColumn(e)) {
      const poligono = columnPolygon(e, findColumnType(project, e.typeId));
      const item: ApoioIndexado = { id: e.id, tipo: 'pilar', elemento: e, poligono };
      const lista = porNivel.get(e.levelId);
      if (lista) lista.push(item);
      else porNivel.set(e.levelId, [item]);
    }
  }
  const idx: IndiceApoios = { beamTypes: project.beamTypes, columnTypes: project.columnTypes, levels: project.levels, porNivel };
  INDICE.set(project.elements, idx);
  return idx;
};

const secaoDe = (largura: number, profundidade: number): string => `${cmDe(largura)}x${cmDe(profundidade)}`;

const apoioTocaLaje = (item: ApoioIndexado, slab: Slab): boolean => {
  const d = distanciaPoligonos(item.poligono, slab.boundary);
  if (d > FOLGA_APOIO_LAJE_M + TOL) return false;
  if (item.tipo !== 'viga' || !item.eixo) return true;
  // Viga só apoia se corre ao longo da laje (sobreposição no eixo), não se apenas termina na borda.
  let sMin = Infinity;
  let sMax = -Infinity;
  for (const q of slab.boundary) {
    const s = (q.x - item.eixo.a.x) * item.eixo.ux + (q.y - item.eixo.a.y) * item.eixo.uy;
    sMin = Math.min(sMin, s);
    sMax = Math.max(sMax, s);
  }
  return Math.min(item.eixo.comprimento, sMax) - Math.max(0, sMin) > 0.02;
};

const apoioParaDesenho = (item: ApoioIndexado, project: Project): ApoioLaje => {
  const marca = marcaDaPeca(item.elemento, project);
  const tipo = item.elemento.kind === 'beam' ? findBeamType(project, item.elemento.typeId) : findColumnType(project, item.elemento.typeId);
  const secao = secaoDe(tipo.width, tipo.depth);
  return { id: item.id, tipo: item.tipo, marca, secao, rotulo: `${marca} ${secao}`, poligono: item.poligono };
};

/** Vigas e pilares do mesmo nível que encostam na laje (folga até 5 cm). */
export function apoiosDaLaje(project: Project, slab: Slab): ApoioLaje[] {
  const itens = indiceApoios(project).porNivel.get(slab.levelId) ?? [];
  const out: ApoioLaje[] = [];
  for (const item of itens) if (apoioTocaLaje(item, slab)) out.push(apoioParaDesenho(item, project));
  return out;
}

/** Apoios que encostam em pelo menos uma das lajes da folha, sem repetição. */
export function apoiosDasLajes(project: Project, slabs: readonly Slab[]): ApoioLaje[] {
  const mapa = new Map<string, ApoioLaje>();
  for (const slab of slabs) for (const a of apoiosDaLaje(project, slab)) if (!mapa.has(a.id)) mapa.set(a.id, a);
  return [...mapa.values()].sort((a, b) => a.id.localeCompare(b.id));
}

const dentroLado = (q: Vec2, j: Retangulo, lado: 'esq' | 'dir' | 'baixo' | 'cima'): boolean => {
  if (lado === 'esq') return q.x >= j.x0 - TOL;
  if (lado === 'dir') return q.x <= j.x1 + TOL;
  if (lado === 'baixo') return q.y >= j.y0 - TOL;
  return q.y <= j.y1 + TOL;
};

const cruzarLado = (a: Vec2, b: Vec2, j: Retangulo, lado: 'esq' | 'dir' | 'baixo' | 'cima'): Vec2 => {
  if (lado === 'esq' || lado === 'dir') {
    const x = lado === 'esq' ? j.x0 : j.x1;
    const t = Math.abs(b.x - a.x) < 1e-12 ? 0 : (x - a.x) / (b.x - a.x);
    return { x, y: a.y + (b.y - a.y) * t };
  }
  const y = lado === 'baixo' ? j.y0 : j.y1;
  const t = Math.abs(b.y - a.y) < 1e-12 ? 0 : (y - a.y) / (b.y - a.y);
  return { x: a.x + (b.x - a.x) * t, y };
};

function recortarPoligono(poly: readonly Vec2[], j: Retangulo): Vec2[] {
  let atual = [...poly];
  for (const lado of ['esq', 'dir', 'baixo', 'cima'] as const) {
    if (atual.length === 0) return [];
    const prox: Vec2[] = [];
    for (let i = 0; i < atual.length; i++) {
      const a = atual[i]!;
      const b = atual[(i + 1) % atual.length]!;
      const inA = dentroLado(a, j, lado);
      const inB = dentroLado(b, j, lado);
      if (inA && inB) prox.push(b);
      else if (inA && !inB) prox.push(cruzarLado(a, b, j, lado));
      else if (!inA && inB) {
        prox.push(cruzarLado(a, b, j, lado));
        prox.push(b);
      }
    }
    atual = prox;
  }
  return atual;
}

const caixaDe = (pts: readonly Vec2[]): Retangulo => ({
  x0: Math.min(...pts.map((q) => q.x)),
  y0: Math.min(...pts.map((q) => q.y)),
  x1: Math.max(...pts.map((q) => q.x)),
  y1: Math.max(...pts.map((q) => q.y)),
});

const cruza = (a: Retangulo, b: Retangulo, folga = 0): boolean => a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;

const quebraNoLado = (p: Pincel, original: readonly Vec2[], clip: readonly Vec2[], j: Retangulo, lado: 'esq' | 'dir' | 'baixo' | 'cima'): void => {
  const ladoFora = (q: Vec2): boolean => (lado === 'esq' ? q.x < j.x0 - TOL : lado === 'dir' ? q.x > j.x1 + TOL : lado === 'baixo' ? q.y < j.y0 - TOL : q.y > j.y1 + TOL);
  if (!original.some(ladoFora)) return;
  const naBorda = clip.filter((q) =>
    lado === 'esq' ? Math.abs(q.x - j.x0) <= TOL : lado === 'dir' ? Math.abs(q.x - j.x1) <= TOL : lado === 'baixo' ? Math.abs(q.y - j.y0) <= TOL : Math.abs(q.y - j.y1) <= TOL,
  );
  if (naBorda.length < 2) return;
  const chave = (q: Vec2): number => (lado === 'esq' || lado === 'dir' ? q.y : q.x);
  const a = naBorda.reduce((m, q) => (chave(q) < chave(m) ? q : m));
  const b = naBorda.reduce((m, q) => (chave(q) > chave(m) ? q : m));
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < p.m(0.6)) return;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const nx = -uy;
  const ny = ux;
  const amp = Math.min(p.m(1.2), len * 0.12);
  const em = (t: number, off: number): Vec2 => ({ x: a.x + ux * len * t + nx * off, y: a.y + uy * len * t + ny * off });
  p.linha('contorno-concreto', [em(0, 0), em(1 / 3, 0), em(0.433, amp), em(0.567, -amp), em(2 / 3, 0), em(1, 0)]);
};

export interface ApoioDesenhado {
  apoio: ApoioLaje;
  caixa: Retangulo;
}

/** Desenha a pegada dos apoios (com ruptura no recorte) e devolve o que foi desenhado, para rotular depois. */
export function desenharPecasDeApoio(p: Pincel, apoios: readonly ApoioLaje[], map: (q: Vec2) => Vec2, janela: Retangulo): ApoioDesenhado[] {
  const desenhados: ApoioDesenhado[] = [];
  for (const apoio of apoios) {
    const original = apoio.poligono.map(map);
    const clip = recortarPoligono(original, janela);
    if (clip.length < 3) continue;
    p.preencher(clip, p.paleta.concreto);
    p.linha('contorno-concreto', clip, { closed: true });
    for (const lado of ['esq', 'dir', 'baixo', 'cima'] as const) quebraNoLado(p, original, clip, janela, lado);
    desenhados.push({ apoio, caixa: caixaDe(clip) });
  }
  return desenhados;
}

/** Escreve marca e seção de cada apoio fora das peças, dos textos já postos e das áreas reservadas. */
export function rotularApoios(
  p: Pincel,
  desenhados: readonly ApoioDesenhado[],
  opts: { fontMm?: number; evitar?: readonly Retangulo[] } = {},
): CaixaTextoMm[] {
  const ocupadas: Retangulo[] = [...desenhados.map((d) => d.caixa), ...(opts.evitar ?? [])];
  const rotulos: CaixaTextoMm[] = [];
  const fontMm = opts.fontMm ?? E.texto.notaMm;
  for (const d of desenhados) {
    const w = p.m(larguraTextoMm(d.apoio.rotulo, fontMm));
    const h = p.m(fontMm * 0.8);
    const gap = p.m(1);
    const cx = (d.caixa.x0 + d.caixa.x1) / 2;
    const candidatos: Vec2[] = [];
    for (const f of [0.5, 0.25, 0.75, 0.1, 0.9, 0.35, 0.65]) {
      const x = d.caixa.x0 + (d.caixa.x1 - d.caixa.x0) * f - w / 2;
      const y = d.caixa.y0 + (d.caixa.y1 - d.caixa.y0) * f - h / 2;
      candidatos.push({ x, y: d.caixa.y1 + gap }, { x, y: d.caixa.y0 - gap - h });
      candidatos.push({ x: d.caixa.x1 + gap, y }, { x: d.caixa.x0 - gap - w, y });
      for (const k of [3, 6, 10]) {
        candidatos.push({ x: d.caixa.x1 + gap * k, y }, { x: d.caixa.x0 - gap * k - w, y });
        candidatos.push({ x, y: d.caixa.y1 + gap * k }, { x, y: d.caixa.y0 - gap * k - h });
      }
    }
    candidatos.push({ x: cx - w / 2, y: d.caixa.y1 + gap }, { x: cx - w / 2, y: d.caixa.y0 - gap - h });
    let melhor: { at: Vec2; caixa: Retangulo; col: number } | null = null;
    const folga = p.m(1.2);
    for (const at of candidatos) {
      const caixa = { x0: at.x, y0: at.y, x1: at.x + w, y1: at.y + h };
      const colTextos = p.caixasDeTexto().filter((o) => cruza(caixa, o, folga)).length;
      const colAreas = ocupadas.filter((o) => cruza(caixa, o, folga)).length;
      const col = colTextos + colAreas;
      if (!melhor || col < melhor.col) melhor = { at, caixa, col };
      if (col === 0) break;
    }
    const escolhido = melhor!;
    p.texto(escolhido.at, d.apoio.rotulo, { fontMm });
    const caixaTexto = caixaDoTexto(p, escolhido.at, d.apoio.rotulo, { fontMm });
    ocupadas.push(caixaTexto);
    rotulos.push(caixaTexto);
  }
  return rotulos;
}
