import type { MultiPolygon, Vec2 } from '@hestia/geom';
import { comprimentoDaLinhaDeCorte, emSegmentosDoCorte, guardaCorpoNoPonto, guardaCorposNaCaixa, linhasVisiveisGC, planoDaSecao, recortarPolilinhaX, segmentosDoCorte, servicoGuardaCorpo, ServicoGuardaCorpo, type LinhaVistaGC, type SectionLine, type SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { mix } from '../plan/color.ts';
import type { PlanPaint } from '../plan/style.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';

type Pt = { x: number; y: number };

type CorteGC = { linhas: LinhaVistaGC[]; poligonos: number[] };

/** Recorta as linhas do guarda-corpo ao comprimento da vista: fora do corte/elevação não há peça. */
function recortarCorteAoLance(corte: CorteGC, comprimento: number): CorteGC {
  let mudou = false;
  const linhas: LinhaVistaGC[] = [];
  for (const l of corte.linhas) {
    const pedacos = recortarPolilinhaX(l.pontos, l.papel !== 255, 0, comprimento);
    if (pedacos.length === 1 && pedacos[0]!.pts.length === l.pontos.length && pedacos[0]!.closed === (l.papel !== 255)) {
      linhas.push(l);
    } else {
      mudou = true;
      for (const pedaco of pedacos) linhas.push({ ...l, pontos: pedaco.pts });
    }
  }
  return mudou ? { linhas, poligonos: corte.poligonos } : corte;
}

/** Corte do guarda-corpo pelo plano (reto ou segmentado), no mesmo eixo `s` do edifício, dentro do comprimento da vista. */
function corteGuardaCorpoNoPlano(p: Project, plano: SectionLine): CorteGC | null {
  const comprimento = comprimentoDaLinhaDeCorte(plano);
  if (plano.vertices && plano.vertices.length > 0) {
    const linhas: LinhaVistaGC[] = [];
    const poligonos: number[] = [];
    const r = emSegmentosDoCorte(
      plano,
      (seg) => {
        const c = servicoGuardaCorpo().corte(p, null, seg.a.x, seg.a.y, seg.b.x - seg.a.x, seg.b.y - seg.a.y, seg.depth);
        return c ? [{ linhas: c.linhas, poligonos: c.poligonos }] : null;
      },
      (item, offset) => ({
        linhas: item.linhas.map((l) => ({ ...l, pontos: l.pontos.map((q) => ({ x: q.x + offset, y: q.y })) })),
        poligonos: item.poligonos,
      }),
      (item, length) => {
        const c = recortarCorteAoLance(item, length);
        return c.linhas.length > 0 ? [c] : [];
      },
    );
    if (!r) return null;
    for (const item of r) {
      linhas.push(...item.linhas);
      poligonos.push(...item.poligonos);
    }
    return recortarCorteAoLance({ linhas, poligonos }, comprimento);
  }
  const r = servicoGuardaCorpo().corte(p, null, plano.a.x, plano.a.y, plano.b.x - plano.a.x, plano.b.y - plano.a.y, plano.depth);
  return r ? recortarCorteAoLance(r, comprimento) : null;
}

/**
 * Guarda-corpos no corte e na elevacao (decisao 0055): as linhas vem do kernel (`guarda_corte`) em coordenadas (s, z) do plano da vista, as mesmas do
 * resto do desenho. Peca cortada: contorno pesado e preenchimento claro; peca projetada: contorno fino. Sem kernel pronto nao desenha.
 *
 * Linha oculta no desenho da vista: o guarda-corpo é uma camada própria, fora do `SectionResult`, então as linhas projetadas
 * são recortadas pelo que está à frente no plano (corte e itens além do plano com profundidade menor que a do guarda-corpo).
 * O vidro não recorta: o vão já é um furo no polígono opaco da parede, então o guarda-corpo visto por ele permanece.
 */
const EPS_DEPTH = 1e-6;

interface Ocultador {
  depth: number;
  box: Box;
  polygons: MultiPolygon;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface AmostraProfundidade {
  s: number;
  depth: number;
}

const depthAt = (samples: readonly AmostraProfundidade[], depthReserva: number, s: number): number => {
  if (samples.length === 0) return depthReserva;
  if (samples.length === 1) return samples[0]!.depth;
  // Amostras ordenadas por s (o eixo é uma polilinha); trecho entre vizinhas interpola a profundidade.
  let lo = 0;
  let hi = samples.length - 1;
  if (s <= samples[lo]!.s) return samples[lo]!.depth;
  if (s >= samples[hi]!.s) return samples[hi]!.depth;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.s <= s) lo = mid;
    else hi = mid;
  }
  const a = samples[lo]!;
  const b = samples[hi]!;
  const span = b.s - a.s;
  if (span <= 1e-12) return a.depth;
  return a.depth + ((b.depth - a.depth) * (s - a.s)) / span;
};

