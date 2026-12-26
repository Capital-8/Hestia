import { corposCorteWasmCarregado, cortarEProjetarCorposWasm, difference, intersection, ringArea, union, type MultiPolygon, type Ring } from '@hestia/geom';
import { ehFamiliaPlacaParametrica, isComponent, levelElevation, matrizDoComponente, resolverMaterialVisualPeca, type Component, type Id, type Project } from '@hestia/model';
import type { CorpoResolvido } from './corposTipos.ts';
import { malhaDosCorpos } from './corposMalha.ts';
import type { Malha } from './malha.ts';
import { gradeDaSilhueta, silhuetaDeAneis } from './silhuetaDeTriangulos.ts';
import { resolverComponente } from './instancia.ts';
import { rect, sectionFrame, type SectionLine } from '../sectionGeom.ts';
import { segmentosDoCorte as segmentosDaLinha } from '../sectionSegmented.ts';

/*
 * Corte e elevação dos corpos (ficha B4, CONTRATO §4). MÉTODO do corte: cada triângulo da malha sólida é cortado pelo plano
 * (um segmento por triângulo que atravessa) e os segmentos são encadeados em laços fechados por posição quantizada. O segmento
 * é orientado por `normal_plano × normal_do_triângulo`: o laço externo sai anti-horário visto de +normal e o furo, horário
 * (o material fica sempre à esquerda). Vértice sobre o plano conta como "acima" (perturbação simbólica), então todo triângulo
 * tem 0 ou 2 cruzamentos e os laços sempre fecham. MÉTODO da silhueta: igual ao da planta (B3), união de triângulos projetados.
 * Tudo em metros, no sistema da família (ou no mundo, quando se passa `matriz`). Nunca lança: malha com erro devolve vazio.
 */

export interface PlanoDeCorte {
  origem: [number, number, number];
  /** Normal do plano (não precisa ser unitária; nula devolve vazio). */
  normal: [number, number, number];
}

export interface CorteDosCorpos {
  /** Por corpo da entrada (mesmo índice): laços fechados, cada um uma lista de pontos [x, y, z]. Furos têm orientação oposta à dos externos. */
  cortado: number[][][];
  /** Silhueta dos corpos projetada no plano, contornos externos em pares (u, v) planos: u = `normal.y, −normal.x, 0` normalizado, v = z. */
  projetado: number[][];
}

/** Matriz 4×4 em ordem de coluna (como `matrizDoComponente`), local → destino. */
export type MatrizColuna = readonly number[];

const EPS_PLANO = 1e-12;
const GRADE = 1e-7;
const AREA_MINIMA = 1e-12;
const MAX_LACOS_POR_CORPO = 4096;

type P3 = [number, number, number];
type Triangulo = [P3, P3, P3];

const chavePonto = (p: P3): string => `${Math.round(p[0] / GRADE)},${Math.round(p[1] / GRADE)},${Math.round(p[2] / GRADE)}`;

function aplicar(m: MatrizColuna | undefined, x: number, y: number, z: number): P3 {
  if (!m) return [x, y, z];
  const g = (i: number): number => m[i] ?? 0;
  return [g(0) * x + g(4) * y + g(8) * z + g(12), g(1) * x + g(5) * y + g(9) * z + g(13), g(2) * x + g(6) * y + g(10) * z + g(14)];
}

/** Determinante da parte 3×3: negativo = espelhamento, que inverte o sentido dos triângulos. */
function espelha(m: MatrizColuna | undefined): boolean {
  if (!m) return false;
  const g = (i: number): number => m[i] ?? 0;
  const det = g(0) * (g(5) * g(10) - g(9) * g(6)) - g(4) * (g(1) * g(10) - g(9) * g(2)) + g(8) * (g(1) * g(6) - g(5) * g(2));
  return det < 0;
}

/**
 * Malha local (sólida) dos corpos por vista, memoizada pela lista de corpos da resolução (`resolverComponente` devolve a MESMA lista
 * para a mesma família, tipo e valores). A malha de um tê tem milhares de triângulos e levava dezenas de ms a cada corte, elevação ou
 * silhueta; agora é calculada uma vez por resolução. Quem chama com uma lista nova (testes, editor de famílias) só não aproveita o cache.
 */
const MALHA_POR_VISTA = new WeakMap<CorpoResolvido[], Map<string, Malha>>();

function solidasDaVista(corpos: CorpoResolvido[], vistas: VistaCorte[]): Malha {
  const chave = vistas.join('+');
  let porVista = MALHA_POR_VISTA.get(corpos);
  if (!porVista) { porVista = new Map(); MALHA_POR_VISTA.set(corpos, porVista); }
  let m = porVista.get(chave);
  if (!m) { m = malhaDosCorpos(filtrarPorVista(corpos, vistas)).solidas; porVista.set(chave, m); }
  return m;
}

