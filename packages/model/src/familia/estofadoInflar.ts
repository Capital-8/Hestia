import { chaveAresta, VINCO_VIVO, type MalhaControle } from './malhaEditavel.ts';
import type { Corpo } from './tiposCorpo.ts';

/*
 * Estofado inflado GERADO E CONGELADO (0.3.0): uma almofada/colchão é uma malha editável comum, fechada e manifold,
 * montada a partir de uma grade (N+1)×(N+1) no topo e outra igual na base, ligadas por uma faixa lateral no contorno.
 *
 * Convenção: as posições de saída são NORMALIZADAS (x, y, z em [0, 1]) pelas medidas do corpo, como em `malhaEditavel.ts`.
 * O topo e a base têm perfis independentes: `pressaoM` estufa o topo e `pressaoBaseM` (padrão 0) estufa a base para
 * baixo; a altura externa é `espessuraBordaM + pressaoM + pressaoBaseM`. As bordas do topo e da base (a linha de costura)
 * recebem o vinco escolhido para continuarem marcadas na subdivisão.
 *
 * Índices estáveis: a grade do topo ocupa 0..(N+1)²−1 (linha j, coluna i) e a da base o mesmo deslocamento; os índices não
 * dependem das medidas nem da pressão, só da contagem de divisões.
 */

export type ContornoEstofado = 'retangulo' | 'circulo';

export interface OpcoesEstofadoInflar {
  /** Contorno da planta: retângulo de cantos arredondados ou círculo/elipse. */
  contorno: ContornoEstofado;
  /** Medidas externas em metros. */
  larguraM: number;
  profundidadeM: number;
  /** Espessura da borda (faixa lateral entre a costura de baixo e a de cima), em metros. */
  espessuraBordaM: number;
  /** Quanto o topo estufa no centro, em metros (0 = topo reto). */
  pressaoM: number;
  /** Quanto a base estufa no centro, em metros (ausente ou 0 = base reta). */
  pressaoBaseM?: number;
  /** Vinco na linha de costura, de 0 (sem vinco) a 1 (vinco máximo). */
  vincoBorda: number;
  /** Divisões por lado da grade; o resultado usa um número par entre 4 e 44. */
  divisoes: number;
  /** Raio dos cantos do retângulo, em metros (limitado à metade da menor medida). */
  raioCantoM?: number;
}

const MIN_M = 0.001;
const DIVISOES_MIN = 4;
const DIVISOES_MAX = 44;

interface MedidasNormalizadas {
  contorno: ContornoEstofado;
  larguraM: number;
  profundidadeM: number;
  espessuraBordaM: number;
  pressaoM: number;
  pressaoBaseM: number;
  vincoBorda: number;
  divisoes: number;
  raioCantoM: number;
}

