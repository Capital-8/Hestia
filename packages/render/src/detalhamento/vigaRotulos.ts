import type { ContextoViga } from './vigaContexto.ts';
import { Pincel } from './pincel.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

interface CaixaRotulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Retângulos envolventes dos traços já desenhados (para os nomes não cruzarem barras, cotas, marcas ou eixos). */
function caixasDosTracos(p: Pincel): CaixaRotulo[] {
  const out: CaixaRotulo[] = [];
  for (const s of p.lista().strokes) {
    const n = s.pts.length;
    if (n < 2) continue;
    const arestas = s.closed ? n : n - 1;
    for (let i = 0; i < arestas; i++) {
      const a = s.pts[i]!;
      const b = s.pts[(i + 1) % n]!;
      out.push({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
    }
  }
  return out;
}

/** X livre mais próximo de `prefX` para o rótulo em `y` sem cruzar traços nem outros textos. */
function xLivreParaRotulo(
  p: Pincel,
  tracos: readonly CaixaRotulo[],
  texto: string,
  y: number,
  prefX: number,
  minX: number,
  maxX: number,
  folga: number,
): number | null {
  const fontMm = E.texto.corpoMm;
  const lw = p.m(larguraTextoMm(texto, fontMm));
  const h = p.m(fontMm * 0.8);
  const bloqueios: { a: number; b: number }[] = [];
  const bloqueia = (c: CaixaRotulo): void => {
    if (y - folga < c.y1 && c.y0 - folga < y + h + folga) bloqueios.push({ a: c.x0 - lw - folga, b: c.x1 + folga });
  };
  for (const c of p.caixasDeTexto()) bloqueia(c);
  for (const c of tracos) bloqueia(c);
  if (bloqueios.length === 0) return Math.min(Math.max(prefX, minX), maxX);
  bloqueios.sort((u, v) => u.a - v.a);
  const merged: { a: number; b: number }[] = [];
  for (const iv of bloqueios) {
    const ult = merged[merged.length - 1];
    if (ult && iv.a <= ult.b + 1e-9) ult.b = Math.max(ult.b, iv.b);
    else merged.push({ ...iv });
  }
  const bloqueado = (x: number): boolean => merged.some((iv) => x > iv.a + 1e-9 && x < iv.b - 1e-9);
  const candidatos: number[] = [Math.min(Math.max(prefX, minX), maxX), minX, maxX];
  for (const iv of merged) {
    if (iv.a >= minX && iv.a <= maxX) candidatos.push(iv.a);
    if (iv.b >= minX && iv.b <= maxX) candidatos.push(iv.b);
  }
  let melhor: number | null = null;
  let dist = Infinity;
  for (const x of candidatos) {
    if (x < minX - 1e-9 || x > maxX + 1e-9 || bloqueado(x)) continue;
    const d = Math.abs(x - prefX);
    if (d < dist - 1e-12 || (Math.abs(d - dist) <= 1e-12 && (melhor === null || x < melhor))) {
      melhor = x;
      dist = d;
    }
  }
  return melhor;
}

export interface RotuloApoio {
  s: number;
  w: number;
  nome: string;
  ponta: boolean;
}

/** Distância (mm no papel) entre o nome e a face do apoio na primeira tentativa. */
const DISTANCIA_MAXIMA_DO_APOIO_MM = 6;

/** Trecho em que o nome fica mais perto do próprio apoio que de outro apoio ou da ponta livre da viga. */
function faixaDoRotulo(apoios: readonly RotuloApoio[], a: RotuloApoio, L: number, lw: number): { min: number; max: number } {
  const marcos = [...apoios.filter((o) => o !== a).map((o) => o.s), 0, L].filter((s) => Math.abs(s - a.s) > 0.02);
  const antes = Math.max(...marcos.filter((s) => s < a.s), -Infinity);
  const depois = Math.min(...marcos.filter((s) => s > a.s), Infinity);
  const min = antes === -Infinity ? a.s - a.w / 2 - lw * 2 : (antes + a.s) / 2;
  const max = depois === Infinity ? a.s + a.w / 2 + lw : (a.s + depois) / 2 - lw;
  return { min, max };
}

export function posicionarRotulos(p: Pincel, c: ContextoViga, apoios: readonly RotuloApoio[]): void {
  const naipes = caixasDosTracos(p);
  const folga = p.m(1.2);
  // Nomes das vigas vizinhas: acima (ou abaixo) do trecho desenhado, sem cruzar nada.
  for (const v of c.vizinhos) {
    const lw = p.m(larguraTextoMm(v.nome, E.texto.corpoMm));
    const x0 = Math.min(v.deM, v.ateM);
    const x1 = Math.max(v.deM, v.ateM);
    const sAlvo = v.lado === 'inicio' ? 0 : c.q.L;
    const sup = apoios.find((a) => Math.abs(a.s - sAlvo) < 0.02);
    const face = sup ? (v.lado === 'inicio' ? sup.s - sup.w / 2 : sup.s + sup.w / 2) : sAlvo;
    const vis0 = v.lado === 'inicio' ? x0 : Math.min(x1, face);
    const vis1 = v.lado === 'inicio' ? Math.max(x0, face) : x1;
    const prefX = (vis0 + vis1) / 2 - lw / 2;
    const topo = v.fundoM + v.alturaM;
    const fundo = v.fundoM;
    const ys = [topo + p.m(1.4), fundo - p.m(4.4), c.q.altura + p.m(7.2)];
    const minX = Math.min(x0, prefX) - lw - p.m(4);
    const maxX = Math.max(x1, prefX) + p.m(4);
    for (const y of ys) {
      const x = xLivreParaRotulo(p, naipes, v.nome, y, prefX, minX, maxX, folga);
      if (x === null) continue;
      p.texto({ x, y }, v.nome);
      break;
    }
  }
  // Nomes dos apoios: preferem a direita do apoio; desviam de marcas de corte, cotas, barras e eixos.
  for (const a of apoios) {
    if (!a.nome || a.w <= 0) continue;
    const lw = p.m(larguraTextoMm(a.nome, E.texto.corpoMm));
    const prefX = a.ponta && a.s !== 0 ? a.s - a.w / 2 - p.m(1.2) - lw : a.s + a.w / 2 + p.m(1.2);
    const ys = [-p.m(4.6), c.q.altura + p.m(7.2), -p.m(9.6), -p.m(16.5), -p.m(30)];
    const faixa = faixaDoRotulo(apoios, a, c.q.L, lw);
    const perto = p.m(DISTANCIA_MAXIMA_DO_APOIO_MM);
    // Primeiro encostado no próprio apoio e dentro do desenho, em qualquer altura; depois mais longe, sem passar para
    // o vizinho; só no fim por fora da viga, que alarga a vista na folha.
    const dentro = { min: Math.min(0, ...apoios.map((o) => o.s - o.w / 2)), max: Math.max(c.q.L, ...apoios.map((o) => o.s + o.w / 2)) - lw };
    const corta = (f: { min: number; max: number }, g: { min: number; max: number }) => ({ min: Math.max(f.min, g.min), max: Math.min(f.max, g.max) });
    const junto = { min: a.s - a.w / 2 - perto - lw, max: a.s + a.w / 2 + perto };
    const faixas = [corta(corta(faixa, junto), dentro), corta(faixa, dentro), faixa];
    posicao: for (const { min, max } of faixas) {
      if (min > max) continue;
      for (const y of ys) {
        const x = xLivreParaRotulo(p, naipes, a.nome, y, prefX, min, max, folga);
        if (x === null) continue;
        p.texto({ x, y }, a.nome);
        break posicao;
      }
    }
  }
}