/** Triângulos da malha SÓLIDA agrupados por corpo (índice da entrada), já na matriz, com sentido externo preservado. */
function triangulosPorCorpo(solidas: Malha, matriz?: MatrizColuna): Map<number, Triangulo[]> {
  const inverte = espelha(matriz);
  const porCorpo = new Map<number, Triangulo[]>();
  const ponto = (i: number): P3 => aplicar(matriz, solidas.positions[i * 3] ?? 0, solidas.positions[i * 3 + 1] ?? 0, solidas.positions[i * 3 + 2] ?? 0);
  for (let t = 0; t * 3 + 2 < solidas.indices.length; t++) {
    const a = ponto(solidas.indices[t * 3] ?? 0);
    const b = ponto(solidas.indices[t * 3 + 1] ?? 0);
    const c = ponto(solidas.indices[t * 3 + 2] ?? 0);
    const corpo = solidas.pecaDoTriangulo[t] ?? 0;
    const lista = porCorpo.get(corpo) ?? [];
    lista.push(inverte ? [a, c, b] : [a, b, c]);
    porCorpo.set(corpo, lista);
  }
  return porCorpo;
}

/** Matriz identidade 4×4 em ordem de coluna (instância sem matriz). */
const IDENTIDADE_4X4: MatrizColuna = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * O que a malha local de um corpo tem de INDEPENDENTE da posição da instância, para uma direção de plano: `vmin`/`vmax` (distância
 * assinada dos vértices ao plano, sem a translação) e `cmin`/`cmax` (o mesmo para o centro de cada triângulo). Com a translação da
 * instância (um escalar, `deslocamento`) dá para decidir, sem montar um triângulo, se o plano atravessa o corpo e se todos os triângulos
 * caem numa faixa atrás do plano. `contornos0` é a silhueta projetada SEM translação (calculada sob demanda e só quando todos os triângulos
 * entram na faixa): a silhueta de um corpo inteiro só se desloca com a instância, então tubos iguais com a mesma orientação dividem uma
 * única união de triângulos (antes, uma união por instância: minutos num prédio com centenas de tubos e tês de 8 mil triângulos).
 */
interface FaixaDaMalha {
  vmin: number;
  vmax: number;
  cmin: number;
  cmax: number;
  contornos0?: number[][];
  /** Corpo que o plano atravessa a faixa (parte dos triângulos dentro): silhueta sem translação e distância mínima, por deslocamento (1e-7). */
  parcial?: Map<number, { contornos0: number[][]; distMin: number }>;
}
const FAIXAS = new WeakMap<Malha, Map<string, FaixaDaMalha>>();
const arred9 = (v: number): number => Math.round(v * 1e9) / 1e9;

/** Parte linear da matriz (as três colunas) e a normal unitária, como chave do cache da faixa. */
function chaveDaFaixa(m: MatrizColuna, n: readonly number[]): string {
  return [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => arred9(m[i] ?? 0)).join(',') + '|' + n.map(arred9).join(',');
}

function faixaDaMalha(malha: Malha, m: MatrizColuna, n: readonly number[]): FaixaDaMalha {
  const chave = chaveDaFaixa(m, n);
  let porChave = FAIXAS.get(malha);
  if (!porChave) { porChave = new Map(); FAIXAS.set(malha, porChave); }
  const guardada = porChave.get(chave);
  if (guardada) return guardada;
  const g = (i: number): number => m[i] ?? 0;
  // v·(Lᵀ n): distância ao plano sem a translação.
  const nl0 = g(0) * n[0]! + g(1) * n[1]! + g(2) * n[2]!;
  const nl1 = g(4) * n[0]! + g(5) * n[1]! + g(6) * n[2]!;
  const nl2 = g(8) * n[0]! + g(9) * n[1]! + g(10) * n[2]!;
  const pos = malha.positions;
  const proj = (i: number): number => (pos[i * 3] ?? 0) * nl0 + (pos[i * 3 + 1] ?? 0) * nl1 + (pos[i * 3 + 2] ?? 0) * nl2;
  let vmin = Infinity, vmax = -Infinity, cmin = Infinity, cmax = -Infinity;
  for (let t = 0; t * 3 + 2 < malha.indices.length; t++) {
    const a = proj(malha.indices[t * 3] ?? 0), b = proj(malha.indices[t * 3 + 1] ?? 0), c = proj(malha.indices[t * 3 + 2] ?? 0);
    vmin = Math.min(vmin, a, b, c); vmax = Math.max(vmax, a, b, c);
    const cm = (a + b + c) / 3;
    cmin = Math.min(cmin, cm); cmax = Math.max(cmax, cm);
  }
  const f: FaixaDaMalha = { vmin, vmax, cmin, cmax };
  porChave.set(chave, f);
  return f;
}

/** Deslocamento do plano até a origem da instância: distância assinada da translação da matriz ao plano. */
const deslocamentoAoPlano = (m: MatrizColuna, plano: PlanoDeCorte, n: readonly number[]): number =>
  ((m[12] ?? 0) - plano.origem[0]) * n[0]! + ((m[13] ?? 0) - plano.origem[1]) * n[1]! + ((m[14] ?? 0) - plano.origem[2]) * n[2]!;

/** Folga numérica das decisões por faixa: só decide pela faixa quando a margem é segura; o resto cai no cálculo triângulo a triângulo. */
const MARGEM_FAIXA = 1e-9;

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cruz = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Ponto do cruzamento da aresta (a, b) com o plano; a ordem canônica faz as duas faces vizinhas chegarem ao mesmo número. */
function cruzamento(a: P3, da: number, b: P3, db: number): P3 {
  if (Math.abs(da) <= EPS_PLANO) return a;
  if (Math.abs(db) <= EPS_PLANO) return b;
  const ordem = a[0] !== b[0] ? a[0] - b[0] : a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2];
  const [p, dp, q, dq] = ordem <= 0 ? [a, da, b, db] : [b, db, a, da];
  const k = dp / (dp - dq);
  return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
}

