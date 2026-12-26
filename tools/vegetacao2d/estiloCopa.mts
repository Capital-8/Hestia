import type { Vec2 } from '@hestia/geom';
import { compor, fechar, type Camada, type Desenho } from './camadas.mts';
import { arco, areaAnel, contornos, festonar, semLacos, simplificar, sorte } from './contorno.mts';
import { vaso } from './estiloLaminas.mts';
import { madeira } from './madeira.mts';
import { eixoDoTubo, type Planta3d, type V3 } from './malha.mts';
import { fechamento, gradeVazia, rasterizar, type Vista } from './vista.mts';

function dentroDoAnel(anel: readonly Vec2[], p: Vec2): boolean {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

function distanciaAoAnel(anel: readonly Vec2[], p: Vec2): number {
  return Math.min(...anel.map((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
  }));
}

/** Espécies de madeira torta, de vários troncos ou de forquilha alta: a madeira sai da silhueta real da malha. */
const MADEIRA_REAL = ['jabuticabeira', 'oiti', 'quaresmeira', 'carvalho', 'mangueira', 'oliveira', 'manaca_da_serra', 'reseda', 'jasmim_manga', 'salgueiro_chorao'];

/** O trecho do tronco que sobe: para onde ele deita ou entra fundo na copa. */
function subida<T extends { pts: V3[]; raios: number[] }>(t: T, teto: number): { pts: V3[]; raios: number[] } {
  let n = 1;
  while (n < t.pts.length) {
    const a = t.pts[n - 1]!;
    const b = t.pts[n]!;
    if (n > 1 && (b[2] - a[2] < 0.7 * Math.hypot(b[0] - a[0], b[1] - a[1]) || b[2] > teto)) break;
    n++;
  }
  return { pts: t.pts.slice(0, n), raios: t.raios.slice(0, n) };
}

/** Fios pendentes dentro do contorno. */
function fios(anel: readonly Vec2[], D: number, reduzido: boolean): Vec2[][] {
  const x0 = Math.min(...anel.map((q) => q.x));
  const x1 = Math.max(...anel.map((q) => q.x));
  const y0 = Math.min(...anel.map((q) => q.y));
  const y1 = Math.max(...anel.map((q) => q.y));
  const n = reduzido ? 12 : 34;
  const out: Vec2[][] = [];
  for (let i = 0; i < n; i++) {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0);
    for (let k = 0; k < 2; k++) {
      const topo = y1 - (y1 - y0) * (0.06 + 0.45 * k + 0.2 * sorte(i + 7 * k));
      const fio = Array.from({ length: 6 }, (_, j) => ({ x: x + Math.sin(j * 1.3 + i) * D * 0.008, y: topo - ((y1 - y0) * (0.2 + 0.25 * sorte(i + 50 + k)) * j) / 5 }));
      const dentro = fio.filter((q) => dentroDoAnel(anel, q));
      if (dentro.length > 2) out.push(dentro);
    }
  }
  return out;
}

