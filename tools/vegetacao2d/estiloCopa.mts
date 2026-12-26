import type { Vec2 } from '@hestia/geom';
import { compor, fechar, type Camada, type Desenho } from './camadas.mts';
import { arco, areaAnel, contornos, festonar, simplificar, sorte } from './contorno.mts';
import { eixoDoTubo, type Planta3d, type V3 } from './malha.mts';
import { fechamento, gradeVazia, rasterizar, type Vista } from './vista.mts';

/** Galhos principais: o tronco e os tubos mais grossos que ainda têm comprimento de galho. */
function galhos(p: Planta3d, quantos: number): { pts: V3[]; raios: number[] }[] {
  const tubos = p.pecas.filter((q) => q.slot === 'casca').map((q) => eixoDoTubo(p, q)).filter((t) => t.pts.length > 2);
  const comp = (t: { pts: V3[] }): number => t.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - t.pts[i]![0], q[1] - t.pts[i]![1], q[2] - t.pts[i]![2]), 0);
  return tubos
    .filter((t) => comp(t) > p.sp.alturaPadraoM * 0.12)
    .sort((a, b) => b.raios[0]! - a.raios[0]! || comp(b) - comp(a))
    .slice(0, quantos);
}

/** Escolhe `n` galhos bem espalhados pela direção da ponta, na ordem do ângulo. */
function espalhados(galhosProj: Vec2[][], origem: Vec2, n: number): Vec2[][] {
  const angulo = (g: Vec2[]): number => Math.atan2(g[g.length - 1]!.y - origem.y, g[g.length - 1]!.x - origem.x);
  const alcance = (g: Vec2[]): number => Math.hypot(g[g.length - 1]!.x - origem.x, g[g.length - 1]!.y - origem.y);
  const ord = [...galhosProj].sort((a, b) => angulo(a) - angulo(b));
  const out: Vec2[][] = [];
  for (let s = 0; s < n; s++) {
    const grupo = ord.slice(Math.floor((s * ord.length) / n), Math.floor(((s + 1) * ord.length) / n)).sort((a, b) => alcance(b) - alcance(a));
    if (grupo[0]) out.push(grupo[0]);
  }
  return out;
}

const entre = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Em planta: o tronco (dois círculos) e cinco galhos que partem dele, cada um com uma forquilha, sem se cruzar. */
function galhosEmPlanta(p: Planta3d, galhosProj: Vec2[][], reduzido: boolean): Camada[] {
  const r = p.sp.troncoDiametroM * 0.7;
  const circulo = (raio: number): Vec2[] => Array.from({ length: reduzido ? 7 : 11 }, (_, i) => ({ x: Math.cos((i / (reduzido ? 7 : 11)) * Math.PI * 2) * raio, y: Math.sin((i / (reduzido ? 7 : 11)) * Math.PI * 2) * raio }));
  const linhas: Vec2[][] = reduzido ? [fechar(circulo(r))] : [fechar(circulo(r)), fechar(circulo(r * 0.5))];
  const usar = espalhados(galhosProj, { x: 0, y: 0 }, reduzido ? 3 : 5);
  usar.forEach((g, i) => {
    const fim = g[g.length - 1]!;
    const a = Math.atan2(fim.y, fim.x);
    const alc = Math.max(Math.hypot(fim.x, fim.y), p.sp.diametroCopaM * 0.27);
    const em = (f: number, d: number): Vec2 => ({ x: Math.cos(a + d) * alc * f, y: Math.sin(a + d) * alc * f });
    const no = em(0.55, i % 2 ? 0.07 : -0.07);
    linhas.push([{ x: Math.cos(a) * r, y: Math.sin(a) * r }, no, em(1, 0)]);
    if (!reduzido) linhas.push([no, em(0.86, i % 2 ? -0.3 : 0.3)]);
  });
  return [{ d: 2, mascaras: [], linhas }];
}

/**
 * De lado: tronco e pernadas num traço só, sem emendas. Sobe pela borda esquerda, vai à ponta de cada pernada, volta à
 * virilha e desce pela borda direita.
 */
function troncoComPernadas(eixo: Vec2[], raios: number[], galhosProj: Vec2[][], D: number, reduzido: boolean): Camada[] {
  const lado = (s: number): Vec2[] => simplificar(eixo.map((c, i) => ({ x: c.x + s * raios[i]! * 0.9, y: c.y })), D * 0.006);
  const esq = lado(-1);
  const dir = lado(1);
  const forquilha = eixo[eixo.length - 1]!;
  const meia = raios[raios.length - 1]! * 0.9;
  const usar = espalhados(galhosProj, forquilha, reduzido ? 2 : 3).sort((a, b) => a[a.length - 1]!.x - b[b.length - 1]!.x);
  const contorno = [...esq];
  const gravetos: Vec2[][] = [];
  usar.forEach((g, i) => {
    const real = entre(forquilha, g[g.length - 1]!, 0.66);
    // as pernadas se abrem em leque, mesmo quando no modelo duas saem quase juntas
    const ponta = { x: (real.x + forquilha.x + (i - (usar.length - 1) / 2) * D * 0.24) / 2, y: real.y };
    const joelho = { x: forquilha.x + (ponta.x - forquilha.x) * 0.38, y: forquilha.y + (ponta.y - forquilha.y) * 0.55 };
    const esp = meia * 0.42;
    contorno.push({ x: joelho.x - esp, y: joelho.y }, ponta, { x: joelho.x + esp, y: joelho.y });
    if (i < usar.length - 1) contorno.push({ x: forquilha.x + meia * ((2 * (i + 1)) / usar.length - 1), y: forquilha.y + meia * 1.6 });
    if (!reduzido) {
      const a = Math.atan2(ponta.y - joelho.y, ponta.x - joelho.x) + (ponta.x < forquilha.x ? -0.7 : 0.7);
      const l = Math.hypot(ponta.x - joelho.x, ponta.y - joelho.y) * 0.8;
      gravetos.push([joelho, { x: joelho.x + Math.cos(a) * l, y: joelho.y + Math.sin(a) * l }]);
    }
  });
  contorno.push(...[...dir].reverse());
  return [{ d: 1, mascaras: [contorno], linhas: [contorno] }, { d: 2, mascaras: [], linhas: gravetos }];
}