interface Segmento {
  de: P3;
  para: P3;
  deChave: string;
  paraChave: string;
}

function segmentosDoCorte(triangulos: Triangulo[], origem: P3, normal: P3): Segmento[] {
  const segmentos: Segmento[] = [];
  for (const tri of triangulos) {
    const d = tri.map((v) => dot(sub(v, origem), normal));
    const acima = d.map((x) => x > -EPS_PLANO);
    if (acima[0] === acima[1] && acima[1] === acima[2]) continue;
    // O vértice isolado (o único de um lado) define as duas arestas que cruzam.
    const solo = acima[0] !== acima[1] ? (acima[0] === acima[2] ? 1 : 0) : 2;
    const v0 = tri[solo]!;
    const v1 = tri[(solo + 1) % 3]!;
    const v2 = tri[(solo + 2) % 3]!;
    const d0 = d[solo]!;
    const p = cruzamento(v0, d0, v1, d[(solo + 1) % 3]!);
    const q = cruzamento(v0, d0, v2, d[(solo + 2) % 3]!);
    const chaveP = chavePonto(p);
    const chaveQ = chavePonto(q);
    if (chaveP === chaveQ) continue;
    const nTri = cruz(sub(tri[1], tri[0]), sub(tri[2], tri[0]));
    const direcao = cruz(normal, nTri);
    const reto = dot(sub(q, p), direcao) >= 0;
    segmentos.push(reto ? { de: p, para: q, deChave: chaveP, paraChave: chaveQ } : { de: q, para: p, deChave: chaveQ, paraChave: chaveP });
  }
  return segmentos;
}

/** Encadeia segmentos em laços fechados; cadeias que não fecham (malha aberta) são descartadas. */
function encadear(segmentos: Segmento[]): P3[][] {
  const porInicio = new Map<string, Segmento[]>();
  for (const s of segmentos) {
    const l = porInicio.get(s.deChave) ?? [];
    l.push(s);
    porInicio.set(s.deChave, l);
  }
  const usados = new Set<Segmento>();
  const lacos: P3[][] = [];
  for (const inicio of segmentos) {
    if (usados.has(inicio)) continue;
    usados.add(inicio);
    const pontos: P3[] = [inicio.de];
    let atual = inicio;
    let fechou = false;
    for (let passo = 0; passo <= segmentos.length; passo++) {
      if (atual.paraChave === inicio.deChave) { fechou = true; break; }
      pontos.push(atual.para);
      const proximo = (porInicio.get(atual.paraChave) ?? []).find((s) => !usados.has(s));
      if (!proximo) break;
      usados.add(proximo);
      atual = proximo;
    }
    if (fechou && pontos.length >= 3) lacos.push(pontos);
    if (lacos.length >= MAX_LACOS_POR_CORPO) break;
  }
  return lacos;
}

/** Tira os pontos colineares (o corte atravessa a diagonal de cada face em quadrilátero e deixa vértices no meio da aresta). */
function semColineares(laco: P3[]): P3[] {
  let atual = laco;
  for (let rodada = 0; rodada < 2; rodada++) {
    atual = atual.filter((p, i) => {
      const a = atual[(i + atual.length - 1) % atual.length]!;
      const b = atual[(i + 1) % atual.length]!;
      const ab = sub(b, a);
      const comp = Math.hypot(...ab);
      if (comp < GRADE) return false;
      return Math.hypot(...cruz(ab, sub(p, a))) / comp > 1e-9;
    });
    if (atual.length < 3) return [];
  }
  return atual;
}

type VistaCorte = 'corte' | 'elevacao';

function corpoNaVista(c: CorpoResolvido, vista: VistaCorte): boolean {
  return !c.vazio && (c.vistas === null || c.vistas.includes(vista));
}

/** Os corpos que não entram nas vistas dadas viram "vazios" (a malha sólida os ignora). */
const filtrarPorVista = (corpos: CorpoResolvido[], vistas: VistaCorte[]): CorpoResolvido[] =>
  corpos.map((c) => (vistas.some((v) => corpoNaVista(c, v)) ? c : { ...c, vazio: true }));

