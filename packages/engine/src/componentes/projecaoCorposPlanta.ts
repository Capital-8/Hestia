import type { Ring } from '@hestia/geom';
import type { CorpoResolvido } from './corposTipos.ts';
import { malhaDosCorpos } from './corposMalha.ts';
import type { Malha } from './malha.ts';
import { gradeDaSilhueta, silhuetaDeAneis, silhuetaDeAneisComFuros } from './silhuetaDeTriangulos.ts';
import type { DetalhePlanta } from './projecaoPlanta.ts';

/*
 * Silhueta dos corpos na planta (ficha B3, CONTRATO §4). MÉTODO: cada triângulo da malha é projetado em XY e os triângulos
 * são unidos com a união de polígonos de `@hestia/geom` (redução em árvore, para o custo ficar em ~n·log n). Triângulos de
 * área nula na projeção (paredes verticais) são descartados; os que se repetem (tampa de cima e de baixo) entram uma vez só.
 * O resultado são só os contornos EXTERNOS (furos da união são ignorados: a silhueta é uma pegada cheia). Coordenadas em m,
 * no sistema da família. Nunca lança: malha com erro ou sem triângulos devolve `[]`.
 */

const RANGO: Record<'grosso' | 'medio' | 'fino', number> = { grosso: 0, medio: 1, fino: 2 };
const RANGO_PLANTA: Record<DetalhePlanta, number> = { coarse: 0, medium: 1, fine: 2 };

const AREA_MINIMA = 1e-12;

/** O corpo desenha na planta neste nível de detalhe? Vazio e `vistas` sem `planta` nunca; `detalhe3d` vale o menor nível listado. */
export function corpoNaPlanta(corpo: CorpoResolvido, detalhe: DetalhePlanta): boolean {
  if (corpo.vazio || detalhe === 'coarse') return false;
  if (corpo.vistas !== null && !corpo.vistas.includes('planta')) return false;
  if (corpo.detalhe3d !== null && corpo.detalhe3d.length > 0) {
    return Math.min(...corpo.detalhe3d.map((n) => RANGO[n])) <= RANGO_PLANTA[detalhe];
  }
  return true;
}


function triangulosProjetados(positions: number[], indices: number[], grade: number, soFrente = false): Ring[] {
  const arredonda = (v: number): number => Math.round(v / grade) * grade;
  const vistos = new Set<string>();
  const saida: Ring[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const pt = (k: number): { x: number; y: number } => {
      const i = (indices[t + k] ?? 0) * 3;
      return { x: arredonda(positions[i] ?? 0), y: arredonda(positions[i + 1] ?? 0) };
    };
    const a = pt(0);
    const b = pt(1);
    const c = pt(2);
    const area = ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    if (Math.abs(area) < AREA_MINIMA) continue;
    // Só um lado: num corpo FECHADO a união das faces voltadas para o observador cobre a silhueta inteira (as de trás repetem a área com outra triangulação).
    if (soFrente && area < 0) continue;
    const anel: Ring = area > 0 ? [a, b, c] : [a, c, b];
    const chave = anel
      .map((v) => `${Math.round(v.x / grade)},${Math.round(v.y / grade)}`)
      .sort()
      .join('|');
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(anel);
  }
  return saida;
}

/** Vértices (x, y, z) pela matriz 4×4 da instância, em ordem de coluna (como `matrizDoComponente`). */
function aplicarMatriz(positions: number[], m: readonly number[]): number[] {
  const saida = new Array<number>(positions.length);
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    saida[i] = (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0);
    saida[i + 1] = (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0);
    saida[i + 2] = (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0);
  }
  return saida;
}

/**
 * Silhueta dos corpos na planta: um polígono por contorno externo, como pares x,y planos (m, anti-horário). Sem `matriz`, no sistema
 * da família. Com `matriz` (a `matrizDoComponente` da instância, ficha B3b), os vértices passam por ela e os polígonos saem no MUNDO,
 * com a inclinação 3D. `coarse` devolve `[]` (só a pegada, como hoje). Corpos vazios, fora de `vistas: planta` ou fora do `detalhe3d` não contam.
 */
/**
 * O que a silhueta de uma lista de corpos tem de reaproveitável entre instâncias: os corpos visíveis, a malha sólida (calculada uma vez
 * por lista de corpos, que `resolverComponente` devolve igual enquanto família, tipo e valores não mudam) e a silhueta SEM translação por
 * parte linear da matriz. Duas instâncias com a mesma rotação, espelho e inclinação (todos os tubos de um trecho, todos os tês virados
 * para o mesmo lado) só diferem por um deslocamento em x e y: dividem uma única união de triângulos (antes, uma por instância; no clique
 * de seleção, o primeiro de cada pavimento levava segundos num prédio com centenas de tubos e conexões).
 */