/** Envoltória convexa: a copa inteira, sem buracos. */
function envoltoria(pts: Vec2[]): Vec2[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const giro = (o: Vec2, a: Vec2, b: Vec2): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const meia = (l: Vec2[]): Vec2[] => {
    const h: Vec2[] = [];
    for (const q of l) {
      while (h.length > 1 && giro(h[h.length - 2]!, h[h.length - 1]!, q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...meia(p), ...meia([...p].reverse())];
}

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
  const r = Math.min(p.sp.troncoDiametroM * 0.7, p.sp.diametroCopaM * 0.05);
  const circulo = (raio: number): Vec2[] => Array.from({ length: reduzido ? 7 : 11 }, (_, i) => ({ x: Math.cos((i / (reduzido ? 7 : 11)) * Math.PI * 2) * raio, y: Math.sin((i / (reduzido ? 7 : 11)) * Math.PI * 2) * raio }));
  const internas: Vec2[][] = reduzido ? [] : [fechar(circulo(r * 0.5))];
  const usar = espalhados(galhosProj, { x: 0, y: 0 }, reduzido ? 4 : 5);
  usar.forEach((g, i) => {
    const fim = g[g.length - 1]!;
    const a = Math.atan2(fim.y, fim.x);
    const alc = Math.max(Math.hypot(fim.x, fim.y), p.sp.diametroCopaM * 0.27);
    const em = (f: number, d: number): Vec2 => ({ x: Math.cos(a + d) * alc * f, y: Math.sin(a + d) * alc * f });
    const no = em(0.55, i % 2 ? 0.07 : -0.07);
    internas.push([{ x: Math.cos(a) * r, y: Math.sin(a) * r }, no, em(1, 0)]);
    if (!reduzido) internas.push([no, em(0.86, i % 2 ? -0.3 : 0.3)]);
  });
  return [{ d: 2, mascaras: [], linhas: [fechar(circulo(r))], internas }];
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
  return [{ d: 1, mascaras: [contorno], linhas: [contorno] }, { d: 2, mascaras: [], linhas: [], internas: gravetos }];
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
  if (p.sp.simbolo2d === 'pendente' && v.topo) manchas.splice(1);
  const gomo = D * (reduzido ? 0.145 : 0.105);
  const aneis = manchas.slice(0, reduzido ? 1 : 3).map((m, i) => {
    // o chorão visto de cima é uma copa inteira, sem os vãos entre os fios
    const liso = simplificar(p.sp.simbolo2d === 'pendente' && v.topo ? envoltoria(manchas.flat()) : m, D * 0.02);
    return semLacos(festonar(liso, gomo, reduzido ? 0.24 : 0.27, reduzido ? 3 : 4, 11 * i + 3));
  });
  const camadas: Camada[] = aneis.map((a, i) => ({ d: 10 + i * 0.001, mascaras: [a], linhas: [fechar(a)] }));
  const proj = (q: V3): Vec2 => {
    const r = v.projetar(q);
    return { x: r.x, y: r.y };
  };

  // arbustos são massa de folhas até o chão: sem tronco à vista; coníferas levam o tronco e os andares de galhos
  const massa = p.sp.grupo === 'arbustos';
  const conica = p.sp.simbolo2d === 'conifera' || p.sp.simbolo2d === 'coluna';
  const principais = massa ? [] : galhos(p, conica ? 200 : 14);
  const tronco = principais[0];
  const pontas = principais.slice(1).map((g) => g.pts.map(proj));
  if (tronco && v.topo) camadas.push(...galhosEmPlanta(p, conica ? [] : pontas, reduzido));
  else if (tronco && conica) {
    const basal = Math.min(...p.pecas.filter((q) => q.slot === 'folha').flatMap((q) => [p.ponto(q.de)[2], p.ponto(q.ate)[2]]));
    const pe = subida(tronco, basal + H * 0.04);
    camadas.push(...troncoComPernadas(pe.pts.map(proj), pe.raios, [], D, reduzido));
    // andares: os galhos quase deitados, só o que cabe dentro da copa
    const andares = pontas.filter((g) => g.length > 1 && Math.abs(g[g.length - 1]!.x - g[0]!.x) > D * 0.12);
    const passo = Math.max(1, Math.floor(andares.length / (reduzido ? 10 : 22)));
    const dentro = andares.filter((_, i) => i % passo === 0).filter((g) => aneis[0] && g.every((q) => dentroDoAnel(aneis[0]!, q)));
    camadas.push({ d: 4, mascaras: [], linhas: [], internas: dentro });
  } else if (tronco && MADEIRA_REAL.includes(p.sp.id)) {
    // atrás da copa: só aparece o que está abaixo dela e nos vãos
    camadas.push(madeira(p, v, 20));
  } else if (tronco) camadas.push(...troncoComPernadas(tronco.pts.map(proj), tronco.raios, pontas, D, reduzido));

  // Folhagem: pequenos festões soltos dentro da copa, mais juntos do lado da sombra (baixo e direita).
  if (aneis[0]) {
    const centro = aneis[0].reduce((s, q) => ({ x: s.x + q.x / aneis[0]!.length, y: s.y + q.y / aneis[0]!.length }), { x: 0, y: 0 });
    const raio = Math.sqrt(Math.abs(areaAnel(aneis[0])) / Math.PI);
    const toques: Vec2[][] = [];
    const total = reduzido ? 7 : v.topo ? 20 : 22;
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
    if (p.sp.texturaFlor && !reduzido) {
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
    // nada de toque saindo da copa nem riscando o tronco visto de cima
    const miolo = v.topo ? p.sp.troncoDiametroM * 1.3 : 0;
    const dentro = toques.filter((t) => t.every((q) => dentroDoAnel(aneis[0]!, q) && Math.hypot(q.x, q.y) > miolo && distanciaAoAnel(aneis[0]!, q) > D * 0.02));
    camadas.push({ d: 3, mascaras: [], linhas: [], internas: p.sp.simbolo2d === 'pendente' && !v.topo ? fios(aneis[0]!, D, reduzido) : dentro });
  }
  camadas.push(...vaso(p, v));
  return compor(camadas);
}