/** Laços do corte de cada corpo pelo plano (índices da entrada; corpo fora da vista `corte`, vazio ou que não toca fica `[]`). */
export function lacosDoCorte(corpos: CorpoResolvido[], plano: PlanoDeCorte, matriz?: MatrizColuna, forcarTs = false): number[][][] {
  const saida: number[][][] = corpos.map(() => []);
  const modulo = Math.hypot(...plano.normal);
  if (corpos.length === 0 || modulo < 1e-12) return saida;
  const normal: P3 = [plano.normal[0] / modulo, plano.normal[1] / modulo, plano.normal[2] / modulo];
  const solidas = solidasDaVista(corpos, ['corte']);
  if (solidas.indices.length === 0) return saida;
  const m = matriz ?? IDENTIDADE_4X4;
  // Plano que não atravessa o corpo (todos os vértices de um lado): nenhum triângulo cruza, então nenhum laço; poupa montar os triângulos.
  const faixa = faixaDaMalha(solidas, m, normal);
  const desloc = deslocamentoAoPlano(m, plano, normal);
  if (faixa.vmin + desloc > MARGEM_FAIXA || faixa.vmax + desloc < -MARGEM_FAIXA) return saida;
  if (!forcarTs && corposCorteWasmCarregado()) {
    const res = cortarEProjetarCorposWasm(solidas.positions, solidas.indices, solidas.pecaDoTriangulo, {
      matriz: m,
      origem: plano.origem,
      normal,
      profundidade: 0,
      desloc,
      fazerLacos: true,
      fazerAlem: false,
      soFrente: false,
      grade: GRADE,
    });
    if (res) {
      for (const [indice, lacos] of res.lacosPorCorpo) {
        if (corpos[indice] !== undefined) saida[indice] = lacos;
      }
      return saida;
    }
  }
  for (const [indice, triangulos] of triangulosPorCorpo(solidas, matriz)) {
    if (corpos[indice] === undefined) continue;
    saida[indice] = encadear(segmentosDoCorte(triangulos, plano.origem, normal)).map(semColineares).filter((l) => l.length >= 3).map((laco) => laco.flatMap((p) => [p[0], p[1], p[2]]));
  }
  return saida;
}

type Mapa = (p: P3) => [number, number];

function aneisProjetados(triangulos: Triangulo[], mapa: Mapa, soFrente: boolean, grade: number): Ring[] {
  const vistos = new Set<string>();
  const saida: Ring[] = [];
  const arredonda = (v: number): number => Math.round(v / grade) * grade;
  for (const tri of triangulos) {
    const [a, b, c] = tri.map((p) => {
      const [u, v] = mapa(p);
      return { x: arredonda(u), y: arredonda(v) };
    }) as [Ring[number], Ring[number], Ring[number]];
    const area = ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    if (Math.abs(area) < AREA_MINIMA) continue;
    // Só as faces de um lado: num corpo FECHADO a união das projeções das faces voltadas para o observador é a silhueta inteira; as de trás
    // só repetem a área com outra triangulação e multiplicam as interseções da união (um tê visto de topo levava 0,5 s).
    if (soFrente && area < 0) continue;
    const anel: Ring = area > 0 ? [a, b, c] : [a, c, b];
    const chave = anel.map((v) => `${Math.round(v.x / grade)},${Math.round(v.y / grade)}`).sort().join('|');
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(anel);
  }
  return saida;
}

/** `triangulosDaMalha`: tamanho da malha inteira de onde vêm os triângulos (define a grade: a faixa de um tê grande também precisa da grade grossa). */
function silhueta(triangulos: Triangulo[], mapa: Mapa, soFrente = false, triangulosDaMalha = triangulos.length): number[][] {
  // Por contorno (`silhuetaDeTriangulos.ts`): o mesmo resultado da união dos triângulos, sem a explosão de interseções dela.
  const grade = gradeDaSilhueta(triangulosDaMalha);
  return silhuetaDeAneis(aneisProjetados(triangulos, mapa, soFrente, grade), grade);
}

function triangulosDaVista(corpos: CorpoResolvido[], vistas: VistaCorte[], matriz?: MatrizColuna): Triangulo[] {
  return [...triangulosPorCorpo(solidasDaVista(corpos, vistas), matriz).values()].flat();
}

/** Mapa (x, y, z) → (t, z) com t ao longo da linha de corte, a direção `normal.y, −normal.x`. */
function mapaDoPlano(normal: readonly number[]): Mapa | null {
  const m = Math.hypot(normal[0] ?? 0, normal[1] ?? 0);
  if (m < 1e-12) return null;
  const ux = (normal[1] ?? 0) / m;
  const uy = -(normal[0] ?? 0) / m;
  return (p) => [p[0] * ux + p[1] * uy, p[2]];
}

/**
 * Corte dos corpos por um plano: `cortado` (laços por corpo, 3D) e `projetado` (silhueta de todos os corpos no plano, em (u, v)).
 * `matriz` opcional leva os corpos da família ao mundo antes de cortar (a instância no projeto); o plano então está no mundo.
 */
export function cortarCorpos(corpos: CorpoResolvido[], plano: PlanoDeCorte, matriz?: MatrizColuna, forcarTs = false): CorteDosCorpos {
  const cortado = lacosDoCorte(corpos, plano, matriz, forcarTs);
  const mapa = mapaDoPlano(plano.normal);
  return { cortado, projetado: mapa ? silhueta(triangulosDaVista(corpos, ['corte'], matriz), mapa, true) : [] };
}

/**
 * Silhueta dos corpos numa elevação (CONTRATO §4): `eixo` é o eixo ao longo do qual se olha. `'y'` = elevação frontal (plano xz:
 * u = x, v = z); `'x'` = elevação lateral (plano yz: u = y, v = z). Contornos externos em pares (u, v) planos, em m. Corpos
 * vazios ou com `vistas` sem `elevacao` não entram.
 */
export function projetarCorposElevacao(corpos: CorpoResolvido[], eixo: 'x' | 'y'): number[][] {
  return silhueta(triangulosDaVista(corpos, ['elevacao']), (p) => [eixo === 'y' ? p[0] : p[1], p[2]], true);
}

