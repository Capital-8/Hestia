import { chaveAresta, LIMITE_FACES_CONTROLE } from './malhaEditavel.ts';
import {
  fatorPuxaoCapitone,
  fatorVincoCapitone,
  gerarGradeCapitone,
  LIMITE_TRIANGULOS_CAPITONE,
  type BotaoCapitoneGeom,
  type GradeCapitone,
  type ParametrosCapitone,
} from './estofadoCapitoes.ts';
import { pontoDoContorno, type ContornoEstofado } from './estofadoContorno.ts';

const MIN_M = 0.001;

export interface PreparoCapitone {
  grade: GradeCapitone;
  centros: Array<[number, number]>;
  botoes: BotaoCapitoneGeom[];
}

/** Grade de botões e calotas da face de cima, apoiada no topo baseado em (s, t). */
export function prepararCapitoneTopo(
  larguraM: number,
  profundidadeM: number,
  a: number,
  b: number,
  contorno: ContornoEstofado,
  raioCantoM: number,
  altura: number,
  p: ParametrosCapitone,
  zTopoBase: (u: number, v: number) => number,
): PreparoCapitone {
  const grade = gerarGradeCapitone(larguraM, profundidadeM, p);
  const centros: Array<[number, number]> = [];
  const botoes: BotaoCapitoneGeom[] = [];
  for (const ponto of grade.pontos) {
    const [x, y] = pontoDoContorno(ponto.s, ponto.t, a, b, contorno, raioCantoM);
    centros.push([x, y]);
    const zCentro = Math.max(0.0001 * altura, zTopoBase(ponto.s, ponto.t) - p.puxaoM);
    botoes.push({ centro: [x, y, zCentro], normal: [0, 0, 1], tangenteU: [1, 0, 0], tangenteV: [0, 1, 0] });
  }
  return { grade, centros, botoes };
}

export interface PreparoCapitoneFrente extends PreparoCapitone {
  niveis: number[];
  triExtra: number;
}

/** Grade de botões, calotas e níveis da face da frente, limitada pelas faces e triângulos disponíveis. */
export function prepararCapitoneFrente(
  larguraM: number,
  a: number,
  b: number,
  contorno: ContornoEstofado,
  raioCantoM: number,
  espessuraBordaM: number,
  pressaoBaseM: number,
  costuraRebaixadaM: number,
  n: number,
  p: ParametrosCapitone,
): PreparoCapitoneFrente {
  const sulcoFrente = costuraRebaixadaM > 0 ? costuraRebaixadaM : 0;
  const zFundoFrente = pressaoBaseM + sulcoFrente;
  const zTopoFrente = pressaoBaseM + espessuraBordaM - sulcoFrente;
  const alturaFaceFrente = Math.max(MIN_M, zTopoFrente - zFundoFrente);
  const centroZFrente = (zFundoFrente + zTopoFrente) / 2;
  const grade = gerarGradeCapitone(larguraM, alturaFaceFrente, p);
  const centros: Array<[number, number]> = [];
  const botoes: BotaoCapitoneGeom[] = [];
  for (const ponto of grade.pontos) {
    const [x, y] = pontoDoContorno(ponto.s, -1, a, b, contorno, raioCantoM);
    const zM = centroZFrente + (ponto.t / 2) * alturaFaceFrente;
    centros.push([x, zM]);
    botoes.push({
      centro: [x, y + p.puxaoM, zM],
      normal: [0, -1, 0],
      tangenteU: [1, 0, 0],
      tangenteV: [0, 0, 1],
    });
  }
  const brutos: number[] = [0, 1];
  for (const ponto of grade.pontos) {
    const fracao = (ponto.t + 1) / 2;
    if (fracao > 1e-6 && fracao < 1 - 1e-6) brutos.push(fracao);
  }
  brutos.sort((x, y) => x - y);
  const unicos: number[] = [];
  for (const f of brutos) if (unicos.length === 0 || f - unicos[unicos.length - 1]! > 1e-6) unicos.push(f);
  const reduzir = (arr: number[], maximo: number): number[] => {
    if (arr.length <= maximo) return arr;
    const out: number[] = [arr[0]!];
    for (let k = 1; k < maximo - 1; k++) {
      const idx = Math.round((k * (arr.length - 1)) / (maximo - 1));
      const v = arr[idx]!;
      if (v - out[out.length - 1]! > 1e-6) out.push(v);
    }
    const ultimo = arr[arr.length - 1]!;
    if (ultimo - out[out.length - 1]! > 1e-6) out.push(ultimo);
    return out;
  };
  let niveis = reduzir(unicos, 10);
  for (const apoio of [0.25, 0.5, 0.75]) {
    if (niveis.length >= 10) break;
    if (niveis.every((f) => Math.abs(f - apoio) > 1e-6)) niveis.push(apoio);
  }
  niveis.sort((x, y) => x - y);
  const facesAntesLaterais = 2 * n * n;
  const maxIntervalosFaces = Math.max(1, Math.floor((LIMITE_FACES_CONTROLE - facesAntesLaterais) / (4 * n)));
  const maxIntervalosTri = Math.max(1, 1 + Math.floor(LIMITE_TRIANGULOS_CAPITONE / (8 * n)));
  const maxIntervalos = Math.max(1, Math.min(niveis.length - 1, maxIntervalosFaces, maxIntervalosTri));
  if (niveis.length - 1 > maxIntervalos) niveis = reduzir(niveis, maxIntervalos + 1);
  const triExtra = Math.max(0, (niveis.length - 2) * 8 * n);
  return { grade, centros, botoes, niveis, triExtra };
}

