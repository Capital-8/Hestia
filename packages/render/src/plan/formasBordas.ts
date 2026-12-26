import { voidCrossPaths, type Vec2 } from '@hestia/geom';
import { beamsOnLevel, beamStripPolygon, findBeamType, isSlab, planOf, type Beam, type Id, type Project, type Slab } from '@hestia/model';
import { espessuraDeProjecao, type PlanPaint } from './style.ts';
import type { PlanTheme, StrokeOp } from './types.ts';

/** Folga (m) para uma borda que corre na face da viga contar como apoiada. */
const FOLGA_M = 0.02;
/** Sobra menor que isto (m) é o canto do encontro, não borda. */
const MINIMO_M = 0.05;

function faixaDaViga(p: Project, b: Beam, vigas: readonly Beam[]): Vec2[] {
  const meia = findBeamType(p, b.typeId).width / 2;
  const comp = Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y);
  if (b.sag || comp === 0) return beamStripPolygon(b, -meia, meia);
  // Ponta que encontra outra viga é alongada meia largura, para cobrir o nó; ponta solta termina onde a viga termina.
  const no = (q: Vec2): number => (vigas.some((o) => o.id !== b.id && coberto(q, beamStripPolygon(o, -findBeamType(p, o.typeId).width / 2, findBeamType(p, o.typeId).width / 2))) ? meia : 0);
  const u = { x: (b.b.x - b.a.x) / comp, y: (b.b.y - b.a.y) / comp };
  const [antes, depois] = [no(b.a), no(b.b)];
  return beamStripPolygon({ a: { x: b.a.x - u.x * antes, y: b.a.y - u.y * antes }, b: { x: b.b.x + u.x * depois, y: b.b.y + u.y * depois } }, -meia, meia);
}

/** Arestas dos panos que continuam este (mesmo pavimento, espessura e cota): a divisa entre eles não é borda. */
function divisas(p: Project, s: Slab): Vec2[][] {
  return Object.values(p.elements).flatMap((o) =>
    isSlab(o) && o.id !== s.id && o.levelId === s.levelId && o.typeId === s.typeId && (o.heightOffset ?? 0) === (s.heightOffset ?? 0)
      ? o.boundary.map((a, i) => [a, o.boundary[(i + 1) % o.boundary.length]!])
      : []);
}

function coberto(q: Vec2, poly: readonly Vec2[]): boolean {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t) <= FOLGA_M) return true;
  }
  return dentro;
}

/** Trechos do segmento que não correm sobre viga nenhuma. */
export function trechosLivres(a: Vec2, b: Vec2, faixas: readonly (readonly Vec2[])[]): [Vec2, Vec2][] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy);
  if (l < MINIMO_M) return [];
  const cortes = new Set([0, 1]);
  for (const faixa of faixas) {
    faixa.forEach((v, i) => {
      const w = faixa[(i + 1) % faixa.length]!;
      cortes.add(((v.x - a.x) * dx + (v.y - a.y) * dy) / (l * l));
      const [ex, ey] = [w.x - v.x, w.y - v.y];
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-12) return;
      const s = ((v.x - a.x) * dy - (v.y - a.y) * dx) / det;
      if (s >= 0 && s <= 1) cortes.add(((v.x - a.x) * ey - (v.y - a.y) * ex) / det);
    });
  }
  const ts = [...cortes].filter((t) => t >= 0 && t <= 1).sort((x, y) => x - y);
  const ponto = (t: number): Vec2 => ({ x: a.x + dx * t, y: a.y + dy * t });
  const livres: [number, number][] = [];
  for (let i = 1; i < ts.length; i++) {
    const [t0, t1] = [ts[i - 1]!, ts[i]!];
    if (t1 - t0 < 1e-9 || faixas.some((f) => coberto(ponto((t0 + t1) / 2), f))) continue;
    const ultimo = livres[livres.length - 1];
    if (ultimo && t0 - ultimo[1] < 1e-9) ultimo[1] = t1;
    else livres.push([t0, t1]);
  }
  return livres.filter(([t0, t1]) => (t1 - t0) * l >= MINIMO_M).map(([t0, t1]) => [ponto(t0), ponto(t1)]);
}

/** Panos com a marca na planta: os de etiqueta nela. */
function panosMarcados(p: Project, planId: Id): Slab[] {
  const tags = p.planViews?.find((v) => v.id === planId)?.annotations?.tags ?? [];
  return tags.flatMap((t) => {
    const e = p.elements[t.hostId];
    return isSlab(e) && p.slabTypes[e.typeId]?.estrutural === true ? [e] : [];
  });
}

/**
 * Planta de formas com a categoria laje oculta: a borda dos panos marcados onde não há viga (balanço, beiral) e o
 * contorno dos vãos, com o X dos vãos de quatro lados. Onde a viga já dá o limite, ou onde a laje continua no pano
 * vizinho, nada é acrescentado.
 */
export function bordasLivresDaForma(p: Project, levelId: Id, planId: Id | undefined, theme: PlanTheme, paint: PlanPaint, hidden?: ReadonlySet<Id>): StrokeOp[] {
  if (planId === undefined || !planOf(p, levelId, planId).hidden?.categories?.includes('slab')) return [];
  const panos = panosMarcados(p, planId);
  if (panos.length === 0) return [];
  const vigas = beamsOnLevel(p, levelId).filter((b) => !hidden?.has(b.id));
  const faixas = vigas.map((b) => faixaDaViga(p, b, vigas));
  const estilo = { closed: false, ...espessuraDeProjecao(paint), color: theme.ink, alpha: 1 };
  const out: StrokeOp[] = [];
  const vaos = new Set<string>();
  const borda = (anel: readonly Vec2[], apoios: readonly (readonly Vec2[])[]): void => {
    anel.forEach((a, i) => {
      for (const pts of trechosLivres(a, anel[(i + 1) % anel.length]!, apoios)) out.push({ pts, ...estilo });
    });
  };
  for (const s of panos) {
    borda(s.boundary, [...faixas, ...divisas(p, s)]);
    // Pano dividido: o vão pertence ao contorno inteiro, guardado em cada pano; desenha-se uma vez.
    for (const vao of s.grupoFuros ?? s.holes ?? []) {
      const chave = JSON.stringify(vao);
      if (vaos.has(chave)) continue;
      vaos.add(chave);
      borda(vao, faixas);
      const [a, b, c, d] = vao;
      if (vao.length === 4 && a && b && c && d) for (const pts of voidCrossPaths([a, b, c, d])) out.push({ pts, ...estilo, color: theme.inkSoft });
    }
  }
  return out;
}