/**
 * Silhueta, na vista de corte, do que fica ATRÁS do plano (do lado de +normal, até `profundidade`): triângulos cujo centro está
 * nessa faixa, projetados em (t, z) com t = `normal.y, −normal.x` (a direção da linha de corte). Vale `corte` ou `elevacao`.
 */
export function projetarCorposAlemDoPlano(corpos: CorpoResolvido[], plano: PlanoDeCorte, profundidade: number, matriz?: MatrizColuna, forcarTs = false): number[][] {
  return alemDoPlano(corpos, plano, profundidade, matriz, forcarTs).contornos;
}

const TETO_PARCIAL_FAIXA = 64;

function alemDoPlano(corpos: CorpoResolvido[], plano: PlanoDeCorte, profundidade: number, matriz?: MatrizColuna, forcarTs = false): { contornos: number[][]; distMin: number } {
  const modulo = Math.hypot(...plano.normal);
  const mapa = mapaDoPlano(plano.normal);
  if (modulo < 1e-12 || !mapa) return { contornos: [], distMin: 0 };
  const n = plano.normal.map((v) => v / modulo) as [number, number, number];
  const m = matriz ?? IDENTIDADE_4X4;
  const solidas = solidasDaVista(corpos, ['corte', 'elevacao']);
  if (solidas.indices.length === 0) return { contornos: [], distMin: 0 };
  const faixa = faixaDaMalha(solidas, m, n);
  const desloc = deslocamentoAoPlano(m, plano, n);
  // Nenhum centro de triângulo na faixa [0, profundidade]: nada além do plano.
  if (faixa.cmax + desloc < -EPS_PLANO - MARGEM_FAIXA || faixa.cmin + desloc > profundidade + MARGEM_FAIXA) return { contornos: [], distMin: 0 };
  // Todos os triângulos na faixa (o caso de tubos e conexões numa elevação): a silhueta é a do corpo inteiro e só se desloca com a instância.
  if (faixa.cmin + desloc >= -EPS_PLANO + MARGEM_FAIXA && faixa.cmax + desloc <= profundidade - MARGEM_FAIXA) {
    if (!faixa.contornos0) {
      const grade = gradeDaSilhueta(solidas.indices.length / 3);
      if (!forcarTs && corposCorteWasmCarregado()) {
        const res = cortarEProjetarCorposWasm(solidas.positions, solidas.indices, solidas.pecaDoTriangulo, {
          matriz: m,
          origem: plano.origem,
          normal: n,
          profundidade,
          desloc,
          fazerLacos: false,
          fazerAlem: true,
          soFrente: true,
          grade,
        });
        if (res) faixa.contornos0 = res.contornos;
      }
      if (!faixa.contornos0) {
        const semTranslacao = [...m]; semTranslacao[12] = 0; semTranslacao[13] = 0; semTranslacao[14] = 0;
        faixa.contornos0 = silhueta([...triangulosPorCorpo(solidas, semTranslacao).values()].flat(), mapa, true, solidas.indices.length / 3);
      }
    }
    const du = (m[12] ?? 0) * mapa([1, 0, 0])[0] + (m[13] ?? 0) * mapa([0, 1, 0])[0];
    const dv = m[14] ?? 0;
    const contornos = faixa.contornos0.map((flat) => flat.map((x, i) => x + (i % 2 === 0 ? du : dv)));
    return { contornos, distMin: Math.max(0, faixa.cmin + desloc) };
  }
  // Parte dos triângulos na faixa (o corpo atravessa a borda): a silhueta é só dos triângulos de dentro, que dependem da distância da instância
  // ao plano; instâncias iguais à mesma distância (tês de uma fileira no mesmo ponto de um pavimento a outro) dividem o resultado.
  const chaveDesloc = Math.round(desloc * 1e7);
  let parcial = faixa.parcial?.get(chaveDesloc);
  if (!parcial) {
    const grade = gradeDaSilhueta(solidas.indices.length / 3);
    if (!forcarTs && corposCorteWasmCarregado()) {
      const res = cortarEProjetarCorposWasm(solidas.positions, solidas.indices, solidas.pecaDoTriangulo, {
        matriz: m,
        origem: plano.origem,
        normal: n,
        profundidade,
        desloc,
        fazerLacos: false,
        fazerAlem: true,
        soFrente: false,
        grade,
      });
      if (res) parcial = { contornos0: res.contornos, distMin: res.distMin };
    }
    if (!parcial) {
      const semTranslacao = [...m]; semTranslacao[12] = 0; semTranslacao[13] = 0; semTranslacao[14] = 0;
      let distMin = Infinity;
      const dentro = [...triangulosPorCorpo(solidas, semTranslacao).values()].flat().filter((tri) => {
        const dist = ((tri[0][0] + tri[1][0] + tri[2][0]) * n[0]! + (tri[0][1] + tri[1][1] + tri[2][1]) * n[1]! + (tri[0][2] + tri[1][2] + tri[2][2]) * n[2]!) / 3 + desloc;
        const ok = dist >= -EPS_PLANO && dist <= profundidade;
        if (ok) distMin = Math.min(distMin, Math.max(0, dist));
        return ok;
      });
      parcial = { contornos0: silhueta(dentro, mapa, false, solidas.indices.length / 3), distMin: Number.isFinite(distMin) ? distMin : 0 };
    }
    if (!faixa.parcial) faixa.parcial = new Map();
    faixa.parcial.set(chaveDesloc, parcial);
    while (faixa.parcial.size > TETO_PARCIAL_FAIXA) {
      const antiga = faixa.parcial.keys().next().value;
      if (antiga === undefined) break;
      faixa.parcial.delete(antiga);
    }
  }
  const du = (m[12] ?? 0) * mapa([1, 0, 0])[0] + (m[13] ?? 0) * mapa([0, 1, 0])[0];
  const dv = m[14] ?? 0;
  return { contornos: parcial.contornos0.map((flat) => flat.map((x, i) => x + (i % 2 === 0 ? du : dv))), distMin: parcial.distMin };
}

