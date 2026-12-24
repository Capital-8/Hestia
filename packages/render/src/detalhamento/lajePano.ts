import type { Vec2 } from '@hestia/geom';
import { isStair, type Project } from '@hestia/model';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import { marcaDaPeca } from './iguais.ts';
import { Pincel } from './pincel.ts';
import { tx } from './textos.ts';
import type { ContextoLaje } from './laje.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Furos da laje no quadro local (lista de anéis). */
export function furosDaLaje(c: ContextoLaje): Vec2[][] {
  return (c.slab.holes ?? []).map((h) => h.map((q) => c.local(q)));
}

const pontoNoAnel = (q: Vec2, anel: readonly Vec2[]): boolean => {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y || 1e-12) + a.x) dentro = !dentro;
  }
  return dentro;
};

/** Ponto dentro do pano real da laje: contorno menos furos (nunca a caixa envolvente). */
export function pontoDentroDaLaje(c: ContextoLaje, q: Vec2): boolean {
  if (!pontoNoAnel(q, c.contorno)) return false;
  return !furosDaLaje(c).some((h) => pontoNoAnel(q, h));
}

const areaECentroAnel = (anel: readonly Vec2[]): { area: number; cx: number; cy: number } | null => {
  let a = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < anel.length; i++) {
    const p = anel[i]!;
    const q = anel[(i + 1) % anel.length]!;
    const cr = p.x * q.y - q.x * p.y;
    a += cr;
    sx += (p.x + q.x) * cr;
    sy += (p.y + q.y) * cr;
  }
  const s = a / 2;
  if (Math.abs(s) < 1e-12) return null;
  return { area: Math.abs(s), cx: sx / (6 * s), cy: sy / (6 * s) };
};

/** Centro de área do pano real (contorno menos furos), garantido dentro dele. */
export function centroDaLaje(c: ContextoLaje): Vec2 {
  const aneis = [c.contorno, ...furosDaLaje(c)];
  let area = 0;
  let sx = 0;
  let sy = 0;
  aneis.forEach((anel, i) => {
    const info = areaECentroAnel(anel);
    if (!info) return;
    const sinal = i === 0 ? 1 : -1;
    area += sinal * info.area;
    sx += sinal * info.area * info.cx;
    sy += sinal * info.area * info.cy;
  });
  if (Math.abs(area) > 1e-12) {
    const q = { x: sx / area, y: sy / area };
    if (pontoDentroDaLaje(c, q)) return q;
  }
  // Forma muito recortada: primeiro ponto da grade interna que cai no pano.
  const xs = c.contorno.map((q) => q.x);
  const ys = c.contorno.map((q) => q.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (let iy = 10; iy >= 1; iy--) for (let ix = 1; ix <= 10; ix++) {
    const q = { x: x0 + ((x1 - x0) * ix) / 11, y: y0 + ((y1 - y0) * iy) / 11 };
    if (pontoDentroDaLaje(c, q)) return q;
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

const bboxDe = (pts: readonly Vec2[]): { x0: number; y0: number; x1: number; y1: number } => ({
  x0: Math.min(...pts.map((q) => q.x)),
  y0: Math.min(...pts.map((q) => q.y)),
  x1: Math.max(...pts.map((q) => q.x)),
  y1: Math.max(...pts.map((q) => q.y)),
});

/** Pontos do contorno em planta de uma escada (componentes e caminho livre). */
function pontosDaEscada(stair: { components: readonly unknown[]; freePath?: readonly Vec2[] }): Vec2[] {
  const out: Vec2[] = [];
  const visitar = (v: unknown, profundidade = 0): void => {
    if (!v || profundidade > 5) return;
    if (Array.isArray(v)) {
      for (const x of v) visitar(x, profundidade + 1);
      return;
    }
    if (typeof v !== 'object') return;
    const p = v as { x?: unknown; y?: unknown; a?: unknown; b?: unknown; boundaryLeft?: unknown; boundaryRight?: unknown; boundary?: unknown; risers?: unknown; path?: unknown };
    if (typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y)) out.push({ x: p.x, y: p.y });
    for (const k of ['a', 'b', 'boundaryLeft', 'boundaryRight', 'boundary', 'risers', 'path'] as const) if (p[k] !== undefined) visitar(p[k], profundidade + 1);
  };
  visitar(stair.components);
  if (stair.freePath) visitar(stair.freePath);
  return out;
}

/** Escadas do modelo que abrem o furo `furoLocal` desta laje (casam pegada no mesmo nível de topo ou de partida). */
export function escadasNoVao(project: Project, c: ContextoLaje, furoLocal: readonly Vec2[]): string[] {
  const furoBox = bboxDe(furoLocal);
  const areaFuro = Math.max(1e-9, (furoBox.x1 - furoBox.x0) * (furoBox.y1 - furoBox.y0));
  const out: string[] = [];
  for (const e of Object.values(project.elements)) {
    if (!e || !isStair(e)) continue;
    if (e.levelId !== c.slab.levelId && e.topLevelId !== c.slab.levelId) continue;
    const pts = pontosDaEscada(e as { components: readonly unknown[]; freePath?: readonly Vec2[] }).map((q) => c.local(q));
    if (pts.length < 3) continue;
    const b = bboxDe(pts);
    const ix = Math.max(0, Math.min(b.x1, furoBox.x1) - Math.max(b.x0, furoBox.x0));
    const iy = Math.max(0, Math.min(b.y1, furoBox.y1) - Math.max(b.y0, furoBox.y0));
    if ((ix * iy) / areaFuro >= 0.25) {
      const marca = marcaDaPeca(e, project);
      if (!out.includes(marca)) out.push(marca);
    }
  }
  return out.sort();
}

/** Texto do vão: nome do furo e, quando há escada no modelo, a marca dela. */
export function rotuloDoVao(project: Project, c: ContextoLaje, furoLocal: readonly Vec2[], lang: ContextoLaje['base']['lang']): string {
  const marcas = escadasNoVao(project, c, furoLocal);
  const base = tx(lang, 'vao');
  return marcas.length > 0 ? `${base} ${marcas.join('=')}` : base;
}

/** Desenha os furos do pano (vazios) e identifica o vão no centro de cada um. */
export function desenharFurosDaLaje(project: Project, c: ContextoLaje, p: Pincel, map: (q: Vec2) => Vec2 = (q) => q, opts: { preencher?: boolean } = {}): void {
  const furos = furosDaLaje(c);
  const pequeno = E.texto.notaMm;
  for (const furo of furos) {
    if (furo.length < 3) continue;
    const pts = furo.map(map);
    if (opts.preencher) p.preencher(pts, p.paleta.papel);
    p.linha('contorno-concreto', pts, { closed: true });
    const info = areaECentroAnel(furo);
    if (!info) continue;
    const texto = rotuloDoVao(project, c, furo, c.base.lang);
    const bbox = bboxDe(pts);
    const at = map({ x: info.cx, y: info.cy });
    // Gira o rótulo se o vão for estreito na horizontal; fica sempre dentro do furo.
    const larg = p.m(larguraTextoMm(texto, pequeno));
    if (larg <= (bbox.x1 - bbox.x0) * 0.9) {
      p.texto({ x: at.x, y: at.y - p.m(pequeno * 0.4) }, texto, { center: true, fontMm: pequeno });
    } else {
      p.textoVertical(at.x, at.y, texto, { fontMm: pequeno });
    }
  }
}