/** Copa cheia (árvores de folha larga e arbustos): contorno festonado, poucos galhos finos e toques de folhagem. */
export function desenharCopa(p: Planta3d, v: Vista, reduzido: boolean): Desenho {
  const D = p.g.boundsMax[0] - p.g.boundsMin[0];
  const H = p.g.boundsMax[2];
  const k = 460 / Math.max(D, H);
  const R = Math.max(...p.g.boundsMax.slice(0, 2), ...p.g.boundsMin.slice(0, 2).map(Math.abs)) * 1.45;
  const grade = gradeVazia(-R, v.topo ? -R : 0, R, v.topo ? R : H, k);
  const folhagem: Vec2[] = [];
  const profundidades: number[] = [];
  for (const q of p.pecas) {
    if (q.slot !== 'folha' && q.slot !== 'flor') continue;
    rasterizar(p, v, grade, q.tris, p.texturas[q.slot]);
    const c = v.projetar(p.ponto(q.de));
    folhagem.push({ x: c.x, y: c.y });
    profundidades.push(c.d);
  }
  const fechada = fechamento(grade, Math.round(0.028 * D * k));
  const manchas = contornos(fechada, 0.015 * D * D);
  const gomo = D * (reduzido ? 0.2 : 0.105);
  const aneis = manchas.slice(0, reduzido ? 1 : 3).map((m, i) => {
    const liso = simplificar(m, D * 0.02);
    return festonar(liso, gomo, reduzido ? 0.24 : 0.27, reduzido ? 3 : 4, 11 * i + 3);
  });
  const camadas: Camada[] = [{ d: 10, mascaras: aneis, linhas: aneis.map(fechar) }];
  const proj = (q: V3): Vec2 => {
    const r = v.projetar(q);
    return { x: r.x, y: r.y };
  };

  const principais = galhos(p, 14);
  const tronco = principais[0];
  const pontas = principais.slice(1).map((g) => g.pts.map(proj));
  if (tronco) camadas.push(...(v.topo ? galhosEmPlanta(p, pontas, reduzido) : troncoComPernadas(tronco.pts.map(proj), tronco.raios, pontas, D, reduzido)));

  // Folhagem: pequenos festões soltos dentro da copa, mais juntos do lado da sombra (baixo e direita).
  if (!reduzido && aneis[0]) {
    const centro = aneis[0].reduce((s, q) => ({ x: s.x + q.x / aneis[0]!.length, y: s.y + q.y / aneis[0]!.length }), { x: 0, y: 0 });
    const raio = Math.sqrt(Math.abs(areaAnel(aneis[0])) / Math.PI);
    const toques: Vec2[][] = [];
    const total = v.topo ? 20 : 22;
    for (let i = 0; i < total; i++) {
      // espiral áurea dentro da copa, puxada para a sombra
      const t = Math.sqrt((i + 0.6) / total);
      const a = i * 2.399963;
      const sombra = i % 3 === 0 ? 0 : 0.2;
      const c = { x: centro.x + (Math.cos(a) * t * 0.78 + sombra * 0.7) * raio, y: centro.y + (Math.sin(a) * t * 0.78 - sombra) * raio };
      // um "C" de dois ou três gomos: lê-se como tufo de folhas
      const rr = D * (0.026 + 0.012 * sorte(i));
      const inicio = 3.6 + (sorte(i + 40) - 0.5) * 1.3;
      const gomos = i % 3 === 0 ? 3 : 2;
      const noArco = (j: number): Vec2 => ({ x: c.x + Math.cos(inicio + j * 0.85) * rr, y: c.y + Math.sin(inicio + j * 0.85) * rr });
      const toque: Vec2[] = [noArco(0)];
      for (let j = 0; j < gomos; j++) toque.push(...arco(noArco(j), noArco(j + 1), -rr * 0.32, 3).slice(1));
      toques.push(toque);
    }
    // Espécie que floresce: alguns cachos de flor (rodinhas miúdas) do lado da luz.
    if (p.sp.texturaFlor) {
      const cachos = v.topo ? 6 : 7;
      for (let i = 0; i < cachos; i++) {
        const a = i * 2.399963 + 1.1;
        const t = Math.sqrt((i + 0.5) / cachos) * 0.8;
        const c = { x: centro.x + (Math.cos(a) * t - 0.1) * raio, y: centro.y + (Math.sin(a) * t + 0.15) * raio };
        for (let j = 0; j < 3; j++) {
          const rr = D * 0.0062;
          const o = { x: c.x + Math.cos(j * 2.1 + i) * rr * 1.7, y: c.y + Math.sin(j * 2.1 + i) * rr * 1.7 };
          toques.push(Array.from({ length: 7 }, (_, q) => ({ x: o.x + Math.cos((q / 6) * Math.PI * 2) * rr, y: o.y + Math.sin((q / 6) * Math.PI * 2) * rr })));
        }
      }
    }
    camadas.push({ d: 3, mascaras: [], linhas: toques });
  }
  return compor(camadas);
}