/** Corpos de um componente no corte (t, z): `cut` por corpo (já com furos) e `beyond` (silhueta atrás do plano). */
export interface CorposNoCorte {
  cut: Array<{ componentId: Id; materialId: Id; polygons: MultiPolygon }>;
  beyond: Array<{ componentId: Id; materialId: Id; depth: number; polygons: MultiPolygon }>;
}

/** Laços 3D → polígono (t, z): ordena por área, externo (horário em tela, ver o método) soma e furo subtrai. */
function poligonoDosLacos(lacos: number[][], line: SectionLine, d: { x: number; y: number }, length: number): MultiPolygon {
  const aneis = lacos
    .map((l): Ring => {
      const r: Ring = [];
      for (let k = 0; k + 2 < l.length; k += 3) r.push({ x: (l[k]! - line.a.x) * d.x + (l[k + 1]! - line.a.y) * d.y, y: l[k + 2]! });
      return r;
    })
    .map((r) => ({ r, a: ringArea(r) }))
    .filter((x) => Math.abs(x.a) > AREA_MINIMA)
    .sort((x, y) => Math.abs(y.a) - Math.abs(x.a));
  let res: MultiPolygon = [];
  for (const { r, a } of aneis) {
    const anel: Ring = a < 0 ? [...r].reverse() : r;
    res = a < 0 ? union(res, [[anel]]) : difference(res, [[anel]]);
  }
  return res.length === 0 ? res : intersection(res, [[rect(0, length, -1e4, 1e4)]]);
}

interface CacheCorpos {
  levels: Project['levels'];
  fams: Project['componentFamilies'];
  mats: Project['materials'];
  res: CorposNoCorte;
}

const CORPOS_CORTE_CACHE = new WeakMap<Project['elements'], Map<string, CacheCorpos>>();

/** Resultado do corte/projeção de um componente por linha de corte: mover/inserir um não refaz os demais. */
interface CorpoNoCorteDoComponente {
  assinaturaLocal: string;
  cut: Array<{ materialId: Id; polygons: MultiPolygon }>;
  beyond?: { materialId: Id; depth: number; polygons: MultiPolygon };
}
/** Cache LRU limitado por `(componentId, chaveDoPlano)` — sobrevive a `structuredClone` (worker) e à reabertura do corte. */
const CACHE_ELEMENTO_CORTE = new Map<string, CorpoNoCorteDoComponente>();
const TETO_CACHE_ELEMENTO_CORTE = 4096;
const ASSINATURA_COMP = new WeakMap<Component, string>();
const ASSINATURA_FAM = new WeakMap<object, string>();
const ASSINATURA_MAT = new WeakMap<object, string>();

const statsCacheCorte = { hits: 0, misses: 0 };

/** Estatísticas do cache de corte por elemento (diagnóstico e testes). */
export function estatisticasCacheCorte(): { hits: number; misses: number; tamanho: number } {
  return { ...statsCacheCorte, tamanho: CACHE_ELEMENTO_CORTE.size };
}

/** Limpa o cache de corte por elemento (testes ou troca de projeto). */
export function limparCacheCorteCorpos(): void {
  CACHE_ELEMENTO_CORTE.clear();
  statsCacheCorte.hits = 0;
  statsCacheCorte.misses = 0;
}

function assinaturaLocalDoComponente(p: Project, c: Component): string {
  let sigC = ASSINATURA_COMP.get(c);
  if (sigC === undefined) {
    sigC = JSON.stringify([
      c.familyId, c.typeId, c.levelId, c.x, c.y, c.z, c.rotation, c.mirrored,
      c.values ?? null, c.modulos ?? null,
      (c as unknown as { materiais?: unknown }).materiais ?? null,
      (c as unknown as { pinturaPecas?: unknown }).pinturaPecas ?? null,
    ]);
    ASSINATURA_COMP.set(c, sigC);
  }
  const fam = p.componentFamilies?.[c.familyId];
  let sigF = '';
  if (fam) {
    const f = ASSINATURA_FAM.get(fam);
    if (f !== undefined) sigF = f;
    else {
      sigF = JSON.stringify(fam);
      ASSINATURA_FAM.set(fam, sigF);
    }
  }
  const elev = levelElevation(p, c.levelId);
  return `${sigC}|z=${elev}|f=${sigF}`;
}