/** Pontos em planta de um guarda-corpo: eixo real do kernel (quando disponível) ou o caminho/hospedeiro do modelo. */
function pontosDoGuarda(p: Project, id: Id): Pt[] {
  const e = p.elements[id];
  if (!e || e.kind !== 'railing') return [];
  const h = e.hospedeiro;
  if (h.tipo === 'manual') return h.caminho.map((q) => ({ x: q.x, y: q.y }));
  const host = p.elements[h.tipo === 'escada' ? h.escadaId : h.rampaId];
  if (!host) return [];
  const pts: Pt[] = [];
  const add = (q: unknown): void => {
    if (!q || typeof q !== 'object') return;
    const o = q as { x?: unknown; y?: unknown };
    if (typeof o.x === 'number' && typeof o.y === 'number' && Number.isFinite(o.x) && Number.isFinite(o.y)) pts.push({ x: o.x, y: o.y });
  };
  const visit = (v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const q of v) visit(q);
      return;
    }
    add(v);
    for (const q of Object.values(v as Record<string, unknown>)) if (q && typeof q === 'object') visit(q);
  };
  if (host.kind === 'stair' || host.kind === 'ramp') visit(host.components);
  return pts;
}

function amostrasDoGuarda(p: Project, id: Id, line: SectionLine): AmostraProfundidade[] {
  const out: AmostraProfundidade[] = [];
  // `s` corre pela linha de corte: no corte segmentado, cada ponto é medido no trecho em cuja faixa cai.
  const segs = segmentosDoCorte(line);
  const add = (x: number, y: number): void => {
    for (const seg of segs) {
      const comp = seg.length || 1;
      const ux = seg.length ? (seg.line.b.x - seg.line.a.x) / comp : 1, uy = (seg.line.b.y - seg.line.a.y) / comp;
      const rx = x - seg.line.a.x, ry = y - seg.line.a.y;
      const t = rx * ux + ry * uy;
      if (segs.length > 1 && (t < -EPS_DEPTH || t > seg.length + EPS_DEPTH)) continue;
      out.push({ s: seg.offset + t, depth: ry * ux - rx * uy });
    }
  };
  try {
    const eixos = servicoGuardaCorpo().eixos(p);
    const eixo = eixos?.find((e) => e.guardaId === id);
    if (eixo) {
      for (const trecho of eixo.trechos) for (const q of trecho) add(q.x, q.y);
    }
  } catch {
    // Sem cena do kernel: cai no caminho do modelo (abaixo).
  }
  if (out.length === 0) for (const q of pontosDoGuarda(p, id)) add(q.x, q.y);
  return out.sort((a, b) => a.s - b.s || a.depth - b.depth);
}

function caixaDe(m: MultiPolygon): Box {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of m) for (const ring of poly) for (const v of ring) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  return { minX, minY, maxX, maxY };
}