const numero = (v: number | undefined, reserva: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : reserva;

/** Normaliza os parâmetros (mesma regra usada na malha e nas medidas do corpo). */
function normalizar(o: OpcoesEstofadoInflar): MedidasNormalizadas {
  const larguraM = Math.max(MIN_M, numero(o.larguraM, 0.5));
  const profundidadeM = Math.max(MIN_M, numero(o.profundidadeM, 0.5));
  const espessuraBordaM = Math.max(MIN_M, numero(o.espessuraBordaM, 0.1));
  const pressaoM = Math.max(0, numero(o.pressaoM, 0));
  const pressaoBaseM = Math.max(0, numero(o.pressaoBaseM, 0));
  const vincoBorda = Math.min(1, Math.max(0, numero(o.vincoBorda, 0.6)));
  const bruto = Math.round(numero(o.divisoes, 10) / 2) * 2;
  const divisoes = Math.min(DIVISOES_MAX, Math.max(DIVISOES_MIN, bruto));
  const raioPadrao = Math.min(larguraM, profundidadeM) * 0.15;
  const raioCantoM = Math.min(Math.min(larguraM, profundidadeM) / 2, Math.max(0, numero(o.raioCantoM, raioPadrao)));
  return {
    contorno: o.contorno === 'circulo' ? 'circulo' : 'retangulo',
    larguraM,
    profundidadeM,
    espessuraBordaM,
    pressaoM,
    pressaoBaseM,
    vincoBorda,
    divisoes,
    raioCantoM,
  };
}

/** Medidas externas efetivas da malha, em metros (as mesmas que a malha normalizada representa). */
export function dimensoesEstofado(o: OpcoesEstofadoInflar): [number, number, number] {
  const m = normalizar(o);
  return [m.larguraM, m.profundidadeM, m.espessuraBordaM + m.pressaoM + m.pressaoBaseM];
}

/** Altura externa efetiva (m): espessura da borda mais as duas pressões. */
export function alturaEstofado(o: Pick<OpcoesEstofadoInflar, 'espessuraBordaM' | 'pressaoM' | 'pressaoBaseM'>): number {
  return Math.max(MIN_M, numero(o.espessuraBordaM, 0.1)) + Math.max(0, numero(o.pressaoM, 0)) + Math.max(0, numero(o.pressaoBaseM, 0));
}

/** Raio (distância do centro) até o contorno na direção unitária (c, s), com c, s ≥ 0. */
function raioDoContorno(c: number, s: number, a: number, b: number, contorno: ContornoEstofado, rc: number): number {
  if (contorno === 'circulo') return 1 / Math.hypot(c / a, s / b);
  if (s <= 0) return a / Math.max(c, 1e-300);
  if (c <= 0) return b / Math.max(s, 1e-300);
  // Retângulo de cantos arredondados: aresta reta direita, aresta reta de cima ou arco de canto.
  if (a * s <= (b - rc) * c) return a / c;
  if (b * c <= (a - rc) * s) return b / s;
  const cx = a - rc;
  const cy = b - rc;
  const proj = c * cx + s * cy;
  const disc = proj * proj - (cx * cx + cy * cy - rc * rc);
  return proj + Math.sqrt(Math.max(0, disc));
}

/** Ponto do círculo/elipse (radial a partir do centro), em metros e centrado na origem. */
function pontoCirculo(u: number, v: number, a: number, b: number): [number, number] {
  const m = Math.max(Math.abs(u), Math.abs(v));
  if (m <= 0) return [0, 0];
  const du = u / m;
  const dv = v / m;
  const r = Math.hypot(du, dv);
  if (r <= 0) return [0, 0];
  const c = Math.abs(du) / r;
  const s = Math.abs(dv) / r;
  const t = raioDoContorno(c, s, a, b, 'circulo', 0);
  const escala = (m * t) / r;
  return [du * escala, dv * escala];
}

const arco = (cx: number, cy: number, r: number, graus: number): [number, number] => {
  const rad = (graus * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
};

type LadoContorno = 'baixo' | 'direita' | 'topo' | 'esquerda';

/**
 * Curva de um lado do retângulo de cantos arredondados, de 0 a 1: no sentido anti-horário nos lados de baixo/direita e
 * de esquerda para a direita no topo (é o que a interpolação das quatro bordas espera). Para raio 0 vira a aresta reta.
 */
function curvaDoLado(t: number, lado: LadoContorno, a: number, b: number, rc: number): [number, number] {
  const horizontal = lado === 'baixo' || lado === 'topo';
  const semi = rc * (Math.PI / 4);
  const reta = Math.max(0, 2 * ((horizontal ? a : b) - rc));
  if (rc <= 0) {
    if (lado === 'baixo') return [-a + 2 * a * t, -b];
    if (lado === 'direita') return [a, -b + 2 * b * t];
    if (lado === 'topo') return [-a + 2 * a * t, b];
    return [-a, -b + 2 * b * t];
  }
  const total = 2 * semi + reta;
  let x = t * total;
  const frac = (v: number): number => (semi > 0 ? v / semi : 0);
  if (lado === 'baixo') {
    if (x <= semi) return arco(-(a - rc), -(b - rc), rc, 225 + 45 * frac(x));
    x -= semi;
    if (x <= reta) return [-(a - rc) + x, -b];
    x -= reta;
    return arco(a - rc, -(b - rc), rc, 270 + 45 * frac(x));
  }
  if (lado === 'direita') {
    if (x <= semi) return arco(a - rc, -(b - rc), rc, 315 + 45 * frac(x));
    x -= semi;
    if (x <= reta) return [a, -(b - rc) + x];
    x -= reta;
    return arco(a - rc, b - rc, rc, 45 * frac(x));
  }
  if (lado === 'topo') {
    if (x <= semi) return arco(-(a - rc), b - rc, rc, 135 - 45 * frac(x));
    x -= semi;
    if (x <= reta) return [-(a - rc) + x, b];
    x -= reta;
    return arco(a - rc, b - rc, rc, 90 - 45 * frac(x));
  }
  if (x <= semi) return arco(-(a - rc), -(b - rc), rc, 225 - 45 * frac(x));
  x -= semi;
  if (x <= reta) return [-a, -(b - rc) + x];
  x -= reta;
  return arco(-(a - rc), b - rc, rc, 180 - 45 * frac(x));
}

/** Ponto do retângulo de cantos arredondados: interpolação transfinita das quatro curvas de contorno. */
function pontoRetangulo(u: number, v: number, a: number, b: number, rc: number): [number, number] {
  if (rc <= 0) return [a * u, b * v];
  const su = (u + 1) / 2;
  const sv = (v + 1) / 2;
  const baixo = curvaDoLado(su, 'baixo', a, b, rc);
  const cima = curvaDoLado(su, 'topo', a, b, rc);
  const esq = curvaDoLado(sv, 'esquerda', a, b, rc);
  const dir = curvaDoLado(sv, 'direita', a, b, rc);
  const c00 = curvaDoLado(0, 'baixo', a, b, rc);
  const c10 = curvaDoLado(1, 'baixo', a, b, rc);
  const c01 = curvaDoLado(0, 'topo', a, b, rc);
  const c11 = curvaDoLado(1, 'topo', a, b, rc);
  const wb = (1 - v) / 2;
  const wt = (1 + v) / 2;
  const wl = (1 - u) / 2;
  const wr = (1 + u) / 2;
  const bil = (
    ((1 - u) * (1 - v) * c00[0] + (1 + u) * (1 - v) * c10[0] + (1 - u) * (1 + v) * c01[0] + (1 + u) * (1 + v) * c11[0]) / 4
  );
  const bilY = (
    ((1 - u) * (1 - v) * c00[1] + (1 + u) * (1 - v) * c10[1] + (1 - u) * (1 + v) * c01[1] + (1 + u) * (1 + v) * c11[1]) / 4
  );
  return [
    wb * baixo[0] + wt * cima[0] + wl * esq[0] + wr * dir[0] - bil,
    wb * baixo[1] + wt * cima[1] + wl * esq[1] + wr * dir[1] - bilY,
  ];
}

/** Ponto do contorno (em metros, centrado na origem) para um ponto normalizado da grade (u, v) em [-1, 1]². */
function pontoDoContorno(
  u: number,
  v: number,
  a: number,
  b: number,
  contorno: ContornoEstofado,
  rc: number,
): [number, number] {
  return contorno === 'circulo' ? pontoCirculo(u, v, a, b) : pontoRetangulo(u, v, a, b, rc);
}

/**
 * Malha editável de almofada/colchão inflada: fechada, manifold, normais para fora, determinística e simétrica nos dois
 * eixos centrais. Devolve `MalhaControle` com vértices normalizados [0, 1]³ e vincos na linha de costura.
 */
export function inflarEstofado(o: OpcoesEstofadoInflar): MalhaControle {
  const m = normalizar(o);
  const a = m.larguraM / 2;
  const b = m.profundidadeM / 2;
  const altura = m.espessuraBordaM + m.pressaoM + m.pressaoBaseM;
  const n = m.divisoes;
  const lado = n + 1;
  const base = lado * lado;

  const vertices: number[] = [];
  const topo = (i: number, j: number): number => j * lado + i;
  const fundo = (i: number, j: number): number => base + j * lado + i;

  const coord = (k: number): number => (-1 + (2 * k) / n);
  for (let j = 0; j <= n; j++) {
    const v = coord(j);
    for (let i = 0; i <= n; i++) {
      const u = coord(i);
      const [x, y] = pontoDoContorno(u, v, a, b, m.contorno, m.raioCantoM);
      const raio = Math.max(Math.abs(u), Math.abs(v));
      const bojo = 1 - raio * raio;
      const zTopo = m.pressaoBaseM + m.espessuraBordaM + m.pressaoM * bojo;
      const xNorm = (x + a) / m.larguraM;
      const yNorm = (y + b) / m.profundidadeM;
      vertices.push(xNorm === 0 ? 0 : xNorm, yNorm === 0 ? 0 : yNorm, zTopo / altura);
    }
  }
  for (let j = 0; j <= n; j++) {
    const v = coord(j);
    for (let i = 0; i <= n; i++) {
      const u = coord(i);
      const [x, y] = pontoDoContorno(u, v, a, b, m.contorno, m.raioCantoM);
      const raio = Math.max(Math.abs(u), Math.abs(v));
      const zBase = m.pressaoBaseM * raio * raio;
      const xNorm = (x + a) / m.larguraM;
      const yNorm = (y + b) / m.profundidadeM;
      vertices.push(xNorm === 0 ? 0 : xNorm, yNorm === 0 ? 0 : yNorm, zBase === 0 ? 0 : zBase / altura);
    }
  }

  const faces: number[][] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a0 = topo(i, j);
      const a1 = topo(i + 1, j);
      const a2 = topo(i + 1, j + 1);
      const a3 = topo(i, j + 1);
      faces.push([a0, a1, a2, a3]);
      const b0 = fundo(i, j);
      const b1 = fundo(i + 1, j);
      const b2 = fundo(i + 1, j + 1);
      const b3 = fundo(i, j + 1);
      faces.push([b0, b3, b2, b1]);
    }
  }

  // Contorno anti-horário visto de cima, sem repetir o primeiro vértice, com os pares (i, j) da grade.
  const contorno: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) contorno.push([i, 0]);
  for (let j = 0; j < n; j++) contorno.push([n, j]);
  for (let i = n; i > 0; i--) contorno.push([i, n]);
  for (let j = n; j > 0; j--) contorno.push([0, j]);
  for (let k = 0; k < contorno.length; k++) {
    const [i0, j0] = contorno[k]!;
    const [i1, j1] = contorno[(k + 1) % contorno.length]!;
    const t0 = topo(i0, j0);
    const t1 = topo(i1, j1);
    const f0 = fundo(i0, j0);
    const f1 = fundo(i1, j1);
    faces.push([t0, f0, f1, t1]);
  }

  const malha: MalhaControle = { vertices, faces };
  if (m.vincoBorda > 0) {
    const vinco = Math.min(VINCO_VIVO, Math.max(1, Math.round(m.vincoBorda * VINCO_VIVO)));
    const vincos: Record<string, number> = {};
    for (let k = 0; k < contorno.length; k++) {
      const [i0, j0] = contorno[k]!;
      const [i1, j1] = contorno[(k + 1) % contorno.length]!;
      vincos[chaveAresta(topo(i0, j0), topo(i1, j1))] = vinco;
      vincos[chaveAresta(fundo(i0, j0), fundo(i1, j1))] = vinco;
    }
    malha.vincos = vincos;
  }
  return malha;
}

/** Arredonda milímetros para texto com até 3 casas (medidas do corpo são texto em mm). */
function mmTexto(valorM: number): string {
  return String(Math.round(valorM * 1e6) / 1e3);
}

/** Monta o corpo de estofado congelado (malha editável comum, sem receita de re-simulação). */
export function corpoEstofadoInflado(
  id: string,
  nome: string,
  opcoes: OpcoesEstofadoInflar,
  extra: Partial<Omit<Corpo, 'id' | 'nome' | 'forma'>> = {},
): Corpo {
  const malha = inflarEstofado(opcoes);
  const [larguraM, profundidadeM, alturaM] = dimensoesEstofado(opcoes);
  return {
    id,
    nome,
    papel: 'estofado',
    quadro: { origem: ['0', '0', '0'] },
    forma: {
      tipo: 'malhaEditavel',
      largura: mmTexto(larguraM),
      profundidade: mmTexto(profundidadeM),
      altura: mmTexto(alturaM),
      vertices: malha.vertices,
      faces: malha.faces,
      ...(malha.vincos !== undefined ? { vincos: malha.vincos } : {}),
    },
    material: 'mat_estofado',
    ...extra,
  };
}