function guardarCorteDoComponente(chave: string, entry: CorpoNoCorteDoComponente): void {
  CACHE_ELEMENTO_CORTE.delete(chave);
  CACHE_ELEMENTO_CORTE.set(chave, entry);
  while (CACHE_ELEMENTO_CORTE.size > TETO_CACHE_ELEMENTO_CORTE) {
    const maisAntiga = CACHE_ELEMENTO_CORTE.keys().next().value;
    if (maisAntiga === undefined) break;
    CACHE_ELEMENTO_CORTE.delete(maisAntiga);
  }
}

function assinaturaDosMateriaisUsados(p: Project, matIds: readonly Id[]): string {
  const parts: string[] = [];
  for (const id of matIds) {
    const mat = p.materials?.[id];
    if (!mat) {
      parts.push(`${id}:-`);
      continue;
    }
    let s = ASSINATURA_MAT.get(mat);
    if (s === undefined) {
      s = JSON.stringify(mat);
      ASSINATURA_MAT.set(mat, s);
    }
    parts.push(`${id}:${s}`);
  }
  return parts.join(';');
}

/**
 * Corte e projeção dos corpos de todas as instâncias do projeto pela linha de corte (ficha B4), em (t, z) como o resto do
 * corte. Componente sem corpos (famílias antigas) não gera nada. Sem oclusão entre si e com o resto (a pintura por profundidade resolve).
 */