function ocultadores(p: Project, s: SectionResult, guardaIds: readonly Id[], line: SectionLine): Map<Id, { amostras: AmostraProfundidade[]; occ: Ocultador[]; reserva: number }> {
  const out = new Map<Id, { amostras: AmostraProfundidade[]; occ: Ocultador[]; reserva: number }>();
  if (guardaIds.length === 0) return out;
  const reserva = line.depth > 0 ? line.depth : 0;
  const amostras = new Map<Id, AmostraProfundidade[]>();
  let maxDepth = -Infinity;
  for (const id of guardaIds) {
    const a = amostrasDoGuarda(p, id, line);
    amostras.set(id, a);
    for (const q of a) maxDepth = Math.max(maxDepth, q.depth);
  }
  if (!Number.isFinite(maxDepth)) maxDepth = reserva;
  const occ: Ocultador[] = [];
  for (const c of s.cut) {
    if (c.polygons.length === 0) continue;
    occ.push({ depth: 0, box: caixaDe(c.polygons), polygons: c.polygons });
  }
  for (const b of s.beyond) {
    if (b.passive || b.polygons.length === 0 || b.depth > maxDepth + EPS_DEPTH) continue;
    occ.push({ depth: b.depth, box: caixaDe(b.polygons), polygons: b.polygons });
  }
  for (const id of guardaIds) out.set(id, { amostras: amostras.get(id) ?? [], occ, reserva });
  return out;
}

function dentroDoAnel(x: number, y: number, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function dentroDoPoligono(x: number, y: number, poly: readonly (readonly Vec2[])[]): boolean {
  if (!poly[0] || !dentroDoAnel(x, y, poly[0])) return false;
  for (let i = 1; i < poly.length; i++) if (dentroDoAnel(x, y, poly[i]!)) return false;
  return true;
}

function dentroDosOcultadores(x: number, y: number, occ: readonly Ocultador[]): boolean {
  for (const o of occ) {
    if (x < o.box.minX || x > o.box.maxX || y < o.box.minY || y > o.box.maxY) continue;
    for (const poly of o.polygons) if (dentroDoPoligono(x, y, poly)) return true;
  }
  return false;
}

function interseccoesDoSegmentoVarios(p: Vec2, q: Vec2, occ: readonly Ocultador[]): number[] {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const ts: number[] = [];
  const minX = Math.min(p.x, q.x), maxX = Math.max(p.x, q.x), minY = Math.min(p.y, q.y), maxY = Math.max(p.y, q.y);
  const addT = (t: number, u: number): void => {
    if (t >= -1e-12 && t <= 1 + 1e-12 && u >= -1e-12 && u <= 1 + 1e-12) ts.push(Math.max(0, Math.min(1, t)));
  };
  for (const o of occ) {
    if (maxX < o.box.minX - 1e-9 || minX > o.box.maxX + 1e-9 || maxY < o.box.minY - 1e-9 || minY > o.box.maxY + 1e-9) continue;
    for (const poly of o.polygons) {
      for (const ring of poly) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!;
          const b = ring[(i + 1) % ring.length]!;
          const ex = b.x - a.x;
          const ey = b.y - a.y;
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-12) continue;
          const rx = a.x - p.x;
          const ry = a.y - p.y;
          addT((rx * ey - ry * ex) / den, (rx * dy - ry * dx) / den);
        }
      }
    }
  }
  ts.push(0, 1);
  ts.sort((a, b) => a - b);
  const uniq: number[] = [];
  for (const t of ts) if (uniq.length === 0 || t - uniq[uniq.length - 1]! > 1e-9) uniq.push(t);
  return uniq;
}

/** Intervalos visíveis [t0,t1] de um segmento contra os ocultadores à sua frente. */
function trechosVisiveis(p: Vec2, q: Vec2, occ: readonly Ocultador[]): Array<[number, number]> {
  if (occ.length === 0) return [[0, 1]];
  const ts = interseccoesDoSegmentoVarios(p, q, occ);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const a = ts[i]!, b = ts[i + 1]!;
    if (b - a <= 1e-9) continue;
    const tm = (a + b) / 2;
    const x = p.x + (q.x - p.x) * tm;
    const y = p.y + (q.y - p.y) * tm;
    if (dentroDosOcultadores(x, y, occ)) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - a) <= 1e-9) last[1] = b;
    else out.push([a, b]);
  }
  return out;
}