/** Deslocamento de puxão/vinco em um ponto da face, de 0 para dentro. */
export function deslocamentoCapitone(
  px: number,
  py: number,
  centros: readonly [number, number][],
  grade: GradeCapitone,
  raioM: number,
  puxaoM: number,
): number {
  const fator = fatorPuxaoCapitone(px, py, centros, raioM);
  const vincoF = fatorVincoCapitone(px, py, centros, grade.arestas, raioM);
  return Math.max(puxaoM * fator, puxaoM * 0.22 * vincoF);
}

/** Cria os anéis intermediários da lateral da frente e devolve os índices por vértice do contorno. */
export function adicionarAneisFrente(
  vertices: number[],
  contorno: ReadonlyArray<[number, number]>,
  topo: (i: number, j: number) => number,
  fundo: (i: number, j: number) => number,
  niveis: number[],
  grade: GradeCapitone,
  centros: readonly [number, number][],
  puxaoM: number,
  raioM: number,
  larguraM: number,
  profundidadeM: number,
  b: number,
  altura: number,
  n: number,
): number[][] {
  const intervalos = niveis.length - 1;
  return contorno.map(([i, j], idx) => {
    const tIdx = topo(i, j);
    const fIdx = fundo(i, j);
    const anel: number[] = [fIdx];
    const xNorm = vertices[tIdx * 3]!;
    const yNormBase = vertices[tIdx * 3 + 1]!;
    const zFundo = vertices[fIdx * 3 + 2]!;
    const zTop = vertices[tIdx * 3 + 2]!;
    for (let l = 1; l < intervalos; l++) {
      const frac = niveis[l]!;
      let yNorm = yNormBase;
      const zNorm = zFundo + (zTop - zFundo) * frac;
      if (idx <= n) {
        const xM = (xNorm - 0.5) * larguraM;
        const zM = zNorm * altura;
        const desloc = deslocamentoCapitone(xM, zM, centros, grade, raioM, puxaoM);
        if (desloc > 0) {
          const yM = (yNorm - 0.5) * profundidadeM + desloc;
          yNorm = (yM + b) / profundidadeM;
        }
      }
      const novo = vertices.length / 3;
      vertices.push(xNorm, yNorm, zNorm);
      anel.push(novo);
    }
    anel.push(tIdx);
    return anel;
  });
}

/** Marca os vincos entre botões nas arestas da face de cima. */
export function marcarVincosCapitoneTopo(
  vincos: Record<string, number>,
  vertices: number[],
  topo: (i: number, j: number) => number,
  n: number,
  centros: readonly [number, number][],
  grade: GradeCapitone,
  raioM: number,
  larguraM: number,
  profundidadeM: number,
  valorVinco: number,
): void {
  const marcar = (v0: number, v1: number): void => {
    const x0 = (vertices[v0 * 3]! - 0.5) * larguraM;
    const y0 = (vertices[v0 * 3 + 1]! - 0.5) * profundidadeM;
    const x1 = (vertices[v1 * 3]! - 0.5) * larguraM;
    const y1 = (vertices[v1 * 3 + 1]! - 0.5) * profundidadeM;
    if (fatorVincoCapitone((x0 + x1) / 2, (y0 + y1) / 2, centros, grade.arestas, raioM) > 0.02) {
      vincos[chaveAresta(v0, v1)] = valorVinco;
    }
  };
  for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) marcar(topo(i, j), topo(i + 1, j));
  for (let j = 0; j < n; j++) for (let i = 0; i <= n; i++) marcar(topo(i, j), topo(i, j + 1));
}

/** Marca os vincos entre botões nas arestas da face da frente já subdividida. */
export function marcarVincosCapitoneFrente(
  vincos: Record<string, number>,
  vertices: number[],
  aneisFrente: number[][],
  niveisFrente: number[],
  n: number,
  centros: readonly [number, number][],
  grade: GradeCapitone,
  raioM: number,
  larguraM: number,
  altura: number,
  valorVinco: number,
): void {
  const intervalos = niveisFrente.length - 1;
  const marcarFrente = (v0: number, v1: number): void => {
    const x0 = (vertices[v0 * 3]! - 0.5) * larguraM;
    const z0 = vertices[v0 * 3 + 2]! * altura;
    const x1 = (vertices[v1 * 3]! - 0.5) * larguraM;
    const z1 = vertices[v1 * 3 + 2]! * altura;
    if (fatorVincoCapitone((x0 + x1) / 2, (z0 + z1) / 2, centros, grade.arestas, raioM) > 0.02) {
      vincos[chaveAresta(v0, v1)] = valorVinco;
    }
  };
  for (let k = 0; k < n; k++) {
    const anel0 = aneisFrente[k]!;
    const anel1 = aneisFrente[k + 1]!;
    for (let l = 0; l <= intervalos; l++) marcarFrente(anel0[l]!, anel1[l]!);
  }
  for (let k = 0; k <= n; k++) {
    const anel = aneisFrente[k]!;
    for (let l = 0; l < intervalos; l++) marcarFrente(anel[l]!, anel[l + 1]!);
  }
}