export function corposNoCorte(p: Project, line: SectionLine): CorposNoCorte {
  if (line.vertices && line.vertices.length > 0) {
    const out: CorposNoCorte = { cut: [], beyond: [] };
    const shift = (m: MultiPolygon, dx: number): MultiPolygon => m.map((poly) => poly.map((ring) => ring.map((q) => ({ x: q.x + dx, y: q.y }))));
    for (const seg of segmentosDaLinha(line)) {
      const r = corposNoCorte(p, seg.line);
      out.cut.push(...r.cut.map((c) => ({ ...c, polygons: shift(c.polygons, seg.offset) })));
      out.beyond.push(...r.beyond.map((b) => ({ ...b, polygons: shift(b.polygons, seg.offset) })));
    }
    return out;
  }
  const verts = (line.vertices ?? []).map((v) => `${v.x.toFixed(4)}:${v.y.toFixed(4)}`).join(';'); // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  const chave = `${line.a.x.toFixed(4)},${line.a.y.toFixed(4)},${line.b.x.toFixed(4)},${line.b.y.toFixed(4)},${line.depth.toFixed(4)},${verts}`; // units-ok: chave interna de cache
  let porVista = CORPOS_CORTE_CACHE.get(p.elements);
  const hit = porVista?.get(chave);
  if (hit && hit.levels === p.levels && hit.fams === p.componentFamilies && hit.mats === p.materials) return hit.res;

  const saida: CorposNoCorte = { cut: [], beyond: [] };
  const { length, d, n } = sectionFrame(line);
  if (length < 1e-6) return saida;
  const plano: PlanoDeCorte = { origem: [line.a.x, line.a.y, 0], normal: [n.x, n.y, 0] };
  const componentes = Object.values(p.elements).filter((e): e is Component => isComponent(e)).sort((a, b) => a.order - b.order);
  for (const c of componentes) {
    // As placas têm desenho próprio no corte/elevação (`desenhoPlacaNoCorte`): o relevo de 90 formas extrudadas não entra
    // no corte de corpos (silhueta cara e sem efeito visível).
    if (ehFamiliaPlacaParametrica(p.componentFamilies?.[c.familyId])) continue;
    const chaveEl = `${c.id}\u0000${chave}`;
    const sigBase = assinaturaLocalDoComponente(p, c);
    const guardado = CACHE_ELEMENTO_CORTE.get(chaveEl);
    if (guardado && guardado.assinaturaLocal.startsWith(`${sigBase}|m=`)) {
      const matIds = [
        ...guardado.cut.map((item) => item.materialId),
        ...(guardado.beyond ? [guardado.beyond.materialId] : []),
      ];
      if (guardado.assinaturaLocal === `${sigBase}|m=${assinaturaDosMateriaisUsados(p, matIds)}`) {
        statsCacheCorte.hits++;
        // Renova posição LRU.
        CACHE_ELEMENTO_CORTE.delete(chaveEl);
        CACHE_ELEMENTO_CORTE.set(chaveEl, guardado);
        for (const item of guardado.cut) saida.cut.push({ componentId: c.id, materialId: item.materialId, polygons: item.polygons });
        if (guardado.beyond) saida.beyond.push({ componentId: c.id, ...guardado.beyond });
        continue;
      }
    }
    statsCacheCorte.misses++;
    const corpos = resolverComponente(p, c).corpos ?? [];
    if (corpos.length === 0) {
      guardarCorteDoComponente(chaveEl, { assinaturaLocal: `${sigBase}|m=`, cut: [] });
      continue;
    }
    const matriz = matrizDoComponente(c);
    matriz[14] = (matriz[14] ?? 0) + levelElevation(p, c.levelId);
    const material = (corpo: CorpoResolvido): Id => resolverMaterialVisualPeca(c, 'generica', corpo.material ?? undefined);
    const cutDoComponente: CorpoNoCorteDoComponente['cut'] = [];
    let alem: { contornos: number[][]; distMin: number } | null = null;
    // Travessia única Wasm: quando a mesma malha precisa de corte e projeção além do plano, os dados atravessam uma vez só.
    if (corposCorteWasmCarregado()) {
      const m = matriz;
      const moduloN = Math.hypot(...plano.normal);
      const nUnit: P3 = moduloN >= 1e-12 ? [plano.normal[0] / moduloN, plano.normal[1] / moduloN, plano.normal[2] / moduloN] : [0, 0, 0];
      const solidasCorte = solidasDaVista(corpos, ['corte']);
      const mesmaMalha = corpos.every((co) => co.vazio || co.vistas === null || (co.vistas.includes('corte') === co.vistas.includes('elevacao')));
      if (moduloN >= 1e-12 && solidasCorte.indices.length > 0 && mesmaMalha) {
        const faixa = faixaDaMalha(solidasCorte, m, nUnit);
        const desloc = deslocamentoAoPlano(m, plano, nUnit);
        const cruza = !(faixa.vmin + desloc > MARGEM_FAIXA || faixa.vmax + desloc < -MARGEM_FAIXA);
        const naFaixaAlem = !(faixa.cmax + desloc < -EPS_PLANO - MARGEM_FAIXA || faixa.cmin + desloc > line.depth + MARGEM_FAIXA);
        const todoAlem = naFaixaAlem && faixa.cmin + desloc >= -EPS_PLANO + MARGEM_FAIXA && faixa.cmax + desloc <= line.depth - MARGEM_FAIXA;
        if (cruza && naFaixaAlem && !todoAlem) {
          const grade = gradeDaSilhueta(solidasCorte.indices.length / 3);
          const chaveDesloc = Math.round(desloc * 1e7);
          const parcialHit = faixa.parcial?.get(chaveDesloc);
          if (!parcialHit) {
            const res = cortarEProjetarCorposWasm(solidasCorte.positions, solidasCorte.indices, solidasCorte.pecaDoTriangulo, {
              matriz: m,
              origem: plano.origem,
              normal: nUnit,
              profundidade: line.depth,
              desloc,
              fazerLacos: true,
              fazerAlem: true,
              soFrente: false,
              grade,
            });
            if (res) {
              for (const [i, lacos] of res.lacosPorCorpo) {
                if (corpos[i] === undefined || lacos.length === 0) continue;
                const polygons = poligonoDosLacos(lacos, line, d, length);
                if (polygons.length > 0) cutDoComponente.push({ materialId: material(corpos[i]!), polygons });
              }
              const parcial = { contornos0: res.contornos, distMin: res.distMin };
              if (!faixa.parcial) faixa.parcial = new Map();
              faixa.parcial.set(chaveDesloc, parcial);
              while (faixa.parcial.size > TETO_PARCIAL_FAIXA) {
                const antiga = faixa.parcial.keys().next().value;
                if (antiga === undefined) break;
                faixa.parcial.delete(antiga);
              }
              const mapa = mapaDoPlano(plano.normal);
              const du = mapa ? (m[12] ?? 0) * mapa([1, 0, 0])[0] + (m[13] ?? 0) * mapa([0, 1, 0])[0] : 0;
              const dv = m[14] ?? 0;
              alem = {
                contornos: parcial.contornos0.map((flat) => flat.map((x, idx) => x + (idx % 2 === 0 ? du : dv))),
                distMin: parcial.distMin,
              };
            }
          }
        }
      }
    }
    if (alem === null) {
      lacosDoCorte(corpos, plano, matriz).forEach((lacos, i) => {
        const polygons = lacos.length > 0 ? poligonoDosLacos(lacos, line, d, length) : [];
        if (polygons.length > 0) cutDoComponente.push({ materialId: material(corpos[i]!), polygons });
      });
      alem = alemDoPlano(corpos, plano, line.depth, matriz);
    }
    const materialAlem = material(corpos.find((x) => !x.vazio) ?? corpos[0]!);
    const polygons: MultiPolygon = alem.contornos.map((flat) => {
      const anel: Ring = [];
      for (let k = 0; k + 1 < flat.length; k += 2) anel.push({ x: flat[k]!, y: flat[k + 1]! });
      return [anel];
    });
    const beyond = polygons.length > 0 ? { materialId: materialAlem, depth: alem.distMin, polygons } : undefined;
    const matIds = [
      ...cutDoComponente.map((item) => item.materialId),
      ...(beyond ? [beyond.materialId] : []),
    ];
    guardarCorteDoComponente(chaveEl, {
      assinaturaLocal: `${sigBase}|m=${assinaturaDosMateriaisUsados(p, matIds)}`,
      cut: cutDoComponente,
      ...(beyond ? { beyond } : {}),
    });
    for (const item of cutDoComponente) saida.cut.push({ componentId: c.id, materialId: item.materialId, polygons: item.polygons });
    if (beyond) saida.beyond.push({ componentId: c.id, ...beyond });
  }
  if (!porVista) CORPOS_CORTE_CACHE.set(p.elements, (porVista = new Map()));
  if (porVista.size >= 8) porVista.clear();
  porVista.set(chave, { levels: p.levels, fams: p.componentFamilies, mats: p.materials, res: saida });
  return saida;
}