/** Recorta uma polilinha contra os ocultadores que estão à sua frente; devolve os trechos visíveis. */
function recortarLinha(pts: Pt[], fechada: boolean, occPara: (s: number) => Ocultador[]): Pt[][] {
  const runs: Pt[][] = [];
  const n = pts.length;
  if (n < 2) return runs;
  const edges = fechada ? n : n - 1;
  let cortou = false;
  let atual: Pt[] = [];
  const fecharRun = (): void => {
    if (atual.length >= 2) runs.push(atual);
    atual = [];
  };
  for (let i = 0; i < edges; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-12) continue;
    const vis = trechosVisiveis(a, b, occPara((a.x + b.x) / 2));
    if (vis.length === 1 && vis[0]![0] <= 1e-9 && vis[0]![1] >= 1 - 1e-9) {
      if (atual.length === 0) atual.push({ ...a });
      atual.push({ ...b });
      continue;
    }
    if (!(vis.length === 1 && vis[0]![0] <= 1e-9 && vis[0]![1] >= 1 - 1e-9)) cortou = true;
    for (const [t0, t1] of vis) {
      const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
      const p1 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
      if (atual.length === 0) {
        atual.push(p0, p1);
      } else {
        const last = atual[atual.length - 1]!;
        if (Math.abs(last.x - p0.x) <= 1e-9 && Math.abs(last.y - p0.y) <= 1e-9) atual.push(p1);
        else {
          fecharRun();
          atual.push(p0, p1);
        }
      }
    }
  }
  fecharRun();
  return cortou ? runs : [pts];
}

/**
 * Guarda-corpos no corte e na elevacao (decisao 0055): as linhas vem do kernel (`guarda_corte`) em coordenadas (s, z) do plano da vista, as mesmas do
 * resto do desenho. Peca cortada: contorno pesado e preenchimento claro; peca projetada: contorno fino. Sem kernel pronto nao desenha.
 */
export function guardaCorpoCorteOps(
  p: Project,
  s: SectionResult,
  theme: PlanTheme,
  dark: boolean,
  hidden: ReadonlySet<Id> | undefined,
  paint: PlanPaint,
  fills: FillOp[],
  strokes: StrokeOp[],
  reveal?: { revelados: ReadonlySet<Id> | undefined; contorno: (pts: Pt[]) => void },
  /** Seleção e cursor da vista: o guarda-corpo selecionado leva a cor de seleção, como parede e escada (decisão 0016). */
  highlight?: { selection: readonly Id[]; hover: Id | null },
): void {
  if (!paint.visible || !ServicoGuardaCorpo.temGuardaCorpo(p)) return;
  const plano = planoDaSecao(s);
  if (!plano) return;
  const r = corteGuardaCorpoNoPlano(p, plano);
  if (!r) return;
  const base = dark ? theme.bg : '#ffffff';
  const cor = paint.color ?? theme.ink;
  const fraco = mix(cor, base, 0.45);
  // Realce por cima de todas as linhas do guarda-corpo (as peças dele são muitas: o realce sai depois do laço).
  const selecionados = new Set<Id>(highlight?.selection ?? []);
  const realceFills: FillOp[] = [];
  const realceStrokes: StrokeOp[] = [];
  const podeOcultar = new Set(r.linhas.filter((l) => l.estilo !== 0 && l.pontos.length >= 2).map((l) => l.guardaId));
  const ocultacao = podeOcultar.size > 0 ? ocultadores(p, s, [...podeOcultar], plano) : new Map<Id, { amostras: AmostraProfundidade[]; occ: Ocultador[]; reserva: number }>();
  const occPara = (id: Id): ((sCoord: number) => Ocultador[]) => {
    const info = ocultacao.get(id);
    if (!info) return () => [];
    return (sCoord: number): Ocultador[] => {
      const d = depthAt(info.amostras, info.reserva, sCoord);
      if (!(d > EPS_DEPTH)) return [];
      return info.occ.filter((o) => o.depth < d - EPS_DEPTH);
    };
  };
  for (const l of r.linhas) {
    if (hidden?.has(l.guardaId) || l.pontos.length < 2) continue;
    const pts = l.pontos.map((q) => ({ x: q.x, y: q.y }));
    // Peça é contorno fechado; o eixo (papel 255) é polilinha aberta e não pode ganhar a aresta de fechamento.
    const fechada = l.papel !== 255;
    if (l.estilo === 0) {
      const trace = { pts, closed: fechada };
      if (fechada && pts.length >= 3) fills.push({ polygons: [[pts]], color: mix(cor, base, 0.7), alpha: 1 });
      strokes.push({ ...trace, ...paint.cut, color: cor, alpha: 1 });
      if (reveal?.revelados?.has(l.guardaId)) reveal.contorno(pts.map((q) => ({ ...q })));
      if (selecionados.has(l.guardaId)) {
        if (pts.length >= 3) realceFills.push({ polygons: [[pts]], color: theme.select, alpha: 0.25 });
        realceStrokes.push({ ...trace, widthPx: 2, color: theme.select, alpha: 1 });
      } else if (highlight?.hover === l.guardaId) {
        realceStrokes.push({ ...trace, widthPx: 1.5, color: theme.select, alpha: 0.55 });
      }
    } else {
      const info = ocultacao.get(l.guardaId);
      const runs = info ? recortarLinha(pts, fechada, occPara(l.guardaId)) : [pts];
      for (const run of runs) {
        if (run.length < 2) continue;
        const trace = { pts: run, closed: run === pts && fechada };
        strokes.push({ ...trace, ...paint.proj, color: fraco, alpha: 1 });
        if (reveal?.revelados?.has(l.guardaId)) reveal.contorno(run.map((q) => ({ ...q })));
        if (selecionados.has(l.guardaId)) {
          if (run.length >= 3 && l.papel !== 255) realceFills.push({ polygons: [[run]], color: theme.select, alpha: 0.25 });
          realceStrokes.push({ ...trace, widthPx: 2, color: theme.select, alpha: 1 });
        } else if (highlight?.hover === l.guardaId) {
          realceStrokes.push({ ...trace, widthPx: 1.5, color: theme.select, alpha: 0.55 });
        }
      }
    }
  }
  fills.push(...realceFills);
  strokes.push(...realceStrokes);
}