interface Cache {
  solidas: Malha | null;
  porMatriz: Map<string, number[][]>;
  porMatrizComFuros: Map<string, number[][][]>;
}
const CACHE = new WeakMap<CorpoResolvido[], Map<DetalhePlanta, Cache>>();

function cacheDe(corpos: CorpoResolvido[], detalhe: DetalhePlanta): Cache {
  let porDetalhe = CACHE.get(corpos);
  if (!porDetalhe) { porDetalhe = new Map(); CACHE.set(corpos, porDetalhe); }
  let c = porDetalhe.get(detalhe);
  if (!c) {
    const visiveis = corpos.filter((x) => corpoNaPlanta(x, detalhe));
    c = { solidas: visiveis.length === 0 ? null : malhaDosCorpos(visiveis).solidas, porMatriz: new Map(), porMatrizComFuros: new Map() };
    porDetalhe.set(detalhe, c);
  }
  return c;
}

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const arred9 = (v: number): number => Math.round(v * 1e9) / 1e9;
const estatisticas = { calculos: 0, acertos: 0 };

/** Contadores da silhueta com furos: cálculos frios e acertos na cache por orientação. */
export function estatisticasProjecaoPlanta(): { calculos: number; acertos: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasProjecaoPlanta(): void {
  estatisticas.calculos = 0;
  estatisticas.acertos = 0;
}

export function projetarCorposPlanta(corpos: CorpoResolvido[], detalhe: DetalhePlanta, matriz?: readonly number[]): number[][] {
  const cache = cacheDe(corpos, detalhe);
  if (cache.solidas === null) return [];
  const m = matriz ?? IDENTIDADE;
  const chave = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => arred9(m[i] ?? 0)).join(',');
  let sem = cache.porMatriz.get(chave);
  if (!sem) {
    const semTranslacao = [...m]; semTranslacao[12] = 0; semTranslacao[13] = 0; semTranslacao[14] = 0;
    const pontos = aplicarMatriz(cache.solidas.positions, semTranslacao);
    const grade = gradeDaSilhueta(cache.solidas.indices.length / 3);
    const triangulos = triangulosProjetados(pontos, cache.solidas.indices, grade, true);
    // Por contorno (`silhuetaDeTriangulos.ts`): o mesmo resultado da união dos triângulos, sem a explosão de interseções dela.
    sem = triangulos.length > 0 ? silhuetaDeAneis(triangulos, grade) : [];
    cache.porMatriz.set(chave, sem);
  }
  const dx = m[12] ?? 0;
  const dy = m[13] ?? 0;
  return sem.map((flat) => flat.map((v, i) => v + (i % 2 === 0 ? dx : dy)));
}

/**
 * Silhueta dos corpos com os furos: um polígono por contorno externo, cada um como lista de anéis planos (pares x, y em m,
 * o primeiro externo e os seguintes os vazios internos). Usa a mesma cache da silhueta externa por orientação: mover a
 * instância só desloca o resultado, sem refazer a união. Sem `matriz`, no sistema da família. `coarse` devolve `[]`.
 */
export function projetarCorposPlantaComFuros(corpos: CorpoResolvido[], detalhe: DetalhePlanta, matriz?: readonly number[]): number[][][] {
  const cache = cacheDe(corpos, detalhe);
  if (cache.solidas === null) return [];
  const m = matriz ?? IDENTIDADE;
  const chave = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => arred9(m[i] ?? 0)).join(',');
  let sem = cache.porMatrizComFuros.get(chave);
  if (!sem) {
    estatisticas.calculos += 1;
    const semTranslacao = [...m]; semTranslacao[12] = 0; semTranslacao[13] = 0; semTranslacao[14] = 0;
    const pontos = aplicarMatriz(cache.solidas.positions, semTranslacao);
    const grade = gradeDaSilhueta(cache.solidas.indices.length / 3);
    const triangulos = triangulosProjetados(pontos, cache.solidas.indices, grade, true);
    sem = triangulos.length > 0 ? silhuetaDeAneisComFuros(triangulos, grade) : [];
    cache.porMatrizComFuros.set(chave, sem);
  } else {
    estatisticas.acertos += 1;
  }
  const dx = m[12] ?? 0;
  const dy = m[13] ?? 0;
  return sem.map((poligono) => poligono.map((anel) => anel.map((v, i) => v + (i % 2 === 0 ? dx : dy))));
}
