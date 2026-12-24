/** Caixas reais (giradas) dos textos de um desenho e o que passa por cima de cada uma. */
import type { Vec2 } from '@hestia/geom';
import { larguraTextoMm } from '../../packages/render/src/detalhamento/estilo.ts';
import type { DesenhoDetalhe } from '../../packages/render/src/detalhamento/tipos.ts';

type Rotulo = DesenhoDetalhe['lista']['labels'][number];
type Quad = [Vec2, Vec2, Vec2, Vec2];

/** Retângulo do texto, encolhido um pouco para encostar não contar como sobrepor. */
function quad(t: Rotulo): Quad {
  const fontMm = t.papel!.fontMm!;
  const m = t.papel!.escala! / 1000;
  const r = ((t.rotation ?? 0) * Math.PI) / 180;
  const u = { x: Math.cos(r), y: Math.sin(r) };
  const n = { x: -u.y, y: u.x };
  const w = larguraTextoMm(t.text, fontMm) * m * 0.94;
  const h = fontMm * 0.68 * m;
  // Girado, o ponto fica a meio caminho entre o centro e a linha de base; deitado, na linha de base.
  const sobe = t.rotation !== undefined ? fontMm * 0.175 * m : fontMm * 0.36 * m;
  const c = { x: t.at.x + n.x * sobe, y: t.at.y + n.y * sobe };
  if (!t.center) {
    c.x += (u.x * w) / 2;
    c.y += (u.y * w) / 2;
  }
  const q = (a: number, b: number): Vec2 => ({ x: c.x + (u.x * a * w) / 2 + (n.x * b * h) / 2, y: c.y + (u.y * a * w) / 2 + (n.y * b * h) / 2 });
  return [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)];
}

const lado = (a: Vec2, b: Vec2, c: Vec2): number => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const cruzam = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean => lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0;
const dentro = (p: Vec2, q: Quad): boolean => {
  const s = q.map((a, i) => lado(a, q[(i + 1) % 4]!, p));
  return s.every((x) => x > 0) || s.every((x) => x < 0);
};
const tocaSegmento = (q: Quad, a: Vec2, b: Vec2): boolean => dentro(a, q) || dentro(b, q) || q.some((c, i) => cruzam(a, b, c, q[(i + 1) % 4]!));
const tocaQuad = (p: Quad, q: Quad): boolean => p.some((a, i) => tocaSegmento(q, a, p[(i + 1) % 4]!)) || dentro(q[0], p);

/** Textos sobre texto ou barra, e linhas de chamada que cruzam texto ou outra chamada. */
export function problemasDeTexto(d: DesenhoDetalhe): string[] {
  const caixas = d.lista.labels.filter((t) => t.papel?.fontMm).map((t) => ({ t, q: quad(t) }));
  const segs = (papeis: string[]): [Vec2, Vec2][] =>
    d.lista.strokes.filter((s) => papeis.includes(s.role ?? '')).flatMap((s) => s.pts.slice(1).map((q, i): [Vec2, Vec2] => [s.pts[i]!, q]));
  const barras = segs(['barra', 'barra-negativa', 'barra-desdobrada']);
  const chamadas = d.lista.strokes.filter((s) => s.role === 'lider');
  const out: string[] = [];
  caixas.forEach((c, i) => {
    for (const o of caixas.slice(i + 1)) if (tocaQuad(c.q, o.q)) out.push(`texto "${c.t.text}" sobre "${o.t.text}"`);
    if (barras.some(([a, b]) => tocaSegmento(c.q, a, b))) out.push(`texto "${c.t.text}" sobre barra`);
  });
  chamadas.forEach((s, k) => {
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const [a, b] = [s.pts[i]!, s.pts[i + 1]!];
      for (const c of caixas) if (tocaSegmento(c.q, a, b)) out.push(`chamada ${k} cruza "${c.t.text}"`);
      for (const o of chamadas.slice(k + 1)) if (o.pts.slice(1).some((q, j) => cruzam(a, b, o.pts[j]!, q))) out.push(`chamada ${k} cruza outra chamada`);
    }
  });
  if (d.tipo === 'planta') {
    // Os degraus (linhas de cota que vão de borda a borda do lance) não passam por dentro dos textos.
    const cotas = segs(['cota']);
    for (const c of caixas) if (/^(LE\d+ h=|\d+ N\d+ )/.test(c.t.text) && cotas.some(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y) > 0.5 && tocaSegmento(c.q, a, b))) out.push(`linha sobre "${c.t.text}"`);
  }
  return [...new Set(out)];
}
