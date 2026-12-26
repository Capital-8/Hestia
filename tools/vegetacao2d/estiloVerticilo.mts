import type { Vec2 } from '@hestia/geom';
import { compor, fechar, type Camada, type Desenho } from './camadas.mts';
import { simplificar, sorte } from './contorno.mts';
import { eixoDoTubo, type Planta3d, type V3 } from './malha.mts';
import type { Vista } from './vista.mts';

interface Galho {
  pts: V3[];
  /** Vértices de folhagem deste galho: os da ponta (penacho) e os do meio. */
  ponta: V3[];
  meio: V3[];
}

const d3 = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Os galhos de cada andar (saem do tronco) e a folhagem repartida entre eles. */
function galhosDosAndares(p: Planta3d): Galho[] {
  const R = p.sp.diametroCopaM / 2;
  const galhos: Galho[] = p.pecas
    .filter((q) => q.slot === 'casca')
    .map((q) => eixoDoTubo(p, q).pts)
    .slice(1)
    .filter((pts) => pts.length > 2 && Math.hypot(pts[0]![0], pts[0]![1]) < R * 0.08)
    .map((pts) => ({ pts, ponta: [], meio: [] }));
  for (const q of p.pecas) {
    if (q.slot !== 'folha') continue;
    const vs = Array.from({ length: q.ate - q.de + 1 }, (_, i) => p.ponto(q.de + i));
    const c = vs.reduce<V3>((s, x) => [s[0] + x[0] / vs.length, s[1] + x[1] / vs.length, s[2] + x[2] / vs.length], [0, 0, 0]);
    let melhor: Galho | undefined;
    let menor = Infinity;
    for (const g of galhos) {
      for (const x of g.pts) {
        const d = d3(c, x);
        if (d < menor) {
          menor = d;
          melhor = g;
        }
      }
    }
    if (!melhor) continue;
    (d3(c, melhor.pts[melhor.pts.length - 1]!) < R * 0.24 ? melhor.ponta : melhor.meio).push(...vs);
  }
  return galhos;
}

/**
 * Tufo de acículas: mancha pequena de borda miúda e desigual. De lado o fundo é liso e curvo (a taça) e só o topo é
 * arrepiado; em planta a borda toda.
 */
function tufo(c: Vec2, rx: number, ry: number, semente: number, lateral: boolean, pontas: number): Vec2[] {
  const n = pontas * 2;
  const borda = (ate: number, partes: number): Vec2[] => Array.from({ length: partes }, (_, i) => {
    const a = ((i + (sorte(semente + i) - 0.5) * 0.7) / n) * ate;
    const k = i % 2 === 0 ? 0.98 + 0.2 * sorte(semente * 3 + i) : 0.79 + 0.09 * sorte(semente * 5 + i);
    return { x: c.x + Math.cos(a) * rx * k, y: c.y + Math.sin(a) * ry * k };
  });
  if (!lateral) return borda(Math.PI * 2, n);
  const topo = Array.from({ length: pontas * 2 + 1 }, (_, i) => {
    const a = (i / (pontas * 2)) * Math.PI;
    const k = i % 2 === 0 ? 0.98 + 0.26 * sorte(semente * 3 + i) : 0.76 + 0.12 * sorte(semente * 5 + i);
    return { x: c.x + Math.cos(a) * rx * k, y: c.y + Math.sin(a) * ry * k };
  });
  const fundo = [0.2, 0.5, 0.8].map((t) => ({ x: c.x - rx + 2 * rx * t, y: c.y - ry * 0.6 * Math.sin(Math.PI * t) }));
  return [...topo, ...fundo];
}