/** Guarda-corpos que aparecem no desenho do corte ou da elevação (visíveis, fora os ocultos da vista). */
export function guardaCorposVisiveisNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined): Id[] {
  if (!ServicoGuardaCorpo.temGuardaCorpo(p)) return [];
  const plano = planoDaSecao(s);
  if (!plano) return [];
  const r = corteGuardaCorpoNoPlano(p, plano);
  return r ? [...new Set(linhasVisiveisGC(r.linhas, hidden ?? new Set<Id>()).map((l) => l.guardaId))] : [];
}

/** Guarda-corpos que a caixa de seleção do corte pega (coordenadas (t,z)): janela = todas as peças dentro; cruzamento = alguma peça toca a caixa. */
export function guardaCorpoNaCaixaDoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, a: Pt, b: Pt): Id[] {
  if (!ServicoGuardaCorpo.temGuardaCorpo(p)) return [];
  const plano = planoDaSecao(s);
  if (!plano) return [];
  const r = corteGuardaCorpoNoPlano(p, plano);
  return r ? guardaCorposNaCaixa(r.linhas, hidden ?? new Set<Id>(), a, b) : [];
}

/**
 * Guarda-corpo sob o ponto (s, z) do corte ou da elevacao: usa as mesmas linhas desenhadas (`guarda_corte`), pelo `guardaCorpoNoPonto` das vistas.
 * Oculto ou isolado fora nao e alvo. Null sem kernel pronto ou fora do desenho.
 */
export function pickGuardaCorpoNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, point: { x: number; y: number }, tolerance: number): Id | null {
  if (!ServicoGuardaCorpo.temGuardaCorpo(p)) return null;
  const plano = planoDaSecao(s);
  if (!plano) return null;
  const r = corteGuardaCorpoNoPlano(p, plano);
  return r ? guardaCorpoNoPonto(r.linhas, hidden ?? new Set<Id>(), point, tolerance) : null;
}