/** Araucária e afins: tronco reto, andares de galhos que sobem na ponta e tufos nas pontas, formando a taça. */
export function desenharVerticilo(p: Planta3d, v: Vista, reduzido: boolean): Desenho {
  const proj = (q: V3): Vec2 => {
    const r = v.projetar(q);
    return { x: r.x, y: r.y };
  };
  const R = p.sp.diametroCopaM / 2;
  const todos = galhosDosAndares(p);
  const fim = (g: Galho): V3 => g.pts[g.pts.length - 1]!;
  const alcance = (g: Galho): number => Math.hypot(fim(g)[0], fim(g)[1]);
  let usar: Galho[];
  if (v.topo) {
    // em planta: os galhos mais longos, bem distribuídos em volta
    const setores = reduzido ? 8 : 11;
    usar = [];
    for (let s = 0; s < setores; s++) {
      const no = todos.filter((g) => Math.floor(((Math.atan2(fim(g)[1], fim(g)[0]) / (Math.PI * 2) + 1) % 1) * setores) === s);
      no.sort((a, b) => alcance(b) - alcance(a));
      if (no[0]) usar.push(no[0]);
    }
  } else {
    // de lado: em cada andar o que mais abre para cada lado; no alto, também os do meio, que fecham a taça
    const andares = new Map<number, Galho[]>();
    for (const g of todos) {
      const z = Math.round(g.pts[0]![2] * 4);
      andares.set(z, [...(andares.get(z) ?? []), g]);
    }
    const niveis = [...andares.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    usar = niveis.flatMap((l, i) => {
      const ord = [...l].sort((a, b) => proj(fim(a)).x - proj(fim(b)).x);
      const escolha = new Set([ord[0]!, ord[ord.length - 1]!]);
      if (i >= niveis.length - 3) {
        escolha.add(ord[Math.floor(ord.length * 0.3)]!);
        escolha.add(ord[Math.floor(ord.length * 0.68)]!);
      }
      return reduzido && i % 2 === 1 && i < niveis.length - 2 ? [] : [...escolha];
    });
  }
  const camadas: Camada[] = [];
  usar.forEach((g, i) => {
    const eixo = simplificar(g.pts.map(proj), reduzido ? 0.35 : 0.12);
    const d = v.projetar(fim(g)).d;
    const ponta = proj(fim(g));
    const antes = proj(g.pts[Math.floor(g.pts.length * 0.7)]!);
    const aneis: Vec2[][] = [];
    const s = i * 31 + 5;
    if (v.topo) {
      // um cacho de três tufos na ponta do galho (um só no nível reduzido), sempre presos a ele
      const a = Math.atan2(ponta.y, ponta.x);
      const r = R * (reduzido ? 0.15 : 0.105);
      if (!reduzido) {
        for (const lado of [-1, 1]) {
          const c = { x: antes.x - Math.sin(a) * r * 0.9 * lado, y: antes.y + Math.cos(a) * r * 0.9 * lado };
          aneis.push(tufo(c, r * 0.78, r * 0.78, s + 9 * (lado + 2), false, 9));
        }
      }
      aneis.push(tufo(ponta, r * 1.12, r * 1.12, s, false, reduzido ? 5 : 12));
    } else {
      const rx = R * (reduzido ? 0.19 : 0.155) * (0.85 + 0.3 * sorte(s));
      aneis.push(tufo({ x: ponta.x, y: ponta.y + rx * 0.16 }, rx * 0.9, rx * 0.66, s, true, reduzido ? 3 : 8));
    }
    camadas.push({ d, mascaras: aneis, linhas: aneis.map(fechar) });
    camadas.push({ d: d + 0.01, mascaras: [], linhas: [eixo] });
  });
  const tronco = eixoDoTubo(p, p.pecas.find((q) => q.slot === 'casca')!);
  if (v.topo) {
    const r = p.sp.troncoDiametroM * 0.6;
    const miolo = Array.from({ length: 10 }, (_, i) => ({ x: Math.cos((i / 10) * Math.PI * 2) * r, y: Math.sin((i / 10) * Math.PI * 2) * r }));
    camadas.push({ d: -1e3, mascaras: [miolo], linhas: [fechar(miolo)] });
  } else {
    const borda = (s: number): Vec2[] => tronco.pts.map((q, i) => {
      const c = proj(q);
      return { x: c.x + s * tronco.raios[i]!, y: c.y };
    });
    const a = simplificar(borda(-1), 0.02);
    const b = simplificar(borda(1), 0.02);
    camadas.push({ d: 0, mascaras: [[...a, ...[...b].reverse()]], linhas: [a, b, [a[a.length - 1]!, b[b.length - 1]!]] });
    // tufo do ápice: cobre o topo do tronco
    const topo = proj(tronco.pts[tronco.pts.length - 1]!);
    const apice = [-0.13, 0.13, 0].map((dx, i) => tufo({ x: topo.x + dx * R, y: topo.y + R * (i === 2 ? 0.075 : 0.03) }, R * 0.14, R * 0.075, 400 + i * 17, true, reduzido ? 3 : 8));
    for (const [i, anel] of apice.entries()) camadas.push({ d: -1 - i * 0.01, mascaras: [anel], linhas: [fechar(anel)] });
  }
  return compor(camadas);
}
